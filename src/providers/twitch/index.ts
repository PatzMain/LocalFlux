import { safeInvoke } from "../../utils/ipc";
import { DownloadJob, DownloadRequest, MediaFormat, MediaInfo } from "../../types";
import { DownloadResult, MediaProvider } from "../types";

export const TWITCH_CLIENT_ID = "kimne78kx3ncx6brgo4mv6wki5h1ko";
export const TWITCH_GQL_ENDPOINT = "https://gql.twitch.tv/gql";

export type TwitchMediaType =
  | { type: "vod"; id: string }
  | { type: "clip"; slug: string };

/**
 * Extracts VOD ID or Clip slug from a Twitch URL.
 */
export function extractTwitchMedia(urlStr: string): TwitchMediaType | null {
  const trimmed = urlStr.trim();
  if (!trimmed) return null;

  // 1. Universal Twitch VOD:
  // - /videos/<id>
  // - /<channel>/v/<id> (e.g. mobile app share /crelly/v/2882124660?sr=a)
  // - /<channel>/video/<id>
  // - player.twitch.tv/?video=<id> or ?video=v<id>
  // - twitch.tv/<channel>/schedule?vodID=<id>
  const vodMatch = trimmed.match(
    /(?:(?:www\.|m\.|go\.)?twitch\.tv\/(?:(?:[^/?#]+)\/v(?:ideo)?|videos)\/|player\.twitch\.tv\/\?.*?\bvideo=v?|(?:(?:www\.|m\.)?twitch\.tv\/)[^/?#]+\/schedule\?.*?\bvodID=)(\d+)/i
  );
  if (vodMatch && vodMatch[1]) {
    return { type: "vod", id: vodMatch[1] };
  }

  // 2. Universal Twitch Clip:
  // - clips.twitch.tv/<slug>
  // - twitch.tv/<channel>/clip/<slug>
  // - twitch.tv/clip/<slug>
  // - m.twitch.tv/<channel>/clip/<slug>
  const clipMatch = trimmed.match(
    /(?:clips\.twitch\.tv\/|(?:(?:www\.|m\.|go\.)?twitch\.tv\/(?:[^/?#]+\/)?clip\/))([a-zA-Z0-9_-]+)/i
  );
  if (clipMatch && clipMatch[1]) {
    return { type: "clip", slug: clipMatch[1] };
  }

  return null;
}

/**
 * Checks whether the URL targets a supported Twitch VOD or Clip.
 */
export function isTwitchUrl(urlStr: string): boolean {
  return extractTwitchMedia(urlStr) !== null;
}

/**
 * Normalizes a Twitch URL into its canonical form.
 */
export function normalizeTwitchUrl(urlStr: string): string {
  const media = extractTwitchMedia(urlStr);
  if (!media) return urlStr.trim();
  if (media.type === "vod") {
    return `https://www.twitch.tv/videos/${media.id}`;
  }
  return `https://clips.twitch.tv/${media.slug}`;
}

/**
 * Parses HLS Master Playlist lines into structured MediaFormats.
 */
export function parseTwitchMasterPlaylist(m3u8Text: string): MediaFormat[] {
  const formats: MediaFormat[] = [];
  const lines = m3u8Text.split("\n");

  let currentRes: string | undefined;
  let currentFps: string | undefined;
  let currentBandwidth: number | undefined;
  let currentVariantId: string | undefined;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (line.startsWith("#EXT-X-STREAM-INF:")) {
      const resMatch = line.match(/RESOLUTION=(\d+x\d+)/i);
      const fpsMatch = line.match(/FRAME-RATE=([\d.]+)/i);
      const bwMatch = line.match(/BANDWIDTH=(\d+)/i);
      const variantMatch = line.match(/STABLE-VARIANT-ID="([^"]+)"/i) || line.match(/IVS-NAME="([^"]+)"/i);

      currentRes = resMatch ? resMatch[1] : undefined;
      currentFps = fpsMatch ? `${Math.round(parseFloat(fpsMatch[1]))}fps` : undefined;
      currentBandwidth = bwMatch ? parseInt(bwMatch[1], 10) : undefined;
      currentVariantId = variantMatch ? variantMatch[1] : undefined;
    } else if (line.startsWith("http") && (currentRes || currentVariantId)) {
      const isAudioOnly = currentVariantId?.toLowerCase().includes("audio") || !currentRes;
      const resLabel = currentRes ? `${currentRes}${currentFps ? ` @ ${currentFps}` : ""}` : undefined;
      const formatId = currentVariantId || (currentRes ? currentRes.split("x")[1] + "p" : "best-mp4");

      formats.push({
        format_id: formatId,
        ext: isAudioOnly ? "mp3" : "mp4",
        resolution: isAudioOnly ? "Audio Only" : resLabel,
        filesize: currentBandwidth,
      });

      currentRes = undefined;
      currentFps = undefined;
      currentBandwidth = undefined;
      currentVariantId = undefined;
    }
  }

  // Ensure Audio-Only MP3 option is present
  if (!formats.some(f => f.ext === "mp3" || f.format_id === "audio_only")) {
    formats.push({
      format_id: "audio_only",
      ext: "mp3",
      resolution: "Audio Only (HQ AAC/MP3)",
    });
  }

  return formats;
}

/**
 * Resolves Twitch VOD metadata and stream qualities directly via GQL & Usher API.
 */
async function fetchTwitchVodMetadata(vodId: string, timeoutMs = 8000): Promise<{
  title: string;
  author: string;
  thumbnail?: string;
  duration?: number;
  formats: MediaFormat[];
  description?: string;
} | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    // 1. Fetch VOD info
    const infoRes = await fetch(TWITCH_GQL_ENDPOINT, {
      method: "POST",
      headers: {
        "Client-ID": TWITCH_CLIENT_ID,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        query: `query {
          video(id: "${vodId}") {
            title
            thumbnailURLs(height: 360, width: 640)
            lengthSeconds
            owner {
              displayName
              login
            }
            description
            status
          }
        }`,
      }),
      signal: controller.signal,
    });

    if (!infoRes.ok) return null;
    const infoData = await infoRes.json();
    const videoNode = infoData?.data?.video;
    if (!videoNode) return null;

    const title = videoNode.title || `Twitch VOD (${vodId})`;
    const author = videoNode.owner?.displayName || videoNode.owner?.login || "Twitch Streamer";
    const thumbnail = Array.isArray(videoNode.thumbnailURLs) && videoNode.thumbnailURLs.length > 0
      ? videoNode.thumbnailURLs[0]
      : undefined;
    const duration = typeof videoNode.lengthSeconds === "number" ? videoNode.lengthSeconds : undefined;
    const description = videoNode.description || undefined;

    // 2. Fetch Playback Access Token
    const tokenRes = await fetch(TWITCH_GQL_ENDPOINT, {
      method: "POST",
      headers: {
        "Client-ID": TWITCH_CLIENT_ID,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        operationName: "PlaybackAccessToken",
        query: `query PlaybackAccessToken($vodID: ID!, $playerType: String!) {
          videoPlaybackAccessToken(id: $vodID, params: {platform: "web", playerBackend: "mediaplayer", playerType: $playerType}) {
            value
            signature
          }
        }`,
        variables: {
          vodID: vodId,
          playerType: "embed",
        },
      }),
      signal: controller.signal,
    });

    let formats: MediaFormat[] = [];
    if (tokenRes.ok) {
      const tokenData = await tokenRes.json();
      const token = tokenData?.data?.videoPlaybackAccessToken?.value;
      const sig = tokenData?.data?.videoPlaybackAccessToken?.signature;

      if (token && sig) {
        // 3. Fetch Usher Master Playlist
        const usherUrl = `https://usher.ttvnw.net/vod/v2/${vodId}.m3u8?sig=${sig}&token=${encodeURIComponent(token)}&allow_source=true&allow_audio_only=true&include_unavailable=true&platform=web&player_backend=mediaplayer&playlist_include_framerate=true&supported_codecs=av1,h265,h264`;
        const usherRes = await fetch(usherUrl, { signal: controller.signal });
        if (usherRes.ok) {
          const m3u8Text = await usherRes.text();
          formats = parseTwitchMasterPlaylist(m3u8Text);
        }
      }
    }

    if (formats.length === 0) {
      formats = [
        { format_id: "best-mp4", ext: "mp4", resolution: "Source (1080p60)" },
        { format_id: "720p60", ext: "mp4", resolution: "720p60" },
        { format_id: "audio_only", ext: "mp3", resolution: "Audio Only" },
      ];
    }

    return { title, author, thumbnail, duration, formats, description };
  } catch (err) {
    console.warn("[TwitchProvider] VOD metadata fetch failed:", err);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Resolves Twitch Clip metadata directly via GQL & Clip Token API.
 */
async function fetchTwitchClipMetadata(slug: string, timeoutMs = 8000): Promise<{
  title: string;
  author: string;
  thumbnail?: string;
  duration?: number;
  formats: MediaFormat[];
} | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const clipTokenRes = await fetch(TWITCH_GQL_ENDPOINT, {
      method: "POST",
      headers: {
        "Client-ID": TWITCH_CLIENT_ID,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        operationName: "VideoAccessToken_Clip",
        variables: { slug },
        extensions: {
          persistedQuery: {
            version: 1,
            sha256Hash: "36b89d2507fce29e5ca551df756d27c1cfe079e2609642b4390aa4c35796eb11",
          },
        },
      }),
      signal: controller.signal,
    });

    if (!clipTokenRes.ok) return null;
    const clipTokenData = await clipTokenRes.json();
    const clip = clipTokenData?.data?.clip;
    if (!clip) return null;

    // Fetch Clip info details
    const infoRes = await fetch(TWITCH_GQL_ENDPOINT, {
      method: "POST",
      headers: {
        "Client-ID": TWITCH_CLIENT_ID,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        query: `query {
          clip(slug: "${slug}") {
            title
            thumbnailURL
            durationSeconds
            broadcaster {
              displayName
              login
            }
          }
        }`,
      }),
      signal: controller.signal,
    });

    const infoData = infoRes.ok ? await infoRes.json() : null;
    const clipNode = infoData?.data?.clip;

    const title = clipNode?.title || `Twitch Clip (${slug})`;
    const author = clipNode?.broadcaster?.displayName || clipNode?.broadcaster?.login || "Twitch Creator";
    const thumbnail = clipNode?.thumbnailURL || undefined;
    const duration = typeof clipNode?.durationSeconds === "number" ? clipNode.durationSeconds : undefined;

    const formats: MediaFormat[] = [];
    if (Array.isArray(clip.videoQualities)) {
      for (const q of clip.videoQualities) {
        if (q.quality) {
          formats.push({
            format_id: `${q.quality}p`,
            ext: "mp4",
            resolution: `${q.quality}p`,
          });
        }
      }
    }

    if (formats.length === 0) {
      formats.push({ format_id: "best-mp4", ext: "mp4", resolution: "1080p HD" });
    }

    formats.push({ format_id: "best-mp3", ext: "mp3", resolution: "Audio Only" });

    return { title, author, thumbnail, duration, formats };
  } catch (err) {
    console.warn("[TwitchProvider] Clip metadata fetch failed:", err);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export class TwitchProvider implements MediaProvider {
  id = "twitch";
  name = "Twitch";

  canHandle(url: URL): boolean {
    const host = url.hostname.toLowerCase();
    if (!host.includes("twitch.tv")) return false;
    return isTwitchUrl(url.toString());
  }

  async resolve(urlStr: string): Promise<MediaInfo> {
    const trimmed = urlStr.trim();
    const media = extractTwitchMedia(trimmed);

    if (!media) {
      throw new Error("URL does not point to a supported Twitch VOD or Clip (e.g. /videos/<id> or /clip/<slug>)");
    }

    const canonicalUrl = normalizeTwitchUrl(trimmed);

    // 1. Direct native Twitch GQL resolution
    if (media.type === "vod") {
      const vodMeta = await fetchTwitchVodMetadata(media.id);
      if (vodMeta) {
        return {
          url: canonicalUrl,
          provider: "twitch",
          title: vodMeta.title,
          author: vodMeta.author,
          thumbnail: vodMeta.thumbnail,
          duration: vodMeta.duration,
          formats: vodMeta.formats,
          description: vodMeta.description,
        };
      }
    } else {
      const clipMeta = await fetchTwitchClipMetadata(media.slug);
      if (clipMeta) {
        return {
          url: canonicalUrl,
          provider: "twitch",
          title: clipMeta.title,
          author: clipMeta.author,
          thumbnail: clipMeta.thumbnail,
          duration: clipMeta.duration,
          formats: clipMeta.formats,
        };
      }
    }

    // 2. Native IPC backend fallback (Tauri backend or Node dev-backend)
    try {
      const ipcInfo = await safeInvoke<MediaInfo>("resolve_media", {
        url: canonicalUrl,
      });
      if (ipcInfo && ipcInfo.title) {
        return {
          ...ipcInfo,
          provider: "twitch",
        };
      }
    } catch (err) {
      console.warn("[TwitchProvider] Backend resolve_media failed:", err);
    }

    // 3. Deterministic preview fallback
    const fallbackTitle = media.type === "vod" ? `Twitch VOD (${media.id})` : `Twitch Clip (${media.slug})`;
    return {
      url: canonicalUrl,
      provider: "twitch",
      title: fallbackTitle,
      author: "Twitch Streamer",
      formats: [
        { format_id: "best-mp4", ext: "mp4", resolution: "Source / Best MP4" },
        { format_id: "best-mp3", ext: "mp3", resolution: "Audio Only MP3" },
      ],
      description: "Twitch broadcast media",
    };
  }

  async download(request: DownloadRequest): Promise<DownloadResult> {
    const job = await safeInvoke<DownloadJob>("start_download", { request });
    return { job };
  }
}

export default TwitchProvider;
