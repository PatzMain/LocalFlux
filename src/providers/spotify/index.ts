import { safeInvoke } from "../../utils/ipc";
import { DownloadRequest, DownloadJob, MediaInfo } from "../../types";
import { DownloadResult, MediaProvider } from "../types";
import {
  parseSpotifyUrl,
  parseSpotifyEmbedHtml,
  entityToMediaInfo,
  spotSaverToMediaInfo,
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

    if (!parsed) {
      return await safeInvoke<MediaInfo>("resolve_media", { url: trimmed });
    }

    const canonicalUrl = `https://open.spotify.com/${parsed.type}/${parsed.id}`;

    // 1. Try SpotSaver metadata resolver (supports track, album, playlist with full tracklists)
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 6000);
      const res = await fetch(`https://spotsaver.net/api/spotify/?url=${encodeURIComponent(canonicalUrl)}`, {
        signal: controller.signal,
        headers: {
          "Referer": "https://spotsaver.net/results/",
          "Accept": "application/json",
        },
      });
      clearTimeout(timeoutId);
      if (res.ok) {
        const data = await res.json();
        if (data && Array.isArray(data.items) && data.items.length > 0) {
          return spotSaverToMediaInfo(data, canonicalUrl, parsed);
        }
      }
    } catch (err) {
      console.warn("[SpotifyProvider] SpotSaver resolution failed, falling back:", err);
    }

    // 2. Try client-side direct fetch of public embed HTML (extracts real artists from __NEXT_DATA__ or <title>)
    try {
      const embedUrl = `https://open.spotify.com/embed/${parsed.type}/${parsed.id}`;
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 6000);
      const res = await fetch(embedUrl, { signal: controller.signal });
      clearTimeout(timeoutId);

      if (res.ok) {
        const html = await res.text();
        const entity = parseSpotifyEmbedHtml(html);
        if (entity) {
          return entityToMediaInfo(entity, canonicalUrl, parsed);
        }
      }
    } catch (err) {
      console.warn("[SpotifyProvider] Client embed fetch failed:", err);
    }

    // 3. Try backend IPC resolution (Rust Tauri backend or Node dev-backend)
    try {
      const backendInfo = await safeInvoke<MediaInfo>("resolve_media", { url: canonicalUrl });
      if (
        backendInfo &&
        backendInfo.title &&
        !backendInfo.title.includes("Legal Compliance Notice")
      ) {
        if (!backendInfo.is_collection || (backendInfo.tracks && backendInfo.tracks.length > 0)) {
          const cleanBackendAuthor = backendInfo.author && backendInfo.author.toLowerCase() !== "spotify"
            ? backendInfo.author
            : undefined;
          return {
            ...backendInfo,
            author: cleanBackendAuthor,
          };
        }
      }
    } catch (err) {
      console.warn("[SpotifyProvider] Backend resolve_media failed:", err);
    }

    // 4. Try public oEmbed API (CORS enabled, provides exact title and thumbnail)
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 5000);
      const oembedUrl = `https://open.spotify.com/oembed?url=${encodeURIComponent(canonicalUrl)}`;
      const res = await fetch(oembedUrl, { signal: controller.signal });
      clearTimeout(timeoutId);
      if (res.ok) {
        const data = await res.json();
        if (data?.title) {
          const isCollection = parsed.type === "album" || parsed.type === "playlist";
          if (!isCollection) {
            return {
              url: canonicalUrl,
              provider: "spotify",
              title: data.title,
              author: undefined, // Never stamp provider_name ("Spotify") as artist
              thumbnail: data.thumbnail_url,
              formats: [
                { format_id: "best-mp3", ext: "mp3" },
                { format_id: "high-mp3", ext: "mp3" },
                { format_id: "medium-mp3", ext: "mp3" },
              ],
              description: `Track • ${data.title}`,
              is_collection: false,
            };
          }
        }
      }
    } catch (err) {
      console.warn("[SpotifyProvider] Fallback oEmbed failed:", err);
    }

    // If a collection cannot load its tracks, throw clear user error rather than silent placeholder
    if (parsed.type === "album" || parsed.type === "playlist") {
      throw new Error(`Unable to load ${parsed.type} tracklist from Spotify. Please check your internet connection or try again.`);
    }

    // 5. Fallback for single track (never assign author as "Spotify")
    return {
      url: canonicalUrl,
      provider: "spotify",
      title: `Spotify Track (${parsed.id})`,
      author: undefined,
      formats: [
        { format_id: "best-mp3", ext: "mp3" },
        { format_id: "high-mp3", ext: "mp3" },
        { format_id: "medium-mp3", ext: "mp3" },
      ],
      description: "Spotify audio track",
      is_collection: false,
    };
  }

  async download(request: DownloadRequest): Promise<DownloadResult> {
    const job = await safeInvoke<DownloadJob>("start_download", { request });
    return { job };
  }
}
