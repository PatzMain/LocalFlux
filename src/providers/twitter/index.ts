import { safeInvoke } from "../../utils/ipc";
import { DownloadJob, DownloadRequest, MediaInfo } from "../../types";
import { DownloadResult, MediaProvider } from "../types";

/**
 * Extracts the numeric status ID from a Twitter/X status URL.
 *
 * Supported shapes:
 * - https://twitter.com/username/status/1234567890123456789
 * - https://x.com/username/status/1234567890123456789
 * - https://mobile.twitter.com/username/status/1234567890123456789
 * - https://twitter.com/username/status/1234567890123456789/photo/1
 * - https://twitter.com/username/status/1234567890123456789?s=46
 */
export function extractTwitterStatusId(urlStr: string): string | null {
  const trimmed = urlStr.trim();
  if (!trimmed) return null;

  const match = trimmed.match(/\/status(?:es)?\/(\d{5,25})/i);
  if (match && match[1]) return match[1];

  return null;
}

/**
 * Normalizes a Twitter/X status URL to its canonical form.
 * Returns null when the URL does not point at a status (e.g. profile pages).
 */
export function normalizeTwitterUrl(urlStr: string): string | null {
  const statusId = extractTwitterStatusId(urlStr);
  if (!statusId) return null;
  return `https://twitter.com/i/web/status/${statusId}`;
}

/**
 * Resolves Twitter/X metadata via the public oEmbed endpoint.
 * Returns null when the endpoint is unreachable or the status has no media.
 */
async function fetchTwitterOEmbed(
  statusUrl: string,
  timeoutMs = 6000
): Promise<{ title: string; author: string; thumbnail?: string } | null> {
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
    const oembedUrl = `https://publish.twitter.com/oembed?url=${encodeURIComponent(statusUrl)}`;
    const res = await fetch(oembedUrl, { signal: controller.signal });
    clearTimeout(timeoutId);

    if (!res.ok) return null;
    const data = await res.json();
    if (!data || typeof data.title !== "string") return null;

    const author =
      typeof data.author_name === "string" && data.author_name
        ? data.author_name
        : undefined;

    // oEmbed does not expose media thumbnails; return null so callers can fall back.
    return { title: data.title, author, thumbnail: undefined };
  } catch (err) {
    console.warn("[TwitterXProvider] oEmbed fetch failed:", err);
    return null;
  }
}

export class TwitterXProvider implements MediaProvider {
  readonly id = "twitter_x";
  readonly name = "Twitter/X";

  canHandle(url: URL): boolean {
    const host = url.hostname.toLowerCase();
    return (
      host === "twitter.com" ||
      host === "www.twitter.com" ||
      host === "mobile.twitter.com" ||
      host === "x.com" ||
      host === "www.x.com" ||
      host === "t.co"
    );
  }

  async resolve(url: string): Promise<MediaInfo> {
    const trimmed = url.trim();
    const statusId = extractTwitterStatusId(trimmed);

    if (!statusId) {
      // Non-status URLs (profiles, search, etc.) cannot be resolved client-side.
      // Delegate to the backend which can surface a structured error.
      return await safeInvoke<MediaInfo>("resolve_media", { url: trimmed });
    }

    const canonicalUrl = `https://twitter.com/i/web/status/${statusId}`;

    // 1. Client-side oEmbed resolution (public endpoint, CORS enabled)
    const oembed = await fetchTwitterOEmbed(canonicalUrl);

    // 2. Fallback to native IPC (Rust Tauri backend or Node dev-backend)
    try {
      const ipcInfo = await safeInvoke<MediaInfo>("resolve_media", {
        url: canonicalUrl,
      });
      if (ipcInfo && ipcInfo.title && ipcInfo.title !== "Twitter/X Media") {
        return {
          ...ipcInfo,
          title: oembed?.title || ipcInfo.title,
          author: oembed?.author || ipcInfo.author,
        };
      }
    } catch (err) {
      console.warn("[TwitterXProvider] Backend resolve_media failed:", err);
    }

    // 3. Deterministic fallback so the UI always has a resolvable preview card
    return {
      url: canonicalUrl,
      provider: "twitter_x",
      title: oembed?.title || `Twitter/X Post (${statusId})`,
      author: oembed?.author,
      thumbnail: oembed?.thumbnail,
      formats: [
        { format_id: "best-mp4", ext: "mp4", resolution: "1080p" },
        { format_id: "720-mp4", ext: "mp4", resolution: "720p" },
        { format_id: "best-mp3", ext: "mp3" },
      ],
      description: oembed?.author
        ? `Post by ${oembed.author}`
        : "Twitter/X media post",
    };
  }

  async download(request: DownloadRequest): Promise<DownloadResult> {
    const job = await safeInvoke<DownloadJob>("start_download", { request });
    return { job };
  }
}

export default TwitterXProvider;
