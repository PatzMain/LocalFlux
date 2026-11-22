import { safeInvoke } from "../../utils/ipc";
import { DownloadJob, DownloadRequest, MediaInfo } from "../../types";
import { DownloadResult, MediaProvider } from "../types";

/**
 * Extracts the numeric video ID from a TikTok video URL.
 *
 * Supported shapes:
 * - https://www.tiktok.com/@username/video/7301234567890123456
 * - https://www.tiktok.com/@username/t/7301234567890123456
 * - https://vm.tiktok.com/ZMabcdef/ (short link, redirects to numeric ID)
 * - https://m.tiktok.com/v/7301234567890123456.html
 */
export function extractTikTokVideoId(urlStr: string): string | null {
  const trimmed = urlStr.trim();
  if (!trimmed) return null;

  // /video/<id>, /photo/<id>, or /t/<id-numeric>
  const videoMatch = trimmed.match(/\/(?:video|photo|t)\/(\d{5,25})/);
  if (videoMatch && videoMatch[1]) return videoMatch[1];

  // m.tiktok.com/v/<id>.html or /v/<id>
  const mobileMatch = trimmed.match(/\/v\/(\d{5,25})/);
  if (mobileMatch && mobileMatch[1]) return mobileMatch[1];

  return null;
}

/**
 * Checks whether the URL targets a TikTok video (or video short link) rather than
 * a profile, search, or home feed page.
 */
export function isTikTokVideoUrl(urlStr: string): boolean {
  const trimmed = urlStr.trim();
  if (!trimmed) return false;

  // Short links (vm.tiktok.com / vt.tiktok.com)
  if (/^https?:\/\/(?:vm|vt)\.tiktok\.com\/[a-zA-Z0-9_-]+/i.test(trimmed)) {
    return true;
  }

  // App share links (tiktok.com/t/<code-or-id>)
  if (/tiktok\.com\/t\/[a-zA-Z0-9_-]+/i.test(trimmed)) {
    return true;
  }

  // Direct video/photo paths
  return /\/(?:video|photo|v)\/\d{5,25}/i.test(trimmed);
}

/**
 * Normalizes a TikTok video URL to its canonical form: https://www.tiktok.com/video/<id>
 */
export function normalizeTikTokUrl(urlStr: string): string {
  const trimmed = urlStr.trim();
  const videoId = extractTikTokVideoId(trimmed);
  if (videoId) {
    return `https://www.tiktok.com/video/${videoId}`;
  }
  return trimmed;
}

/**
 * Fetches TikTok metadata and direct streams via public TikWM API with rate-limit retry.
 */
async function fetchTikTokTikWM(
  videoUrl: string,
  timeoutMs = 3000
): Promise<{
  title: string;
  author?: string;
  thumbnail?: string;
  duration?: number;
  resolution?: string;
  size?: number;
} | null> {
  const doFetch = async () => {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch("https://www.tikwm.com/api/", {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: `url=${encodeURIComponent(videoUrl)}&hd=1`,
        signal: controller.signal,
      });
      clearTimeout(timeoutId);
      if (!res.ok) return null;
      return await res.json();
    } catch {
      clearTimeout(timeoutId);
      return null;
    }
  };

  try {
    let json = await doFetch();
    if (json && json.code === -1 && typeof json.msg === "string" && json.msg.includes("Limit")) {
      // Free Api Limit: 1 request/second backoff
      await new Promise((r) => setTimeout(r, 1100));
      json = await doFetch();
    }

    if (!json || json.code !== 0 || !json.data) return null;

    const data = json.data;
    const author = data.author?.nickname
      ? `${data.author.nickname}${data.author.unique_id ? ` (@${data.author.unique_id})` : ""}`
      : undefined;

    return {
      title: data.title || "TikTok Video",
      author,
      thumbnail: data.origin_cover || data.cover,
      duration: data.duration,
      resolution: "Original / Native",
      size: data.hd_size || data.size,
    };
  } catch (err) {
    console.warn("[TikTokProvider] TikWM fetch failed:", err);
    return null;
  }
}

/**
 * Resolves TikTok metadata via the public oEmbed endpoint.
 * Returns null when the endpoint is unreachable or the video has no media.
 */
async function fetchTikTokOEmbed(
  videoUrl: string,
  timeoutMs = 2500
): Promise<{ title: string; author: string; thumbnail?: string } | null> {
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
    const oembedUrl = `https://www.tiktok.com/oembed?url=${encodeURIComponent(videoUrl)}`;
    const res = await fetch(oembedUrl, { signal: controller.signal });
    clearTimeout(timeoutId);

    if (!res.ok) return null;
    const data = await res.json();
    if (!data || typeof data.title !== "string") return null;

    const author =
      typeof data.author_name === "string" && data.author_name
        ? data.author_name
        : undefined;

    return {
      title: data.title,
      author,
      thumbnail:
        typeof data.thumbnail_url === "string" ? data.thumbnail_url : undefined,
    };
  } catch (err) {
    console.warn("[TikTokProvider] oEmbed fetch failed:", err);
    return null;
  }
}

export class TikTokProvider implements MediaProvider {
  readonly id = "tiktok";
  readonly name = "TikTok";

  canHandle(url: URL): boolean {
    const host = url.hostname.toLowerCase();
    return (
      host === "tiktok.com" ||
      host === "www.tiktok.com" ||
      host === "m.tiktok.com" ||
      host === "vm.tiktok.com" ||
      host === "vt.tiktok.com"
    );
  }

  async resolve(url: string): Promise<MediaInfo> {
    const trimmed = url.trim();

    if (!isTikTokVideoUrl(trimmed)) {
      throw new Error("URL does not point to a specific TikTok video (e.g. user profile or feed URL)");
    }

    const videoId = extractTikTokVideoId(trimmed);
    const canonicalUrl = normalizeTikTokUrl(trimmed);

    // 1. Try TikWM for real stream metadata and clean thumbnails
    const tikwm = await fetchTikTokTikWM(canonicalUrl);

    // 2. Client-side oEmbed resolution fallback
    const oembed = tikwm ? null : ((await fetchTikTokOEmbed(trimmed)) ?? (await fetchTikTokOEmbed(canonicalUrl)));

    // 3. Fallback / enrichment via native IPC (Tauri backend or Node dev-backend)
    try {
      const ipcInfo = await safeInvoke<MediaInfo>("resolve_media", {
        url: canonicalUrl,
      });
      if (ipcInfo && ipcInfo.title && ipcInfo.title !== "TikTok Media") {
        const detectedRes = ipcInfo.formats?.find(f => f.ext === "mp4")?.resolution || tikwm?.resolution || "Original / Native";
        return {
          ...ipcInfo,
          provider: "tiktok",
          title: tikwm?.title || oembed?.title || ipcInfo.title,
          author: tikwm?.author || oembed?.author || ipcInfo.author,
          thumbnail: tikwm?.thumbnail || oembed?.thumbnail || ipcInfo.thumbnail,
          duration: tikwm?.duration || ipcInfo.duration,
          formats: ipcInfo.formats?.length ? ipcInfo.formats : [
            { format_id: "best-mp4", ext: "mp4", resolution: detectedRes, filesize: tikwm?.size },
            { format_id: "best-mp3", ext: "mp3" },
          ],
        };
      }
    } catch (err) {
      console.warn("[TikTokProvider] Backend resolve_media failed:", err);
    }

    // 4. Deterministic fallback so the UI always has a resolvable preview card
    const finalRes = tikwm?.resolution || "Original / Native";
    return {
      url: canonicalUrl,
      provider: "tiktok",
      title: tikwm?.title || oembed?.title || (videoId ? `TikTok Video (${videoId})` : "TikTok Video"),
      author: tikwm?.author || oembed?.author,
      thumbnail: tikwm?.thumbnail || oembed?.thumbnail,
      duration: tikwm?.duration,
      formats: [
        { format_id: "best-mp4", ext: "mp4", resolution: finalRes, filesize: tikwm?.size },
        { format_id: "best-mp3", ext: "mp3" },
      ],
      description: tikwm?.author || oembed?.author
        ? `Video by ${tikwm?.author || oembed?.author}`
        : "TikTok video",
    };
  }

  async download(request: DownloadRequest): Promise<DownloadResult> {
    const job = await safeInvoke<DownloadJob>("start_download", { request });
    return { job };
  }
}

export default TikTokProvider;