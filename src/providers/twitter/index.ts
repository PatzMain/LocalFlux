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
 * - https://twitter.com/i/web/status/1234567890123456789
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
 * Checks whether the URL targets a Twitter/X post (or shortened post link) rather than
 * a profile, search, or home feed page.
 */
export function isTwitterStatusUrl(urlStr: string): boolean {
  const trimmed = urlStr.trim();
  if (!trimmed) return false;

  // Short link on t.co
  if (/^https?:\/\/(?:www\.)?t\.co\/[a-zA-Z0-9]+/i.test(trimmed)) {
    return true;
  }

  return /\/status(?:es)?\/\d{5,25}/i.test(trimmed);
}

/**
 * Normalizes a Twitter/X status URL to its canonical form.
 * Returns null when the URL does not point at a status (e.g. profile pages).
 */
export function normalizeTwitterUrl(urlStr: string): string | null {
  const statusId = extractTwitterStatusId(urlStr);
  if (!statusId) {
    const trimmed = urlStr.trim();
    if (/^https?:\/\/(?:www\.)?t\.co\/[a-zA-Z0-9]+/i.test(trimmed)) {
      return trimmed;
    }
    return null;
  }
  return `https://twitter.com/i/web/status/${statusId}`;
}

/**
 * Generates Twitter Syndication token for unofficial public tweet-result endpoint.
 */
function getSyndicationToken(id: string): string {
  try {
    return ((Number(id) / 1e15) * Math.PI).toString(36).replace(/(0+|\.)/g, "");
  } catch {
    return "";
  }
}

/**
 * Attempts to resolve Twitter media metadata and native video variants directly.
 */
async function fetchTwitterSyndication(
  statusId: string,
  timeoutMs = 6000
): Promise<{ title: string; author?: string; thumbnail?: string; resolution?: string; duration?: number } | null> {
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
    const token = getSyndicationToken(statusId);
    const url = `https://cdn.syndication.twimg.com/tweet-result?id=${statusId}&token=${token}`;
    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timeoutId);

    if (!res.ok) return null;
    const data = await res.json();
    if (!data) return null;

    const author = data.user?.name ? `${data.user.name} (@${data.user.screen_name || ""})` : undefined;
    const title = data.text ? data.text.slice(0, 100) : `Twitter/X Post (${statusId})`;

    let thumbnail: string | undefined = undefined;
    let resolution: string | undefined = undefined;
    let duration: number | undefined = undefined;

    const mediaList = data.mediaDetails || (data.video ? [data.video] : []);
    const videoMedia = mediaList.find((m: any) => m.type === "video" || m.video_info);

    if (videoMedia) {
      thumbnail = videoMedia.media_url_https || videoMedia.poster;
      if (videoMedia.original_info?.width && videoMedia.original_info?.height) {
        resolution = `${videoMedia.original_info.width}x${videoMedia.original_info.height}`;
      }
      if (videoMedia.video_info?.duration_millis) {
        duration = Math.round(videoMedia.video_info.duration_millis / 1000);
      }
      if (!resolution && Array.isArray(videoMedia.video_info?.variants)) {
        // Find highest bitrate mp4 variant and extract resolution from URL if present
        const mp4s = videoMedia.video_info.variants.filter((v: any) => v.content_type === "video/mp4");
        mp4s.sort((a: any, b: any) => (b.bitrate || 0) - (a.bitrate || 0));
        for (const variant of mp4s) {
          const match = variant.url?.match(/\/vid\/(?:avc1\/)?(\d+x\d+)\//);
          if (match && match[1]) {
            resolution = match[1];
            break;
          }
        }
      }
    }

    return { title, author, thumbnail, resolution, duration };
  } catch (err) {
    console.warn("[TwitterXProvider] Syndication fetch failed:", err);
    return null;
  }
}

/**
 * Resolves Twitter/X metadata via the public oEmbed endpoint.
 * Always sends twitter.com URLs as publish.twitter.com does not support x.com.
 */
async function fetchTwitterOEmbed(
  statusUrl: string,
  timeoutMs = 6000
): Promise<{ title: string; author: string; thumbnail?: string } | null> {
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

    // Enforce twitter.com domain for publish.twitter.com compatibility
    const safeUrl = statusUrl.replace(/^https?:\/\/(?:www\.)?x\.com/i, "https://twitter.com");
    const oembedUrl = `https://publish.twitter.com/oembed?url=${encodeURIComponent(safeUrl)}`;
    const res = await fetch(oembedUrl, { signal: controller.signal });
    clearTimeout(timeoutId);

    if (!res.ok) return null;
    const data = await res.json();
    if (!data || typeof data.title !== "string") return null;

    const author =
      typeof data.author_name === "string" && data.author_name
        ? data.author_name
        : undefined;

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
      host === "mobile.x.com" ||
      host === "fxtwitter.com" ||
      host === "vxtwitter.com" ||
      host === "t.co"
    );
  }

  async resolve(url: string): Promise<MediaInfo> {
    const trimmed = url.trim();

    if (!isTwitterStatusUrl(trimmed)) {
      throw new Error("URL does not point to a specific Twitter/X post (e.g. user profile or feed URL)");
    }

    const statusId = extractTwitterStatusId(trimmed);

    // If status ID cannot be parsed directly (e.g. t.co shortened link), delegate to backend
    if (!statusId) {
      try {
        const backendInfo = await safeInvoke<MediaInfo>("resolve_media", { url: trimmed });
        if (backendInfo && backendInfo.url) {
          return {
            ...backendInfo,
            provider: "twitter_x",
            formats: backendInfo.formats?.length ? backendInfo.formats : [
              { format_id: "best-mp4", ext: "mp4", resolution: "Original / Native" },
              { format_id: "best-mp3", ext: "mp3" },
            ],
          };
        }
      } catch (err) {
        console.warn("[TwitterXProvider] Backend resolution of short URL failed:", err);
      }
    }

    const canonicalUrl = statusId ? `https://twitter.com/i/web/status/${statusId}` : trimmed;

    // 1. Try Twitter Syndication API for real native dimensions
    const syndication = statusId ? await fetchTwitterSyndication(statusId) : null;

    // 2. Client-side oEmbed resolution fallback
    const oembed = syndication ? null : await fetchTwitterOEmbed(canonicalUrl);

    // 3. Fallback / enrichment via native IPC (Tauri backend or Node dev-backend)
    try {
      const ipcInfo = await safeInvoke<MediaInfo>("resolve_media", {
        url: canonicalUrl,
      });
      if (ipcInfo && ipcInfo.title && ipcInfo.title !== "Twitter/X Media") {
        const nativeRes = syndication?.resolution || ipcInfo.formats?.find(f => f.ext === "mp4")?.resolution || "Original / Native";
        return {
          ...ipcInfo,
          provider: "twitter_x",
          title: syndication?.title || oembed?.title || ipcInfo.title,
          author: syndication?.author || oembed?.author || ipcInfo.author,
          thumbnail: syndication?.thumbnail || ipcInfo.thumbnail,
          duration: syndication?.duration || ipcInfo.duration,
          formats: ipcInfo.formats?.length ? ipcInfo.formats : [
            { format_id: "best-mp4", ext: "mp4", resolution: nativeRes },
            { format_id: "best-mp3", ext: "mp3" },
          ],
        };
      }
    } catch (err) {
      console.warn("[TwitterXProvider] Backend resolve_media failed:", err);
    }

    // 4. Deterministic fallback with real resolution if discovered
    const detectedRes = syndication?.resolution || "Original / Native";
    return {
      url: canonicalUrl,
      provider: "twitter_x",
      title: syndication?.title || oembed?.title || (statusId ? `Twitter/X Post (${statusId})` : "Twitter/X Post"),
      author: syndication?.author || oembed?.author,
      thumbnail: syndication?.thumbnail || oembed?.thumbnail,
      duration: syndication?.duration,
      formats: [
        { format_id: "best-mp4", ext: "mp4", resolution: detectedRes },
        { format_id: "best-mp3", ext: "mp3" },
      ],
      description: syndication?.author || oembed?.author
        ? `Post by ${syndication?.author || oembed?.author}`
        : "Twitter/X media post",
    };
  }

  async download(request: DownloadRequest): Promise<DownloadResult> {
    const statusId = extractTwitterStatusId(request.url);
    const enrichedRequest: DownloadRequest = {
      ...request,
      provider: "twitter_x",
      author: request.author || undefined,
      title: request.title || (statusId ? `Twitter/X Post (${statusId})` : "Twitter/X Media"),
    };
    const job = await safeInvoke<DownloadJob>("start_download", { request: enrichedRequest });
    return { job };
  }
}

export default TwitterXProvider;
