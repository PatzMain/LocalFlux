import { safeInvoke } from "../../utils/ipc";
import { DownloadRequest, DownloadJob, MediaInfo } from "../../types";
import { DownloadResult, MediaProvider } from "../types";
import {
  parseSpotifyUrl,
  parseSpotifyEmbedHtml,
  entityToMediaInfo,
} from "./parser";

export class SpotifyProvider implements MediaProvider {
  readonly id = "spotify";
  readonly name = "Spotify";

  canHandle(url: URL): boolean {
    const host = url.hostname.toLowerCase();
    return (
      host === "open.spotify.com" ||
      host === "spotify.com" ||
      host.endsWith(".spotify.com") ||
      url.protocol === "spotify:"
    );
  }

  async resolve(url: string): Promise<MediaInfo> {
    const trimmed = url.trim();
    const parsed = parseSpotifyUrl(trimmed);

    if (parsed) {
      const embedUrl = `https://open.spotify.com/embed/${parsed.type}/${parsed.id}`;

      // 1. Try client-side direct fetch of public embed HTML
      try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 6000);
        const res = await fetch(embedUrl, { signal: controller.signal });
        clearTimeout(timeoutId);

        if (res.ok) {
          const html = await res.text();
          const entity = parseSpotifyEmbedHtml(html);
          if (entity) {
            return entityToMediaInfo(entity, trimmed, parsed);
          }
        }
      } catch (err) {
        console.warn("[SpotifyProvider] Client embed fetch failed, attempting backend resolution:", err);
      }

      // 2. Try backend IPC resolution (Rust Tauri backend or Node dev-backend)
      try {
        const backendInfo = await safeInvoke<MediaInfo>("resolve_media", { url: trimmed });
        if (
          backendInfo &&
          backendInfo.title &&
          !backendInfo.title.includes("Legal Compliance Notice")
        ) {
          return backendInfo;
        }
      } catch (err) {
        console.warn("[SpotifyProvider] Backend resolve_media failed:", err);
      }

      // 3. Fallback to public oEmbed API
      try {
        const oembedUrl = `https://open.spotify.com/oembed?url=${encodeURIComponent(trimmed)}`;
        const res = await fetch(oembedUrl);
        if (res.ok) {
          const data = await res.json();
          return {
            url: trimmed,
            provider: "spotify",
            title: data.title || `Spotify ${parsed.type}`,
            author: data.provider_name || "Spotify",
            thumbnail: data.thumbnail_url,
            formats: [
              { format_id: "best-mp3", ext: "mp3" },
              { format_id: "high-mp3", ext: "mp3" },
              { format_id: "medium-mp3", ext: "mp3" },
            ],
            description: `Spotify ${parsed.type} • Audio will match and convert to MP3`,
            is_collection: parsed.type === "album" || parsed.type === "playlist",
          };
        }
      } catch (err) {
        console.warn("[SpotifyProvider] Fallback oEmbed failed:", err);
      }

      // 4. Fallback if offline/unreachable
      return {
        url: trimmed,
        provider: "spotify",
        title: `Spotify ${parsed.type.toUpperCase()} (${parsed.id})`,
        author: "Spotify",
        formats: [
          { format_id: "best-mp3", ext: "mp3" },
          { format_id: "high-mp3", ext: "mp3" },
          { format_id: "medium-mp3", ext: "mp3" },
        ],
        description: `Spotify ${parsed.type} audio source`,
        is_collection: parsed.type === "album" || parsed.type === "playlist",
      };
    }

    // Default IPC fallback
    return await safeInvoke<MediaInfo>("resolve_media", { url: trimmed });
  }

  async download(request: DownloadRequest): Promise<DownloadResult> {
    const job = await safeInvoke<DownloadJob>("start_download", { request });
    return { job };
  }
}
