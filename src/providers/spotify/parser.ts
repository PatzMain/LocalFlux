import { MediaInfo, TrackItem } from "../../types";

export interface ParsedSpotifyUrl {
  type: "track" | "album" | "playlist" | "episode";
  id: string;
}

export function parseSpotifyUrl(urlStr: string): ParsedSpotifyUrl | null {
  const trimmed = urlStr.trim();
  if (!trimmed) return null;

  // Match: open.spotify.com/(intl-xx/)?(track|album|playlist|episode)/<id>
  const match = trimmed.match(
    /(?:https?:\/\/)?(?:open\.)?spotify\.com\/(?:intl-[a-zA-Z-]+\/)?(track|album|playlist|episode)\/([a-zA-Z0-9]+)/i
  );
  if (match && match[1] && match[2]) {
    return {
      type: match[1].toLowerCase() as ParsedSpotifyUrl["type"],
      id: match[2],
    };
  }

  // Match spotify URI: spotify:(track|album|playlist|episode):<id>
  const uriMatch = trimmed.match(/^spotify:(track|album|playlist|episode):([a-zA-Z0-9]+)$/i);
  if (uriMatch && uriMatch[1] && uriMatch[2]) {
    return {
      type: uriMatch[1].toLowerCase() as ParsedSpotifyUrl["type"],
      id: uriMatch[2],
    };
  }

  return null;
}

/**
 * Parses the raw HTML from open.spotify.com/embed/<type>/<id> or open.spotify.com/<type>/<id>
 * and extracts the serialized JSON from <script id="__NEXT_DATA__"> or fallback metadata tags.
 */
export function parseSpotifyEmbedHtml(html: string): any {
  const match = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/i);
  if (match && match[1]) {
    try {
      const json = JSON.parse(match[1]);
      const entity = json?.props?.pageProps?.state?.data?.entity;
      if (entity) return entity;
    } catch (err) {
      console.warn("[SpotifyParser] Failed to parse __NEXT_DATA__ JSON:", err);
    }
  }

  // Fallback: extract title and artist from HTML title tag
  // Pattern: "<title>Song Title - song and lyrics by Artist | Spotify</title>"
  let title: string | undefined;
  let artist: string | undefined;

  const titleTagMatch = html.match(/<title>([^<]+)<\/title>/i);
  if (titleTagMatch && titleTagMatch[1]) {
    const rawTitle = titleTagMatch[1].replace(/\s*\|\s*Spotify$/i, "").trim();
    const songByMatch = rawTitle.match(/^(.*?)\s*-\s*(?:song and lyrics by|song by)\s+(.*?)$/i);
    if (songByMatch) {
      title = songByMatch[1].trim();
      artist = songByMatch[2].trim();
    } else if (rawTitle.includes(" - ")) {
      const parts = rawTitle.split(" - ");
      if (parts.length >= 2) {
        title = parts[0].trim();
        artist = parts[1].trim();
      }
    }
  }

  // Fallback: OpenGraph description "Artist · Song · Year"
  const ogDesc = html.match(/<meta\s+(?:property|name)=["'](?:og:description|twitter:description)["']\s+content=["']([^"']+)["']/i)
    || html.match(/<meta\s+content=["']([^"']+)["']\s+(?:property|name)=["'](?:og:description|twitter:description)["']/i);
  if (ogDesc && ogDesc[1] && !artist) {
    const desc = ogDesc[1].trim();
    const dotParts = desc.split("·").map(s => s.trim());
    if (dotParts.length > 0 && dotParts[0].length > 0 && !dotParts[0].toLowerCase().includes("spotify")) {
      artist = dotParts[0];
    }
  }

  const ogTitle = html.match(/<meta\s+(?:property|name)=["']og:title["']\s+content=["']([^"']+)["']/i)
    || html.match(/<meta\s+content=["']([^"']+)["']\s+(?:property|name)=["']og:title["']/i);
  if (ogTitle && ogTitle[1] && !title) {
    title = ogTitle[1].trim();
  }

  const ogImage = html.match(/<meta\s+(?:property|name)=["']og:image["']\s+content=["']([^"']+)["']/i)
    || html.match(/<meta\s+content=["']([^"']+)["']\s+(?:property|name)=["']og:image["']/i);
  const image = ogImage ? ogImage[1] : undefined;

  if (title || artist) {
    return {
      title: title || undefined,
      name: title || undefined,
      subtitle: artist || undefined,
      artists: artist ? [{ name: artist }] : [],
      visualIdentity: image ? { image: [{ url: image }] } : undefined,
    };
  }

  return null;
}

export function normalizeSpotifyImageUrl(url?: string | null): string | undefined {
  if (!url || typeof url !== "string") return undefined;
  const trimmed = url.trim();
  if (!trimmed) return undefined;
  if (trimmed.startsWith("http://") && (trimmed.includes("scdn.co") || trimmed.includes("spotifycdn.com"))) {
    return "https://" + trimmed.slice("http://".length);
  }
  return trimmed;
}

/**
 * Returns an alternate official Spotify image CDN host if the primary host fails in a WebView or downloader.
 */
export function getSpotifyFallbackImageUrl(url?: string | null): string | undefined {
  const normalized = normalizeSpotifyImageUrl(url);
  if (!normalized) return undefined;
  const cdnMatch = normalized.match(/^https:\/\/image-cdn-[a-z0-9-]+\.spotifycdn\.com\/image\/([a-f0-9]+.*)$/i);
  if (cdnMatch && cdnMatch[1]) {
    return `https://i.scdn.co/image/${cdnMatch[1]}`;
  }
  const scdnMatch = normalized.match(/^https:\/\/i\.scdn\.co\/image\/([a-f0-9]+.*)$/i);
  if (scdnMatch && scdnMatch[1]) {
    return `https://image-cdn-ak.spotifycdn.com/image/${scdnMatch[1]}`;
  }
  return undefined;
}

/**
 * Extracts the best quality image URL from Spotify visualIdentity, coverArt, or thumbnail fields.
 */
function extractBestImage(entity: any): string | undefined {
  if (!entity || typeof entity !== "object") return undefined;

  const candidates = [
    entity.visualIdentity?.image,
    entity.coverArt?.sources,
    entity.albumOfTrack?.coverArt?.sources,
    entity.images,
  ];

  for (const list of candidates) {
    if (Array.isArray(list) && list.length > 0) {
      const sorted = [...list].sort(
        (a: any, b: any) =>
          (b?.maxWidth || b?.width || 0) - (a?.maxWidth || a?.width || 0)
      );
      const best = normalizeSpotifyImageUrl(sorted[0]?.url);
      if (best) return best;
    }
  }

  return normalizeSpotifyImageUrl(entity.thumbnail || entity.thumbnail_url);
}

/**
 * Converts the extracted entity data into a strongly-typed LocalFlux MediaInfo object.
 */
export function entityToMediaInfo(entity: any, originalUrl: string, parsedUrl: ParsedSpotifyUrl): MediaInfo {
  const title = entity.title || entity.name || `Spotify ${parsedUrl.type}`;
  const artistsJoined = Array.isArray(entity.artists)
    ? entity.artists
        .map((a: any) => (typeof a === "string" ? a : a?.name))
        .filter((n: any) => typeof n === "string" && n.trim() && n.trim().toLowerCase() !== "spotify")
        .join(", ")
    : "";
  const rawAuthor =
    (typeof entity.subtitle === "string" && entity.subtitle.trim().toLowerCase() !== "spotify"
      ? entity.subtitle.trim()
      : "") || artistsJoined;
  const author = rawAuthor && rawAuthor.toLowerCase() !== "spotify" ? rawAuthor : undefined;
  const thumbnail = extractBestImage(entity);
  const isCollection = parsedUrl.type === "album" || parsedUrl.type === "playlist";

  const formats = [
    { format_id: "best-mp3", ext: "mp3" },
    { format_id: "high-mp3", ext: "mp3" },
    { format_id: "medium-mp3", ext: "mp3" },
  ];

  if (isCollection && Array.isArray(entity.trackList)) {
    const albumName = parsedUrl.type === "album" ? title : undefined;

    const tracks: TrackItem[] = entity.trackList.map((t: any, index: number) => {
      const trackId = t.uri ? t.uri.replace("spotify:track:", "") : `track-${index + 1}`;
      const tRawArtist = t.subtitle || author;
      const tArtist = tRawArtist && tRawArtist.toLowerCase() !== "spotify" ? tRawArtist : undefined;
      return {
        id: trackId,
        position: index + 1,
        title: t.title || `Track ${index + 1}`,
        artist: tArtist,
        album: albumName,
        duration_ms: t.duration || undefined,
        thumbnail: extractBestImage(t) || thumbnail,
        preview_url: t.audioPreview?.url || undefined,
        selected: true,
      };
    });

    const totalDurationSeconds = Math.round(
      tracks.reduce((acc, tr) => acc + (tr.duration_ms ? tr.duration_ms / 1000 : 0), 0)
    );

    return {
      url: originalUrl,
      provider: "spotify",
      title: title,
      author: author,
      thumbnail: thumbnail,
      duration: totalDurationSeconds > 0 ? totalDurationSeconds : undefined,
      formats,
      description: `${parsedUrl.type === "album" ? "Album" : "Playlist"} • ${tracks.length} tracks`,
      is_collection: true,
      collection_type: parsedUrl.type === "album" ? "album" : "playlist",
      tracks,
    };
  }

  // Single Track
  const durationSec = entity.duration ? Math.round(entity.duration / 1000) : undefined;
  return {
    url: originalUrl,
    provider: "spotify",
    title: title,
    author: author,
    thumbnail: thumbnail,
    duration: durationSec,
    formats,
    description: author ? `Track • ${author} - ${title}` : `Track • ${title}`,
    is_collection: false,
  };
}

/**
 * Converts SpotSaver API response into a LocalFlux MediaInfo object.
 */
export function spotSaverToMediaInfo(data: any, originalUrl: string, parsedUrl: ParsedSpotifyUrl): MediaInfo {
  const isCollection = parsedUrl.type === "album" || parsedUrl.type === "playlist";
  const items = Array.isArray(data?.items) ? data.items : [];
  const firstItem = items[0] || data || {};
  const meta = data?.meta || {};
  const formats = [
    { format_id: "best-mp3", ext: "mp3" },
    { format_id: "high-mp3", ext: "mp3" },
    { format_id: "medium-mp3", ext: "mp3" },
  ];

  if (isCollection && items.length > 0) {
    const title =
      (typeof meta.title === "string" && meta.title.trim()) ||
      (typeof firstItem.album === "string" && firstItem.album.trim()) ||
      (parsedUrl.type === "album" ? "Spotify Album" : "Spotify Playlist");
    const rawAuthor = meta.artist || meta.owner || firstItem.artist;
    const author =
      typeof rawAuthor === "string" && rawAuthor.trim() && rawAuthor.trim().toLowerCase() !== "spotify"
        ? rawAuthor.trim()
        : undefined;
    const thumbnail = normalizeSpotifyImageUrl(meta.thumbnail || firstItem.thumbnail);

    const tracks: TrackItem[] = items.map((item: any, index: number) => {
      const itemRawArtist = item.artist || author;
      const itemArtist =
        typeof itemRawArtist === "string" && itemRawArtist.trim() && itemRawArtist.trim().toLowerCase() !== "spotify"
          ? itemRawArtist.trim()
          : undefined;
      return {
        id: item.id || `track-${index + 1}`,
        position: index + 1,
        title: item.title || `Track ${index + 1}`,
        artist: itemArtist,
        album: (typeof item.album === "string" && item.album.trim()) || (parsedUrl.type === "album" ? title : undefined),
        duration_ms: item.duration ? item.duration * 1000 : undefined,
        thumbnail: normalizeSpotifyImageUrl(item.thumbnail) || thumbnail,
        preview_url: item.previewUrl || undefined,
        selected: true,
      };
    });

    const totalDurationSeconds = Math.round(
      tracks.reduce((acc, tr) => acc + (tr.duration_ms ? tr.duration_ms / 1000 : 0), 0)
    );

    return {
      url: originalUrl,
      provider: "spotify",
      title,
      author,
      thumbnail,
      duration: totalDurationSeconds > 0 ? totalDurationSeconds : undefined,
      formats,
      description: `${parsedUrl.type === "album" ? "Album" : "Playlist"} • ${tracks.length} tracks`,
      is_collection: true,
      collection_type: parsedUrl.type === "album" ? "album" : "playlist",
      tracks,
    };
  }

  // Single track
  const rawSingleArtist = firstItem.artist;
  const singleArtist =
    typeof rawSingleArtist === "string" && rawSingleArtist.trim() && rawSingleArtist.trim().toLowerCase() !== "spotify"
      ? rawSingleArtist.trim()
      : undefined;
  const trackTitle = firstItem.title || "Spotify Track";

  return {
    url: originalUrl,
    provider: "spotify",
    title: trackTitle,
    author: singleArtist,
    thumbnail: normalizeSpotifyImageUrl(firstItem.thumbnail || meta.thumbnail),
    duration: firstItem.duration || undefined,
    formats,
    description: singleArtist ? `Track • ${singleArtist} - ${trackTitle}` : `Track • ${trackTitle}`,
    is_collection: false,
  };
}
