import React, { useEffect, useState } from "react";
import { FileAudio, FileVideo, Music } from "lucide-react";
import {
  DirectMediaIcon,
  SpotifyIcon,
  TikTokIcon,
  TwitchIcon,
  TwitterXIcon,
  YouTubeIcon,
} from "./BrandIcons";
import {
  getSpotifyFallbackImageUrl,
  normalizeSpotifyImageUrl,
} from "../../providers/spotify/parser";

export interface MediaArtworkProps {
  src?: string | null;
  alt: string;
  provider?: string | null;
  format?: "mp3" | "mp4" | string;
  className?: string;
  iconClassName?: string;
  eager?: boolean;
}

/**
 * Resilient media cover artwork component with:
 * - Referrer-stripped cross-origin image loading (prevents WebView hotlink blocks)
 * - Automatic alternate Spotify CDN failover (spotifycdn.com <-> i.scdn.co)
 * - Smooth skeleton loading state with zero layout shift
 * - Clean provider-branded fallback placeholder when no cover art is available
 */
export const MediaArtwork: React.FC<MediaArtworkProps> = ({
  src,
  alt,
  provider,
  format,
  className = "size-14 rounded-xl",
  iconClassName = "size-6",
  eager = true,
}) => {
  const normalizedPrimary = normalizeSpotifyImageUrl(src);
  const fallbackCandidate = getSpotifyFallbackImageUrl(normalizedPrimary);

  const [activeUrl, setActiveUrl] = useState<string | undefined>(normalizedPrimary);
  const [triedFallback, setTriedFallback] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(!normalizedPrimary);

  useEffect(() => {
    setActiveUrl(normalizedPrimary);
    setTriedFallback(false);
    setLoaded(false);
    setFailed(!normalizedPrimary);
  }, [normalizedPrimary]);

  const handleError = () => {
    if (!triedFallback && fallbackCandidate && fallbackCandidate !== activeUrl) {
      setTriedFallback(true);
      setLoaded(false);
      setActiveUrl(fallbackCandidate);
      return;
    }
    setFailed(true);
  };

  const renderFallbackIcon = () => {
    const lower = (provider || "").toLowerCase();
    if (lower.includes("spotify")) {
      return <SpotifyIcon className={`${iconClassName} text-emerald-400/90`} />;
    }
    if (lower.includes("youtube")) {
      return <YouTubeIcon className={`${iconClassName} text-rose-500/90`} />;
    }
    if (lower.includes("twitch")) {
      return <TwitchIcon className={`${iconClassName} text-purple-400/90`} />;
    }
    if (lower.includes("tiktok")) {
      return <TikTokIcon className={`${iconClassName} text-cyan-400/90`} />;
    }
    if (lower.includes("twitter") || lower === "x") {
      return <TwitterXIcon className={`${iconClassName} text-slate-200/90`} />;
    }
    if (format === "mp3") {
      return <FileAudio className={`${iconClassName} text-sky-400/90`} />;
    }
    if (lower.includes("direct")) {
      return <DirectMediaIcon className={`${iconClassName} text-sky-400/90`} />;
    }
    if (format === "mp4") {
      return <FileVideo className={`${iconClassName} text-slate-400`} />;
    }
    return <Music className={`${iconClassName} text-slate-500`} />;
  };

  return (
    <div
      className={`relative overflow-hidden bg-surface-inset border border-white/[0.08] shrink-0 flex items-center justify-center select-none ${className}`}
    >
      {!failed && activeUrl ? (
        <>
          {!loaded && (
            <div
              aria-hidden="true"
              className="absolute inset-0 bg-surface-elevated animate-pulse"
            />
          )}
          <img
            src={activeUrl}
            alt={alt}
            referrerPolicy="no-referrer"
            loading={eager ? "eager" : "lazy"}
            decoding="async"
            onLoad={() => setLoaded(true)}
            onError={handleError}
            className={`w-full h-full object-cover transition-opacity duration-200 ${
              loaded ? "opacity-100" : "opacity-0"
            }`}
          />
        </>
      ) : (
        <div className="flex items-center justify-center w-full h-full bg-surface-elevated/60">
          {renderFallbackIcon()}
        </div>
      )}
    </div>
  );
};
