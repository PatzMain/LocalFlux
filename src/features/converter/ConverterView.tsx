import React, { useState, useEffect, useMemo, useRef } from "react";
import {
  AlertCircle,
  Check,
  Clipboard,
  Clock,
  Download,
  FileAudio,
  FileVideo,
  Folder,
  FolderOpen,
  FolderCheck,
  Layers,
  Trash2,
  Loader2,
  Sparkles,
  X,
} from "lucide-react";
import { Button } from "../../components/ui/Button";
import { Badge } from "../../components/ui/Badge";
import { YouTubeIcon, SpotifyIcon, TwitterXIcon, TikTokIcon, TwitchIcon, DirectMediaIcon } from "../../components/ui/BrandIcons";
import { registry } from "../../providers/registry";
import { formatDuration } from "../../utils/formatters";
import { MediaFormatType, MediaInfo, MediaQuality, TrackItem, DownloadRequest } from "../../types";
import { useDownloadStore } from "../../stores/downloadStore";
import { useSettingsStore } from "../../stores/settingsStore";
import { SpotifyTracklist } from "./SpotifyTracklist";
import { extractMediaUrlsFromText, readClipboardText } from "../../utils/clipboard";

export interface ConverterViewProps {
  onDownloadStarted: () => void;
}

export const ConverterView: React.FC<ConverterViewProps> = ({
  onDownloadStarted,
}) => {
  const { startDownload, enqueueBatch } = useDownloadStore();
  const {
    settings,
    displayPath,
    storageStatus,
    storageCheckLoading,
    fetchSettings,
    pickDirectory,
    clearDownloadDirectory,
  } = useSettingsStore();

  const [url, setUrl] = useState("");
  const [batchMode, setBatchMode] = useState(false);
  const [batchText, setBatchText] = useState("");
  const [detectedProvider, setDetectedProvider] = useState<string | null>(null);
  const [resolving, setResolving] = useState(false);
  const [mediaInfo, setMediaInfo] = useState<MediaInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [format, setFormat] = useState<MediaFormatType>("mp4");
  const [quality, setQuality] = useState<MediaQuality>("best");
  const [downloading, setDownloading] = useState(false);
  const [pasting, setPasting] = useState(false);
  const urlInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    fetchSettings();
  }, [fetchSettings]);

  const handleBrowseDir = async () => {
    await pickDirectory();
  };

  // Parse multi-link batch items
  const parsedBatchItems = useMemo(() => {
    if (!batchMode) return [];
    const urls = extractMediaUrlsFromText(batchText);
    return urls.map((u) => {
      const provider = registry.findProviderForUrl(u);
      return { url: u, provider };
    });
  }, [batchMode, batchText]);

  const validBatchItems = useMemo(
    () => parsedBatchItems.filter((item) => item.provider !== null),
    [parsedBatchItems]
  );

  // Auto-detect provider as user types or pastes in single mode
  useEffect(() => {
    if (batchMode) return;
    const trimmed = url.trim();
    if (!trimmed) {
      setDetectedProvider(null);
      setMediaInfo(null);
      setError(null);
      return;
    }

    const multiUrls = extractMediaUrlsFromText(trimmed);
    if (multiUrls.length > 1) {
      setBatchMode(true);
      setBatchText(multiUrls.join("\n"));
      setUrl("");
      setMediaInfo(null);
      setError(null);
      return;
    }

    const provider = registry.findProviderForUrl(trimmed);
    if (provider) {
      setDetectedProvider(provider.name);
      if (provider.id === "spotify") {
        setFormat("mp3");
      }
      setError(null);
    } else {
      setDetectedProvider(null);
      if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) {
        setError("Unsupported media URL or provider");
      }
    }
  }, [url, batchMode]);

  const handleResolve = async (targetUrl?: string | React.MouseEvent) => {
    const resolvedUrl = (typeof targetUrl === "string" ? targetUrl : url).trim();
    if (!resolvedUrl) return;
    setResolving(true);
    setError(null);
    setMediaInfo(null);

    try {
      const provider = registry.findProviderForUrl(resolvedUrl);
      if (!provider) {
        throw new Error("No provider registered for this URL");
      }
      const info = await provider.resolve(resolvedUrl);
      setMediaInfo(info);
    } catch (e: any) {
      console.error(e);
      setError(
        typeof e === "string"
          ? e
          : e?.message || "Failed to resolve media metadata"
      );
    } finally {
      setResolving(false);
    }
  };

  const handleDownload = async () => {
    if (!url.trim() || !detectedProvider) return;
    if (!settings.download_directory) {
      setError("Please select a destination folder first");
      handleBrowseDir();
      return;
    }

    setDownloading(true);
    setError(null);

    try {
      const provider = registry.findProviderForUrl(url.trim());
      if (!provider) {
        throw new Error("No provider available for this URL");
      }

      await startDownload({
        url: url.trim(),
        provider: provider.id,
        title: mediaInfo?.title,
        author: mediaInfo?.author,
        thumbnail: mediaInfo?.thumbnail,
        format: provider.id === "spotify" ? "mp3" : format,
        quality,
        output_dir: settings.download_directory || undefined,
      });

      setUrl("");
      setMediaInfo(null);
      onDownloadStarted();
    } catch (e: any) {
      console.error(e);
      setError(
        typeof e === "string"
          ? e
          : e?.message || "Failed to initiate download"
      );
    } finally {
      setDownloading(false);
    }
  };

  const handleBatchDownload = async () => {
    if (validBatchItems.length === 0) {
      setError("Paste at least one supported media link.");
      return;
    }
    if (!settings.download_directory) {
      setError("Please select a destination folder first");
      handleBrowseDir();
      return;
    }

    setDownloading(true);
    setError(null);

    try {
      const BATCH_RESOLVE_CONCURRENCY = 4;
      const perItemResults: DownloadRequest[][] = new Array(validBatchItems.length);
      let cursor = 0;

      const worker = async () => {
        while (cursor < validBatchItems.length) {
          const idx = cursor++;
          const item = validBatchItems[idx];
          const provider = item.provider!;
          const itemRequests: DownloadRequest[] = [];
          let resolvedTitle: string | undefined;
          let resolvedAuthor: string | undefined;
          let resolvedThumbnail: string | undefined;

          try {
            const info = await provider.resolve(item.url);
            if (info.is_collection && info.tracks && info.tracks.length > 0) {
              for (const tr of info.tracks) {
                itemRequests.push({
                  url: `https://open.spotify.com/track/${tr.id}`,
                  provider: "spotify",
                  title: tr.title,
                  author: tr.artist,
                  album: tr.album,
                  thumbnail: tr.thumbnail || info.thumbnail,
                  format: "mp3",
                  quality,
                  output_dir: settings.download_directory || undefined,
                });
              }
              perItemResults[idx] = itemRequests;
              continue;
            }
            resolvedTitle = info.title;
            resolvedAuthor = info.author;
            resolvedThumbnail = info.thumbnail;
          } catch {
            // Proceed with direct download even if lightweight preview metadata fails
          }

          itemRequests.push({
            url: item.url,
            provider: provider.id,
            title: resolvedTitle,
            author: resolvedAuthor,
            thumbnail: resolvedThumbnail,
            format: provider.id === "spotify" ? "mp3" : format,
            quality,
            output_dir: settings.download_directory || undefined,
          });
          perItemResults[idx] = itemRequests;
        }
      };

      const workerCount = Math.min(BATCH_RESOLVE_CONCURRENCY, validBatchItems.length);
      await Promise.all(Array.from({ length: workerCount }, () => worker()));
      const requests: DownloadRequest[] = perItemResults.flat();

      if (requests.length === 0) {
        throw new Error("No downloadable media items found in batch");
      }

      await enqueueBatch(requests);
      setBatchText("");
      setBatchMode(false);
      onDownloadStarted();
    } catch (e: any) {
      console.error(e);
      setError(
        typeof e === "string"
          ? e
          : e?.message || "Failed to enqueue batch downloads"
      );
    } finally {
      setDownloading(false);
    }
  };

  const handleEnqueueSpotify = async (selectedTracks: TrackItem[]) => {
    if (selectedTracks.length === 0) return;

    if (!settings.download_directory) {
      setError("Please select a destination folder first");
      handleBrowseDir();
      return;
    }

    setDownloading(true);
    setError(null);

    try {
      const requests: DownloadRequest[] = selectedTracks.map((track) => ({
        url: `https://open.spotify.com/track/${track.id}`,
        provider: "spotify",
        title: track.title,
        author: track.artist,
        album: track.album,
        thumbnail: track.thumbnail || mediaInfo?.thumbnail,
        format: "mp3",
        quality,
        output_dir: settings.download_directory || undefined,
      }));

      await enqueueBatch(requests);
      setUrl("");
      setMediaInfo(null);
      onDownloadStarted();
    } catch (e: any) {
      console.error(e);
      setError(
        typeof e === "string"
          ? e
          : e?.message || "Failed to enqueue Spotify tracks"
      );
    } finally {
      setDownloading(false);
    }
  };

  const handleDownloadSingleSpotify = async (track: TrackItem) => {
    if (!settings.download_directory) {
      setError("Please select a destination folder first");
      handleBrowseDir();
      return;
    }

    try {
      await startDownload({
        url: `https://open.spotify.com/track/${track.id}`,
        provider: "spotify",
        title: track.title,
        author: track.artist,
        album: track.album,
        thumbnail: track.thumbnail || mediaInfo?.thumbnail,
        format: "mp3",
        quality,
        output_dir: settings.download_directory || undefined,
      });
      onDownloadStarted();
    } catch (e: any) {
      console.error(e);
      setError(
        typeof e === "string"
          ? e
          : e?.message || "Failed to start track download"
      );
    }
  };

  const handlePaste = async () => {
    setPasting(true);
    setError(null);
    try {
      const pasted = await readClipboardText();
      const extractedUrls = extractMediaUrlsFromText(pasted);
      if (batchMode || extractedUrls.length > 1) {
        setBatchMode(true);
        setBatchText((prev) => {
          const merged = prev.trim() ? `${prev.trim()}\n${extractedUrls.join("\n")}` : extractedUrls.join("\n");
          return merged;
        });
        setMediaInfo(null);
      } else {
        setUrl(pasted);
        setMediaInfo(null);
        const provider = registry.findProviderForUrl(pasted);
        if (provider) {
          handleResolve(pasted);
        }
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to read clipboard");
      urlInput.current?.focus();
    } finally {
      setPasting(false);
    }
  };

  const renderProviderIcon = (provider: string | null) => {
    if (!provider) return <Sparkles className="size-3.5 text-sky-400" />;
    const lower = provider.toLowerCase();
    if (lower.includes("youtube")) return <YouTubeIcon className="size-4 text-red-500 shrink-0" />;
    if (lower.includes("spotify")) return <SpotifyIcon className="size-4 text-emerald-500 shrink-0" />;
    if (lower.includes("twitter") || lower.includes("x")) return <TwitterXIcon className="size-3.5 text-slate-100 shrink-0" />;
    if (lower.includes("tiktok")) return <TikTokIcon className="size-3.5 text-cyan-400 shrink-0" />;
    if (lower.includes("twitch")) return <TwitchIcon className="size-3.5 text-purple-400 shrink-0" />;
    return <DirectMediaIcon className="size-3.5 text-sky-400 shrink-0" />;
  };

  return (
    <div className="space-y-6 pb-28 md:pb-12 pt-2 animate-fadeIn">
      {/* Hero Media URL Input Box */}
      <div className="bg-slate-900/70 border border-white/[0.08] rounded-3xl p-5 md:p-6 shadow-xl backdrop-blur-xl space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label htmlFor="media-url" className="text-xs font-semibold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
            <span>{batchMode ? "Multi-Link Batch Queue" : "Media Source Link"}</span>
          </label>
          <div className="flex items-center gap-2">
            {!batchMode && detectedProvider && (
              <Badge variant="cyan" className="gap-1.5 py-1 px-2.5 shadow-sm">
                {renderProviderIcon(detectedProvider)}
                <span className="font-semibold">{detectedProvider}</span>
              </Badge>
            )}
            <button
              type="button"
              onClick={() => {
                setBatchMode((prev) => !prev);
                setError(null);
              }}
              className={`inline-flex min-h-[34px] items-center gap-1.5 text-[11px] font-semibold px-2.5 py-1 rounded-xl border transition active:scale-95 ${
                batchMode
                  ? "bg-sky-500/20 border-sky-400/50 text-sky-300"
                  : "bg-white/[0.05] border-white/10 text-slate-400 hover:text-slate-200"
              }`}
            >
              <Layers className="size-3.5" />
              <span>{batchMode ? "Single Link" : "Batch Links"}</span>
            </button>
          </div>
        </div>

        {batchMode ? (
          <div className="space-y-4">
            <div className="relative">
              <textarea
                id="media-url"
                rows={4}
                value={batchText}
                onChange={(e) => setBatchText(e.target.value)}
                placeholder={"Paste multiple links (one per line):\nhttps://open.spotify.com/track/...\nhttps://youtu.be/...\nhttps://www.tiktok.com/..."}
                className="w-full bg-slate-950/80 text-slate-100 placeholder-slate-500 text-base sm:text-sm rounded-2xl p-4 border border-white/10 focus:outline-none focus:border-sky-400 focus:ring-2 focus:ring-sky-400/20 shadow-inner transition-all duration-150 font-mono"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs text-slate-400">
                <Badge variant="cyan" className="font-mono text-[11px]">
                  {validBatchItems.length} valid link{validBatchItems.length === 1 ? "" : "s"}
                </Badge>
                {parsedBatchItems.length > validBatchItems.length && (
                  <span className="text-amber-400 text-[11px]">
                    ({parsedBatchItems.length - validBatchItems.length} unsupported skipped)
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handlePaste}
                  disabled={pasting}
                  className="inline-flex min-h-[38px] items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-xl bg-white/[0.08] text-slate-200 hover:text-white hover:bg-white/[0.12] transition border border-white/10"
                >
                  {pasting ? <Loader2 className="size-3.5 animate-spin" /> : <Clipboard className="size-3.5" />}
                  <span>Paste Links</span>
                </button>
                {batchText && (
                  <button
                    type="button"
                    onClick={() => setBatchText("")}
                    className="inline-flex min-h-[38px] items-center gap-1 text-xs font-semibold px-2.5 py-1.5 rounded-xl bg-white/[0.04] text-slate-400 hover:text-white border border-white/10"
                  >
                    <X className="size-3.5" />
                    <span>Clear</span>
                  </button>
                )}
              </div>
            </div>

            {/* Format & Quality for Batch */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setFormat("mp3")}
                  className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl border font-bold text-xs min-h-[42px] transition ${
                    format === "mp3"
                      ? "bg-sky-500/20 border-sky-400 text-sky-300"
                      : "bg-slate-950/60 border-white/[0.08] text-slate-400"
                  }`}
                >
                  <FileAudio className="size-4" />
                  <span>MP3 Audio</span>
                </button>
                <button
                  type="button"
                  onClick={() => setFormat("mp4")}
                  className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl border font-bold text-xs min-h-[42px] transition ${
                    format === "mp4"
                      ? "bg-sky-500/20 border-sky-400 text-sky-300"
                      : "bg-slate-950/60 border-white/[0.08] text-slate-400"
                  }`}
                >
                  <FileVideo className="size-4" />
                  <span>MP4 Video</span>
                </button>
              </div>
              <select
                value={quality}
                onChange={(e) => setQuality(e.target.value as MediaQuality)}
                className="w-full bg-slate-950/80 border border-white/10 rounded-xl px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-sky-400 min-h-[42px]"
              >
                <option value="best">Best Quality (Source / 320kbps)</option>
                <option value="high">High (1080p / 256kbps)</option>
                <option value="medium">Medium (720p / 192kbps)</option>
                <option value="low">Low (480p / 128kbps)</option>
              </select>
            </div>

            <Button
              variant="primary"
              size="lg"
              loading={downloading}
              disabled={validBatchItems.length === 0}
              onClick={handleBatchDownload}
              className="w-full gap-2 text-sm font-bold min-h-[48px]"
            >
              <Download className="size-5" />
              <span>DOWNLOAD ALL ({validBatchItems.length} LINK{validBatchItems.length === 1 ? "" : "S"})</span>
            </Button>
          </div>
        ) : (
          <>
            {/* Single Input Bar with Paste CTA */}
            <div className="relative flex items-center">
              <input
                id="media-url"
                ref={urlInput}
                type="url"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && handleResolve()}
                placeholder="Paste YouTube, Spotify, Twitch, Twitter/X, TikTok, or direct link..."
                className="w-full bg-slate-950/80 text-slate-100 placeholder-slate-500 text-base sm:text-sm rounded-2xl pl-4 pr-24 py-3.5 border border-white/10 focus:outline-none focus:border-sky-400 focus:ring-2 focus:ring-sky-400/20 shadow-inner transition-all duration-150"
              />

              <div className="absolute right-2.5 flex items-center gap-1.5">
                {url ? (
                  <button
                    type="button"
                    onClick={() => {
                      setUrl("");
                      setMediaInfo(null);
                      setError(null);
                    }}
                    className="p-2 text-slate-400 hover:text-white rounded-xl hover:bg-white/[0.06] transition-colors"
                    title="Clear input"
                  >
                    <X className="size-4" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handlePaste}
                    disabled={pasting}
                    className="inline-flex min-h-[40px] items-center gap-1.5 text-xs font-semibold px-3 py-2 rounded-xl bg-white/[0.08] text-slate-200 hover:text-white hover:bg-white/[0.12] transition active:scale-95 border border-white/10 disabled:opacity-50"
                  >
                    {pasting ? <Loader2 className="size-3.5 animate-spin" /> : <Clipboard className="size-3.5" />}
                    <span>{pasting ? "Pasting…" : "Paste"}</span>
                  </button>
                )}
              </div>
            </div>

            {/* Resolve CTA */}
            {url.trim() && !mediaInfo && !resolving && (
              <Button
                variant="secondary"
                size="md"
                onClick={handleResolve}
                className="w-full gap-2 text-xs font-semibold"
              >
                <Sparkles className="size-4 text-sky-400" />
                <span>Resolve Link</span>
              </Button>
            )}

            {/* Resolving Spinner */}
            {resolving && (
              <div className="flex items-center justify-center gap-2.5 py-4 text-slate-400 text-sm">
                <Loader2 className="size-4 animate-spin text-sky-400" />
                <span>Resolving media stream &amp; metadata...</span>
              </div>
            )}
          </>
        )}

        {/* Error Banner */}
        {error && (
          <div role="alert" className="flex items-start gap-2.5 bg-rose-500/10 border border-rose-500/20 rounded-2xl p-4 text-rose-300 text-sm animate-fadeIn">
            <AlertCircle className="size-4 shrink-0 mt-0.5 text-rose-400" />
            <p className="flex-1 leading-snug">{error}</p>
          </div>
        )}
      </div>

      {/* Media Details or Playlist Tracklist */}
      {!batchMode && mediaInfo && (
        mediaInfo.is_collection && mediaInfo.tracks && mediaInfo.tracks.length > 0 ? (
          <SpotifyTracklist
            mediaInfo={mediaInfo}
            onEnqueueSelected={handleEnqueueSpotify}
            onDownloadSingle={handleDownloadSingleSpotify}
            isEnqueuing={downloading}
          />
        ) : (
          <div className="bg-slate-900/70 border border-white/[0.08] rounded-3xl p-5 md:p-6 shadow-xl backdrop-blur-xl space-y-6 animate-fadeIn">
            {/* Media Header Preview */}
            <div className="flex gap-4 items-start">
              {mediaInfo.thumbnail ? (
                <img
                  src={mediaInfo.thumbnail}
                  alt={mediaInfo.title}
                  loading="lazy"
                  decoding="async"
                  className="w-24 h-24 sm:w-28 sm:h-28 rounded-2xl object-cover bg-slate-950 border border-white/10 shrink-0 shadow-md"
                />
              ) : (
                <div className="w-24 h-24 sm:w-28 sm:h-28 rounded-2xl bg-slate-950 border border-white/10 flex items-center justify-center shrink-0 text-slate-600">
                  <FileVideo className="size-10" />
                </div>
              )}

              <div className="flex-1 min-w-0 space-y-1.5">
                <div className="flex items-center gap-2 flex-wrap">
                  {detectedProvider === "Spotify" && (
                    <Badge variant="cyan" className="font-mono text-[10px] tracking-wider uppercase">
                      Spotify Track
                    </Badge>
                  )}
                  {detectedProvider !== "Spotify" && mediaInfo.formats?.find(f => f.ext === "mp4")?.resolution && (
                    <Badge variant="cyan" className="font-mono text-[10px] tracking-wider">
                      {mediaInfo.formats.find(f => f.ext === "mp4")?.resolution}
                    </Badge>
                  )}
                </div>
                <h3 className="font-bold text-slate-100 text-base sm:text-lg line-clamp-2 leading-snug">
                  {mediaInfo.title}
                </h3>
                {mediaInfo.author && (
                  <p className="text-xs text-slate-400 truncate flex items-center gap-1">
                    <span>{mediaInfo.author}</span>
                  </p>
                )}
                {mediaInfo.duration !== undefined && mediaInfo.duration > 0 && (
                  <div className="flex items-center gap-1 text-[11px] font-mono text-slate-500">
                    <Clock className="size-3" />
                    <span>{formatDuration(mediaInfo.duration)}</span>
                  </div>
                )}
              </div>
            </div>

            {/* Format Selector Pills */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Format
                </label>
                {detectedProvider === "Spotify" && (
                  <Badge variant="cyan" className="font-mono text-[10px]">
                    MP3 Audio Only
                  </Badge>
                )}
              </div>

              {detectedProvider === "Spotify" ? (
                <div className="bg-slate-950/60 border border-sky-500/30 rounded-2xl p-3.5 flex items-center gap-3">
                  <FileAudio className="size-5 text-sky-400" />
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-bold text-slate-200">MP3 Audio + Cover Art</p>
                    <p className="text-xs text-slate-400 truncate">Up to 320kbps with UTF-8 ID3v2.3 tags &amp; embedded cover artwork</p>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setFormat("mp3")}
                    className={`flex items-center justify-center gap-2.5 py-3 px-4 rounded-2xl border font-bold text-sm transition-all duration-150 select-none min-h-[44px] active:scale-[0.98] ${
                      format === "mp3"
                        ? "bg-sky-500/20 border-sky-400 text-sky-300 shadow-md shadow-sky-500/10"
                        : "bg-slate-950/60 border-white/[0.08] text-slate-400 hover:text-slate-200 hover:bg-white/[0.03]"
                    }`}
                  >
                    <FileAudio className="size-4" />
                    <span>MP3 Audio</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setFormat("mp4")}
                    className={`flex items-center justify-center gap-2.5 py-3 px-4 rounded-2xl border font-bold text-sm transition-all duration-150 select-none min-h-[44px] active:scale-[0.98] ${
                      format === "mp4"
                        ? "bg-sky-500/20 border-sky-400 text-sky-300 shadow-md shadow-sky-500/10"
                        : "bg-slate-950/60 border-white/[0.08] text-slate-400 hover:text-slate-200 hover:bg-white/[0.03]"
                    }`}
                  >
                    <FileVideo className="size-4" />
                    <span>MP4 Video</span>
                  </button>
                </div>
              )}
            </div>

            {/* Quality Selector */}
            <div className="space-y-2">
              <label className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Conversion Quality
              </label>
              <div className="relative">
                <select
                  value={quality}
                  onChange={(e) => setQuality(e.target.value as MediaQuality)}
                  className="w-full bg-slate-950/80 border border-white/10 rounded-2xl px-4 py-3 text-base sm:text-sm text-slate-200 focus:outline-none focus:border-sky-400 focus:ring-2 focus:ring-sky-400/20 shadow-inner min-h-[44px] cursor-pointer"
                >
                  {format === "mp4" && detectedProvider !== "Spotify" ? (
                    <>
                      <option value="best">Best (Original Native Resolution / Source Quality)</option>
                      <option value="high">High (Up to 1080p / High Bitrate)</option>
                      <option value="medium">Medium (Up to 720p / Balanced)</option>
                      <option value="low">Low (Up to 480p / Compact)</option>
                    </>
                  ) : (
                    <>
                      <option value="best">Best (Highest Quality / 320kbps Audio)</option>
                      <option value="high">High (256kbps Audio)</option>
                      <option value="medium">Medium (192kbps Audio)</option>
                      <option value="low">Low (128kbps Audio)</option>
                    </>
                  )}
                </select>
              </div>
            </div>

            {/* Storage Destination Card */}
            <div className="space-y-2 pt-2 border-t border-white/[0.08]">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                  <Folder className="size-3.5 text-sky-400" />
                  <span>Destination Folder</span>
                </label>
                <div className="flex items-center gap-1.5 font-sans">
                  {storageCheckLoading ? (
                    <span className="inline-flex items-center gap-1 text-[11px] text-amber-400 bg-amber-500/10 border border-amber-500/20 px-2 py-0.5 rounded-full">
                      <Loader2 className="size-3 animate-spin" />
                      <span>Verifying</span>
                    </span>
                  ) : settings.download_directory && storageStatus?.writable ? (
                    <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 px-2 py-0.5 rounded-full">
                      <Check className="size-3" />
                      <span>Connected</span>
                    </span>
                  ) : settings.download_directory && storageStatus && !storageStatus.writable ? (
                    <span className="inline-flex items-center gap-1 text-[11px] font-medium text-rose-400 bg-rose-500/10 border border-rose-500/20 px-2 py-0.5 rounded-full">
                      <AlertCircle className="size-3" />
                      <span>Permission Needed</span>
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-400 bg-white/[0.04] border border-white/10 px-2 py-0.5 rounded-full">
                      <span>Not Selected</span>
                    </span>
                  )}
                </div>
              </div>

              <div className="p-3 rounded-2xl bg-slate-950/80 border border-white/[0.08] space-y-2.5">
                <div className="flex items-center gap-2.5">
                  <div
                    className={`w-8 h-8 rounded-xl border flex items-center justify-center shrink-0 transition-colors ${
                      Boolean(settings.download_directory)
                        ? "bg-emerald-500/15 border-emerald-500/30 text-emerald-400"
                        : "bg-white/[0.04] border-white/10 text-slate-500"
                    }`}
                  >
                    {Boolean(settings.download_directory) ? (
                      <FolderCheck className="size-4" />
                    ) : (
                      <FolderOpen className="size-4" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <span
                      className="font-mono text-xs text-slate-200 block truncate"
                      title={settings.download_directory || "No folder selected"}
                    >
                      {displayPath || "No folder selected"}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  {Boolean(settings.download_directory) ? (
                    <>
                      <button
                        type="button"
                        onClick={handleBrowseDir}
                        className="flex-1 flex items-center justify-center gap-1.5 px-3 py-2 bg-white/[0.04] hover:bg-white/[0.08] border border-white/10 text-slate-200 rounded-xl font-semibold text-xs transition min-h-[40px] active:scale-[0.98]"
                      >
                        <FolderOpen className="size-3.5 text-sky-400" />
                        <span>Change Folder</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => clearDownloadDirectory()}
                        aria-label="Clear Destination Folder"
                        className="flex items-center justify-center gap-1.5 px-3 py-2 bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 border border-rose-500/25 rounded-xl font-semibold text-xs transition min-h-[40px] active:scale-[0.98]"
                        title="Clear Destination Folder"
                      >
                        <Trash2 className="size-3.5 text-rose-400" />
                        <span>Clear</span>
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={handleBrowseDir}
                      className="w-full flex items-center justify-center gap-1.5 px-3 py-2.5 text-white bg-sky-600 hover:bg-sky-500 border border-sky-400/30 rounded-xl font-semibold text-xs transition min-h-[42px] shadow-sm active:scale-[0.98]"
                    >
                      <FolderOpen className="size-4" />
                      <span>Select Folder</span>
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Primary Download Action Button */}
            <Button
              variant="primary"
              size="lg"
              loading={downloading}
              onClick={handleDownload}
              className="w-full gap-2.5 text-sm font-bold tracking-wide shadow-sky-500/25 min-h-[48px]"
            >
              <Download className="size-5" />
              <span>START CONVERSION &amp; DOWNLOAD</span>
            </Button>
          </div>
        )
      )}
    </div>
  );
};
