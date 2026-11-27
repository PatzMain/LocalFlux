import { isTauriAvailable, safeInvoke } from "../../utils/ipc";
import { DownloadRequest, DownloadJob, MediaInfo } from "../../types";
import { DownloadResult, MediaProvider } from "../types";
import {
  parseSpotifyUrl,
  parseSpotifyEmbedHtml,
  entityToMediaInfo,
  spotSaverToMediaInfo,
  normalizeSpotifyImageUrl,
} from "./parser";

const SPOTIFY_PLACEHOLDER_RE = /^Spotify (Track|Album|Playlist|Episode) \([^)]+\)$/i;

function isPlaceholderTitle(title?: string): boolean {
  return !title || SPOTIFY_PLACEHOLDER_RE.test(title.trim());
}

async function fetchSpotifyOEmbed(
  canonicalUrl: string
): Promise<{ title?: string; thumbnail?: string } | null> {
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 5000);
    const oembedUrl = `https://open.spotify.com/oembed?url=${encodeURIComponent(canonicalUrl)}`;
    const res = await fetch(oembedUrl, { signal: controller.signal });
    clearTimeout(timeoutId);
    if (!res.ok) return null;
    const data = await res.json();
    return {
      title: typeof data?.title === "string" && data.title.trim() ? data.title.trim() : undefined,
      thumbnail: normalizeSpotifyImageUrl(data?.thumbnail_url),
    };
  } catch (err) {
    console.warn("[SpotifyProvider] oEmbed lookup failed:", err);
    return null;
  }
}

async function enrichSpotifyArtwork(info: MediaInfo, canonicalUrl: string): Promise<MediaInfo> {
  let thumbnail = normalizeSpotifyImageUrl(info.thumbnail);
  if (!thumbnail) {
    const oembed = await fetchSpotifyOEmbed(canonicalUrl);
    if (oembed?.thumbnail) {
      thumbnail = oembed.thumbnail;
    }
  }
  const tracks = info.tracks?.map((t) => ({
    ...t,
    thumbnail: normalizeSpotifyImageUrl(t.thumbnail) || thumbnail,
  }));

  return {
    ...info,
    thumbnail,
    tracks,
  };
}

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
    const isCollection = parsed.type === "album" || parsed.type === "playlist";

    const tryBackendResolve = async (): Promise<MediaInfo | null> => {
      try {
        const backendInfo = await safeInvoke<MediaInfo>("resolve_media", { url: canonicalUrl });
        if (
          backendInfo &&
          backendInfo.title &&
          !backendInfo.title.includes("Legal Compliance Notice") &&
          (!isPlaceholderTitle(backendInfo.title) || Boolean(backendInfo.thumbnail))
        ) {
          if (!backendInfo.is_collection || (backendInfo.tracks && backendInfo.tracks.length > 0)) {
            const cleanBackendAuthor =
              backendInfo.author && backendInfo.author.toLowerCase() !== "spotify"
                ? backendInfo.author
                : undefined;
            return await enrichSpotifyArtwork(
              {
                ...backendInfo,
                author: cleanBackendAuthor,
              },
              canonicalUrl
            );
          }
        }
      } catch (err) {
        console.warn("[SpotifyProvider] Backend resolve_media failed:", err);
      }
      return null;
    };

    // In Tauri WebViews (Android & Desktop), prefer native Rust resolver first because
    // spotsaver.net and open.spotify.com/embed do not send CORS headers.
    if (isTauriAvailable()) {
      const nativeResolved = await tryBackendResolve();
      if (nativeResolved) {
        return nativeResolved;
      }
    }

    // 1. Try client-side public embed HTML (extracts 640px artwork, real track IDs, and artists)
    try {
      const embedUrl = `https://open.spotify.com/embed/${parsed.type}/${parsed.id}`;
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 5500);
      const res = await fetch(embedUrl, { signal: controller.signal });
      clearTimeout(timeoutId);

      if (res.ok) {
        const html = await res.text();
        const entity = parseSpotifyEmbedHtml(html);
        if (entity) {
          const info = entityToMediaInfo(entity, canonicalUrl, parsed);
          if (!isCollection || (info.tracks && info.tracks.length > 0)) {
            return await enrichSpotifyArtwork(info, canonicalUrl);
          }
        }
      }
    } catch (err) {
      console.warn("[SpotifyProvider] Client embed fetch failed:", err);
    }

    // 2. Try SpotSaver metadata resolver (supports track, album, playlist with full tracklists)
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 5500);
      const res = await fetch(`https://spotsaver.net/api/spotify/?url=${encodeURIComponent(canonicalUrl)}`, {
        signal: controller.signal,
        headers: {
          "Accept": "application/json",
        },
      });
      clearTimeout(timeoutId);
      if (res.ok) {
        const data = await res.json();
        if (data && Array.isArray(data.items) && data.items.length > 0) {
          return await enrichSpotifyArtwork(spotSaverToMediaInfo(data, canonicalUrl, parsed), canonicalUrl);
        }
      }
    } catch (err) {
      console.warn("[SpotifyProvider] SpotSaver resolution failed, falling back:", err);
    }

    // 3. Try backend IPC resolution (Node dev-backend or mock fallback when not already tried above)
    if (!isTauriAvailable()) {
      const backendResolved = await tryBackendResolve();
      if (backendResolved) {
        return backendResolved;
      }
    }

    // 4. Try public oEmbed API (CORS `*` enabled, reliably provides exact title and cover art)
    const oembed = await fetchSpotifyOEmbed(canonicalUrl);
    if (oembed?.title && !isCollection) {
      return {
        url: canonicalUrl,
        provider: "spotify",
        title: oembed.title,
        author: undefined, // Never stamp provider_name ("Spotify") as artist
        thumbnail: oembed.thumbnail,
        formats: [
          { format_id: "best-mp3", ext: "mp3" },
          { format_id: "high-mp3", ext: "mp3" },
          { format_id: "medium-mp3", ext: "mp3" },
        ],
        description: `Track • ${oembed.title}`,
        is_collection: false,
      };
    }

    // If a collection cannot load its tracks, throw clear user error rather than silent placeholder
    if (isCollection) {
      throw new Error(`Unable to load ${parsed.type} tracklist from Spotify. Please check your internet connection or try again.`);
    }

    // 5. Fallback for single track (never assign author as "Spotify")
    return {
      url: canonicalUrl,
      provider: "spotify",
      title: `Spotify Track (${parsed.id})`,
      author: undefined,
      thumbnail: oembed?.thumbnail,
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
