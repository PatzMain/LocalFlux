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

/**
 * Extracts the best quality image URL from Spotify visualIdentity or coverArt sources.
 */
function extractBestImage(entity: any): string | undefined {
  if (entity.visualIdentity?.image && Array.isArray(entity.visualIdentity.image)) {
    // Prefer highest resolution image
    const sorted = [...entity.visualIdentity.image].sort(
      (a: any, b: any) => (b.maxWidth || b.width || 0) - (a.maxWidth || a.width || 0)
    );
    if (sorted[0]?.url) return sorted[0].url;
  }

  if (entity.coverArt?.sources && Array.isArray(entity.coverArt.sources)) {
    const sorted = [...entity.coverArt.sources].sort(
      (a: any, b: any) => (b.width || 0) - (a.width || 0)
    );
    if (sorted[0]?.url) return sorted[0].url;
  }

  return undefined;
}

/**
 * Converts the extracted entity data into a strongly-typed LocalFlux MediaInfo object.
 */
export function entityToMediaInfo(entity: any, originalUrl: string, parsedUrl: ParsedSpotifyUrl): MediaInfo {
  const title = entity.title || entity.name || `Spotify ${parsedUrl.type}`;
  const rawAuthor = entity.subtitle || entity.artists?.[0]?.name;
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
        thumbnail: thumbnail,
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
  const firstItem = items[0] || {};
  const formats = [
    { format_id: "best-mp3", ext: "mp3" },
    { format_id: "high-mp3", ext: "mp3" },
    { format_id: "medium-mp3", ext: "mp3" },
  ];

  if (isCollection && items.length > 0) {
    const title = firstItem.album || (parsedUrl.type === "album" ? "Spotify Album" : "Spotify Playlist");
    const rawAuthor = firstItem.artist;
    const author = rawAuthor && rawAuthor.toLowerCase() !== "spotify" ? rawAuthor : undefined;
    const thumbnail = firstItem.thumbnail;

    const tracks: TrackItem[] = items.map((item: any, index: number) => {
      const itemRawArtist = item.artist || author;
      const itemArtist = itemRawArtist && itemRawArtist.toLowerCase() !== "spotify" ? itemRawArtist : undefined;
      return {
        id: item.id || `track-${index + 1}`,
        position: index + 1,
        title: item.title || `Track ${index + 1}`,
        artist: itemArtist,
        album: item.album || (parsedUrl.type === "album" ? title : undefined),
        duration_ms: item.duration ? item.duration * 1000 : undefined,
        thumbnail: item.thumbnail || thumbnail,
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
  const singleArtist = rawSingleArtist && rawSingleArtist.toLowerCase() !== "spotify" ? rawSingleArtist : undefined;
  const trackTitle = firstItem.title || "Spotify Track";

  return {
    url: originalUrl,
    provider: "spotify",
    title: trackTitle,
    author: singleArtist,
    thumbnail: firstItem.thumbnail,
    duration: firstItem.duration || undefined,
    formats,
    description: singleArtist ? `Track • ${singleArtist} - ${trackTitle}` : `Track • ${trackTitle}`,
    is_collection: false,
  };
}
