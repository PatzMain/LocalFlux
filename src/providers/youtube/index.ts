import { safeInvoke } from "../../utils/ipc";
import { DownloadJob, DownloadRequest, MediaInfo } from "../../types";
import { DownloadResult, MediaProvider } from "../types";

export function extractYouTubeVideoId(urlStr: string): string | null {
  const trimmed = urlStr.trim();
  if (!trimmed) return null;

  // 1. Check v= query parameter
  const vMatch = trimmed.match(/[?&]v=([a-zA-Z0-9_-]{11})/);
  if (vMatch && vMatch[1]) return vMatch[1];

  // 2. Check youtu.be/<id>
  const shortMatch = trimmed.match(/youtu\.be\/([a-zA-Z0-9_-]{11})/);
  if (shortMatch && shortMatch[1]) return shortMatch[1];

  // 3. Check shorts/<id>
  const shortsMatch = trimmed.match(/shorts\/([a-zA-Z0-9_-]{11})/);
  if (shortsMatch && shortsMatch[1]) return shortsMatch[1];

  // 4. Check embed/<id>, live/<id>, or v/<id>
  const pathMatch = trimmed.match(/(?:embed|live|v)\/([a-zA-Z0-9_-]{11})/);
  if (pathMatch && pathMatch[1]) return pathMatch[1];

  return null;
}

export class YouTubeProvider implements MediaProvider {
  readonly id = "youtube";
  readonly name = "YouTube";

  canHandle(url: URL): boolean {
    const host = url.hostname.toLowerCase();
    return (
      host === "youtube.com" ||
      host === "www.youtube.com" ||
      host === "m.youtube.com" ||
      host === "music.youtube.com" ||
      host === "youtu.be"
    );
  }

  async resolve(url: string): Promise<MediaInfo> {
    const trimmed = url.trim();
    const videoId = extractYouTubeVideoId(trimmed);

    if (videoId) {
      const normalizedUrl = `https://www.youtube.com/watch?v=${videoId}`;
      const defaultThumbnail = `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;

      // 1. Direct client-side YouTube oEmbed query
      try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 6000);
        const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(normalizedUrl)}&format=json`;

        const res = await fetch(oembedUrl, { signal: controller.signal });
        clearTimeout(timeoutId);

        if (res.ok) {
          const data = await res.json();
          return {
            url: normalizedUrl,
            provider: "youtube",
            title: data.title || `YouTube Video (${videoId})`,
            author: data.author_name || undefined,
            thumbnail: data.thumbnail_url || defaultThumbnail,
            formats: [
              { format_id: "best-mp4", ext: "mp4", resolution: "1080p" },
              { format_id: "720-mp4", ext: "mp4", resolution: "720p" },
              { format_id: "best-mp3", ext: "mp3" },
            ],
            description: data.author_name ? `Channel: ${data.author_name}` : undefined,
          };
        }
      } catch (err) {
        console.warn("[YouTubeProvider] Client oEmbed fetch failed, attempting backend/fallback:", err);
      }

      // 2. Fallback to native IPC if available and valid
      try {
        const ipcInfo = await safeInvoke<MediaInfo>("resolve_media", { url: normalizedUrl });
        if (ipcInfo && ipcInfo.thumbnail && ipcInfo.title && ipcInfo.title !== "YouTube Media") {
          return {
            ...ipcInfo,
            thumbnail: ipcInfo.thumbnail || defaultThumbnail,
          };
        }
      } catch {}

      // 3. Fallback to clean ID-based info with guaranteed real thumbnail
      return {
        url: normalizedUrl,
        provider: "youtube",
        title: `YouTube Media (${videoId})`,
        thumbnail: defaultThumbnail,
        formats: [
          { format_id: "best-mp4", ext: "mp4", resolution: "1080p" },
          { format_id: "720-mp4", ext: "mp4", resolution: "720p" },
          { format_id: "best-mp3", ext: "mp3" },
        ],
      };
    }

    return await safeInvoke<MediaInfo>("resolve_media", { url: trimmed });
  }

  async download(request: DownloadRequest): Promise<DownloadResult> {
    const job = await safeInvoke<DownloadJob>("start_download", { request });
    return { job };
  }
}
