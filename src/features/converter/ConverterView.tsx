import React, { useState, useEffect, useMemo, useRef } from "react";
import {
  AlertCircle,
  ArrowRight,
  Check,
  Clipboard,
  Clock,
  Download,
  FileAudio,
  FileVideo,
  FolderCheck,
  FolderOpen,
  Layers,
  Link2,
  Loader2,
  RotateCw,
  Trash2,
  X,
} from "lucide-react";
import { Button } from "../../components/ui/Button";
import { Badge } from "../../components/ui/Badge";
import { MediaArtwork } from "../../components/ui/MediaArtwork";
import {
  YouTubeIcon,
  SpotifyIcon,
  TwitterXIcon,
  TikTokIcon,
  TwitchIcon,
  DirectMediaIcon,
} from "../../components/ui/BrandIcons";
import { registry } from "../../providers/registry";
import { formatDuration } from "../../utils/formatters";
import {
  MediaFormatType,
  MediaInfo,
  MediaQuality,
  TrackItem,
  DownloadRequest,
} from "../../types";
import { useDownloadStore } from "../../stores/downloadStore";
import { useSettingsStore } from "../../stores/settingsStore";
import { SpotifyTracklist } from "./SpotifyTracklist";
import {
  extractMediaUrlsFromText,
  readClipboardText,
} from "../../utils/clipboard";

export interface ConverterViewProps {
  onDownloadStarted: () => void;
}

const SUPPORTED_PLATFORMS = [
  { id: "youtube", name: "YouTube", hint: "MP4 · MP3", color: "text-rose-500", Icon: YouTubeIcon },
  { id: "spotify", name: "Spotify", hint: "MP3 · Art", color: "text-emerald-400", Icon: SpotifyIcon },
  { id: "twitch", name: "Twitch", hint: "VOD · Clip", color: "text-purple-400", Icon: TwitchIcon },
  { id: "tiktok", name: "TikTok", hint: "HD · Audio", color: "text-cyan-400", Icon: TikTokIcon },
  { id: "twitter_x", name: "Twitter / X", hint: "MP4 · MP3", color: "text-slate-100", Icon: TwitterXIcon },
  { id: "direct", name: "Direct Link", hint: "Media URL", color: "text-sky-400", Icon: DirectMediaIcon },
] as const;

const VIDEO_QUALITIES: Array<{ value: MediaQuality; label: string; spec: string }> = [
  { value: "best", label: "Best", spec: "Source" },
  { value: "high", label: "High", spec: "1080p" },
  { value: "medium", label: "Medium", spec: "720p" },
  { value: "low", label: "Low", spec: "480p" },
];

const AUDIO_QUALITIES: Array<{ value: MediaQuality; label: string; spec: string }> = [
  { value: "best", label: "Best", spec: "320 kbps" },
  { value: "high", label: "High", spec: "256 kbps" },
  { value: "medium", label: "Medium", spec: "192 kbps" },
  { value: "low", label: "Low", spec: "128 kbps" },
];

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
  const [detectedProviderId, setDetectedProviderId] = useState<string | null>(null);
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

  const batchProviderSummary = useMemo(() => {
    const counts = new Map<string, { name: string; id: string; count: number }>();
    for (const item of validBatchItems) {
      if (!item.provider) continue;
      const existing = counts.get(item.provider.id);
      if (existing) {
        existing.count += 1;
      } else {
        counts.set(item.provider.id, {
          id: item.provider.id,
          name: item.provider.name,
          count: 1,
        });
      }
    }
    return Array.from(counts.values());
  }, [validBatchItems]);

  // Auto-detect provider as user types or pastes in single mode
  useEffect(() => {
    if (batchMode) return;
    const trimmed = url.trim();
    if (!trimmed) {
      setDetectedProvider(null);
      setDetectedProviderId(null);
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
      setDetectedProviderId(provider.id);
      if (provider.id === "spotify") {
        setFormat("mp3");
      }
      setError(null);
    } else {
      setDetectedProvider(null);
      setDetectedProviderId(null);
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
        setBatchText((prev) =>
          prev.trim()
            ? `${prev.trim()}\n${extractedUrls.join("\n")}`
            : extractedUrls.join("\n")
        );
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

  const renderProviderIcon = (provider: string | null, sizeClass = "size-4") => {
    if (!provider) return <Link2 className={`${sizeClass} text-slate-500 shrink-0`} />;
    const lower = provider.toLowerCase();
    if (lower.includes("youtube")) return <YouTubeIcon className={`${sizeClass} text-rose-500 shrink-0`} />;
    if (lower.includes("spotify")) return <SpotifyIcon className={`${sizeClass} text-emerald-400 shrink-0`} />;
    if (lower.includes("twitter") || lower === "x") return <TwitterXIcon className={`${sizeClass} text-slate-100 shrink-0`} />;
    if (lower.includes("tiktok")) return <TikTokIcon className={`${sizeClass} text-cyan-400 shrink-0`} />;
    if (lower.includes("twitch")) return <TwitchIcon className={`${sizeClass} text-purple-400 shrink-0`} />;
    return <DirectMediaIcon className={`${sizeClass} text-sky-400 shrink-0`} />;
  };

  const isSpotify = detectedProviderId === "spotify" || mediaInfo?.provider === "spotify";
  const effectiveFormat: MediaFormatType = isSpotify ? "mp3" : format;
  const qualityOptions = effectiveFormat === "mp4" ? VIDEO_QUALITIES : AUDIO_QUALITIES;
  const hasDir = Boolean(settings.download_directory);
  const dirConnected = hasDir && storageStatus?.writable;
  const dirNeedsPermission = hasDir && storageStatus && !storageStatus.writable;
  const videoResolution = mediaInfo?.formats?.find((f) => f.ext === "mp4")?.resolution;

  return (
    <div className="space-y-5 animate-fadeIn">
      {/* Compact Destination Bar (always visible in both Single & Batch modes) */}
      <div className="bg-surface border border-white/[0.08] rounded-2xl px-3.5 py-2.5 sm:px-4 sm:py-3 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          <div
            className={`size-9 rounded-xl border flex items-center justify-center shrink-0 transition-colors ${
              dirConnected
                ? "bg-emerald-500/12 border-emerald-500/25 text-emerald-400"
                : dirNeedsPermission
                ? "bg-rose-500/12 border-rose-500/25 text-rose-400"
                : "bg-surface-inset border-white/[0.08] text-slate-400"
            }`}
          >
            {hasDir ? <FolderCheck className="size-4" /> : <FolderOpen className="size-4" />}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Save Folder
              </span>
              {storageCheckLoading ? (
                <span className="inline-flex items-center gap-1 text-[10px] font-medium text-amber-300">
                  <Loader2 className="size-2.5 animate-spin" />
                  Verifying
                </span>
              ) : dirConnected ? (
                <span className="inline-flex items-center gap-1 text-[10px] font-medium text-emerald-400">
                  <Check className="size-2.5" />
                  Ready
                </span>
              ) : dirNeedsPermission ? (
                <span className="inline-flex items-center gap-1 text-[10px] font-medium text-rose-400">
                  <AlertCircle className="size-2.5" />
                  Grant Access
                </span>
              ) : null}
            </div>
            <p
              className="font-mono text-xs text-slate-200 truncate"
              title={settings.download_directory || "No folder selected"}
            >
              {displayPath || "No folder selected"}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={handleBrowseDir}
            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold transition active:scale-[0.98] min-h-[40px] ${
              hasDir
                ? "bg-surface-elevated hover:bg-[#1c2433] text-slate-200 border border-white/10"
                : "bg-sky-500 hover:bg-sky-400 text-slate-950"
            }`}
          >
            <FolderOpen className="size-3.5 shrink-0" />
            <span>{hasDir ? "Change" : "Select Folder"}</span>
          </button>
          {hasDir && (
            <button
              type="button"
              onClick={() => clearDownloadDirectory()}
              aria-label="Clear Destination Folder"
              title="Clear Destination Folder"
              className="inline-flex items-center justify-center size-10 rounded-xl bg-white/[0.03] hover:bg-rose-500/15 text-slate-400 hover:text-rose-300 border border-white/[0.08] hover:border-rose-500/25 transition active:scale-[0.97]"
            >
              <Trash2 className="size-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Main Media Link Input Card */}
      <section className="bg-surface border border-white/[0.08] rounded-2xl p-4 sm:p-5 space-y-4">
        {/* Card Header & Mode Switcher */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <label
              htmlFor="media-url"
              className="text-sm font-semibold tracking-tight text-white"
            >
              {batchMode ? "Batch Queue" : "Convert Media"}
            </label>
            {!batchMode && detectedProvider && (
              <Badge variant="cyan" className="gap-1.5 py-0.5 px-2.5 text-[11px]">
                {renderProviderIcon(detectedProvider, "size-3.5")}
                <span>{detectedProvider}</span>
              </Badge>
            )}
          </div>

          {/* Segmented Single / Batch Toggle */}
          <div
            role="group"
            aria-label="Input mode"
            className="inline-flex items-center bg-surface-inset p-0.5 rounded-xl border border-white/[0.08]"
          >
            <button
              type="button"
              onClick={() => {
                setBatchMode(false);
                setError(null);
              }}
              className={`px-3 py-1.5 rounded-[10px] text-xs font-semibold transition min-h-[34px] ${
                !batchMode
                  ? "bg-surface-elevated text-white shadow-sm"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              Single
            </button>
            <button
              type="button"
              onClick={() => {
                setBatchMode(true);
                setError(null);
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[10px] text-xs font-semibold transition min-h-[34px] ${
                batchMode
                  ? "bg-surface-elevated text-white shadow-sm"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              <Layers className="size-3.5" />
              <span>Batch</span>
            </button>
          </div>
        </div>

        {batchMode ? (
          <div className="space-y-4">
            <textarea
              id="media-url"
              rows={4}
              value={batchText}
              onChange={(e) => setBatchText(e.target.value)}
              placeholder={
                "Paste multiple links (one per line):\nhttps://open.spotify.com/track/...\nhttps://youtu.be/...\nhttps://www.tiktok.com/..."
              }
              className="w-full bg-surface-inset text-slate-100 placeholder-slate-500 text-base sm:text-sm rounded-xl p-3.5 border border-white/10 focus:outline-none focus:border-sky-400/80 focus:ring-2 focus:ring-sky-400/20 transition font-mono leading-relaxed resize-y"
            />

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <Badge variant="primary" className="font-mono text-[11px]">
                  {validBatchItems.length} valid{" "}
                  {validBatchItems.length === 1 ? "link" : "links"}
                </Badge>
                {batchProviderSummary.map((p) => (
                  <Badge key={p.id} variant="neutral" className="gap-1 text-[11px]">
                    {renderProviderIcon(p.id, "size-3")}
                    <span className="font-mono">{p.count}</span>
                  </Badge>
                ))}
                {parsedBatchItems.length > validBatchItems.length && (
                  <span className="text-amber-400 text-xs">
                    {parsedBatchItems.length - validBatchItems.length} unsupported skipped
                  </span>
                )}
              </div>

              <div className="flex items-center gap-1.5">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={handlePaste}
                  disabled={pasting}
                  className="min-h-[40px]"
                >
                  {pasting ? (
                    <Loader2 className="size-3.5 animate-spin" />
                  ) : (
                    <Clipboard className="size-3.5 text-sky-400" />
                  )}
                  <span>Paste</span>
                </Button>
                {batchText && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setBatchText("")}
                    className="min-h-[40px]"
                  >
                    <X className="size-3.5" />
                    <span>Clear</span>
                  </Button>
                )}
              </div>
            </div>

            {/* Batch Format & Quality Controls */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <div className="space-y-1.5">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 block">
                  Default Format
                </span>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setFormat("mp3")}
                    className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl border font-semibold text-xs min-h-[44px] transition active:scale-[0.98] ${
                      format === "mp3"
                        ? "bg-sky-500/15 border-sky-400/60 text-sky-300"
                        : "bg-surface-inset border-white/[0.08] text-slate-400 hover:text-slate-200"
                    }`}
                  >
                    <FileAudio className="size-4" />
                    <span>MP3 Audio</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setFormat("mp4")}
                    className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl border font-semibold text-xs min-h-[44px] transition active:scale-[0.98] ${
                      format === "mp4"
                        ? "bg-sky-500/15 border-sky-400/60 text-sky-300"
                        : "bg-surface-inset border-white/[0.08] text-slate-400 hover:text-slate-200"
                    }`}
                  >
                    <FileVideo className="size-4" />
                    <span>MP4 Video</span>
                  </button>
                </div>
              </div>

              <div className="space-y-1.5">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 block">
                  Quality Preset
                </span>
                <div className="grid grid-cols-4 gap-1.5">
                  {(format === "mp4" ? VIDEO_QUALITIES : AUDIO_QUALITIES).map((q) => (
                    <button
                      key={q.value}
                      type="button"
                      onClick={() => setQuality(q.value)}
                      className={`flex flex-col items-center justify-center py-1.5 px-1 rounded-xl border min-h-[44px] transition active:scale-[0.98] ${
                        quality === q.value
                          ? "bg-sky-500/15 border-sky-400/60 text-sky-300"
                          : "bg-surface-inset border-white/[0.08] text-slate-400 hover:text-slate-200"
                      }`}
                    >
                      <span className="text-[11px] font-semibold leading-tight">{q.label}</span>
                      <span className="text-[10px] font-mono opacity-75 tabular-nums">{q.spec}</span>
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <Button
              variant="primary"
              size="lg"
              loading={downloading}
              disabled={validBatchItems.length === 0}
              onClick={handleBatchDownload}
              className="w-full"
            >
              <Download className="size-4" />
              <span>
                Download All ({validBatchItems.length}{" "}
                {validBatchItems.length === 1 ? "Link" : "Links"})
              </span>
            </Button>
          </div>
        ) : (
          <div className="space-y-3">
            {/* Single Link Input Row */}
            <div className="flex flex-col sm:flex-row gap-2.5">
              <div className="relative flex items-center flex-1 min-w-0">
                <div className="absolute left-3.5 flex items-center pointer-events-none">
                  {renderProviderIcon(detectedProviderId || detectedProvider, "size-4")}
                </div>
                <input
                  id="media-url"
                  ref={urlInput}
                  type="url"
                  inputMode="url"
                  autoComplete="off"
                  autoCorrect="off"
                  spellCheck={false}
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && handleResolve()}
                  placeholder="Paste YouTube, Spotify, Twitch, TikTok, or X link..."
                  className="w-full bg-surface-inset text-slate-100 placeholder-slate-500 text-base sm:text-sm rounded-xl pl-10 pr-24 py-3 border border-white/10 focus:outline-none focus:border-sky-400/80 focus:ring-2 focus:ring-sky-400/20 transition min-h-[48px]"
                />

                <div className="absolute right-1.5 flex items-center gap-1">
                  {url ? (
                    <button
                      type="button"
                      onClick={() => {
                        setUrl("");
                        setMediaInfo(null);
                        setError(null);
                        urlInput.current?.focus();
                      }}
                      className="inline-flex items-center justify-center size-10 text-slate-400 hover:text-white rounded-lg hover:bg-white/[0.06] transition"
                      aria-label="Clear input"
                      title="Clear input"
                    >
                      <X className="size-4" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={handlePaste}
                      disabled={pasting}
                      className="inline-flex min-h-[38px] items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-lg bg-surface-elevated text-slate-200 hover:text-white hover:bg-[#1e2738] transition active:scale-95 border border-white/10 disabled:opacity-50"
                    >
                      {pasting ? (
                        <Loader2 className="size-3.5 animate-spin text-sky-400" />
                      ) : (
                        <Clipboard className="size-3.5 text-sky-400" />
                      )}
                      <span>{pasting ? "Pasting" : "Paste"}</span>
                    </button>
                  )}
                </div>
              </div>

              {url.trim() && !resolving && (
                <Button
                  variant={mediaInfo ? "secondary" : "primary"}
                  size="lg"
                  onClick={handleResolve}
                  className="sm:w-auto w-full shrink-0"
                >
                  <span>{mediaInfo ? "Refresh" : "Load Media"}</span>
                  <ArrowRight className="size-4" />
                </Button>
              )}
            </div>

            {/* Idle Supported Platforms Strip (shown cleanly when empty) */}
            {!url.trim() && !resolving && !mediaInfo && (
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 pt-1">
                {SUPPORTED_PLATFORMS.map(({ id, name, hint, color, Icon }) => (
                  <div
                    key={id}
                    className="flex items-center gap-2.5 px-3 py-2.5 rounded-xl bg-surface-inset/70 border border-white/[0.06]"
                  >
                    <Icon className={`size-4 shrink-0 ${color}`} />
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-slate-200 truncate leading-tight">
                        {name}
                      </p>
                      <p className="text-[10px] font-mono text-slate-500 truncate">
                        {hint}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Inline Non-Blocking Error Banner with Retry */}
        {error && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-3 bg-rose-500/10 border border-rose-500/25 rounded-xl px-3.5 py-3 text-rose-200 text-xs sm:text-sm animate-fadeIn"
          >
            <div className="flex items-start gap-2.5 min-w-0 flex-1">
              <AlertCircle className="size-4 shrink-0 mt-0.5 text-rose-400" />
              <p className="leading-snug break-words">{error}</p>
            </div>
            {!batchMode && url.trim() && detectedProvider && !resolving && (
              <Button
                variant="outline"
                size="sm"
                onClick={handleResolve}
                className="border-rose-400/30 text-rose-200 hover:bg-rose-500/15 shrink-0"
              >
                <RotateCw className="size-3.5" />
                <span>Retry</span>
              </Button>
            )}
          </div>
        )}
      </section>

      {/* Structural Loading Skeleton (Zero Layout Shift) */}
      {!batchMode && resolving && (
        <div
          aria-busy="true"
          aria-label="Loading media metadata"
          className="bg-surface border border-white/[0.08] rounded-2xl p-4 sm:p-6 space-y-5 animate-fadeIn"
        >
          <div className="flex items-start gap-4">
            <div className="size-24 sm:size-28 rounded-2xl bg-surface-elevated animate-pulse shrink-0" />
            <div className="flex-1 min-w-0 space-y-2.5 pt-1">
              <div className="h-5 w-24 rounded-full bg-surface-elevated animate-pulse" />
              <div className="h-5 w-3/4 rounded-lg bg-surface-elevated animate-pulse" />
              <div className="h-4 w-1/2 rounded-lg bg-surface-elevated/80 animate-pulse" />
              <div className="h-3.5 w-16 rounded-md bg-surface-elevated/60 animate-pulse" />
            </div>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2">
            <div className="h-12 rounded-xl bg-surface-elevated/70 animate-pulse" />
            <div className="h-12 rounded-xl bg-surface-elevated/70 animate-pulse" />
            <div className="h-12 rounded-xl bg-surface-elevated/70 animate-pulse" />
            <div className="h-12 rounded-xl bg-surface-elevated/70 animate-pulse" />
          </div>
          <div className="h-12 w-full rounded-xl bg-surface-elevated animate-pulse" />
        </div>
      )}

      {/* Resolved Media Card or Spotify Tracklist */}
      {!batchMode &&
        !resolving &&
        mediaInfo &&
        (mediaInfo.is_collection && mediaInfo.tracks && mediaInfo.tracks.length > 0 ? (
          <SpotifyTracklist
            mediaInfo={mediaInfo}
            onEnqueueSelected={handleEnqueueSpotify}
            onDownloadSingle={handleDownloadSingleSpotify}
            isEnqueuing={downloading}
          />
        ) : (
          <section className="bg-surface border border-white/[0.08] rounded-2xl p-4 sm:p-6 animate-fadeIn">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-6 items-start">
              {/* Left Column: Media Cover Artwork & Metadata */}
              <div className="lg:col-span-5 flex flex-row lg:flex-col gap-4 items-start">
                <MediaArtwork
                  src={mediaInfo.thumbnail}
                  alt={mediaInfo.title}
                  provider={mediaInfo.provider || detectedProviderId}
                  format={effectiveFormat}
                  eager={true}
                  className="size-24 sm:size-28 lg:w-full lg:h-auto lg:aspect-square lg:max-w-[260px] rounded-2xl shadow-md"
                  iconClassName="size-10 lg:size-14"
                />

                <div className="flex-1 min-w-0 space-y-2 w-full">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <Badge variant="cyan" className="gap-1.5 text-[10px] uppercase tracking-wider font-mono">
                      {renderProviderIcon(mediaInfo.provider || detectedProvider, "size-3")}
                      <span>{isSpotify ? "Spotify Track" : detectedProvider || mediaInfo.provider}</span>
                    </Badge>
                    {!isSpotify && videoResolution && (
                      <Badge variant="neutral" className="font-mono text-[10px]">
                        {videoResolution}
                      </Badge>
                    )}
                    {mediaInfo.duration !== undefined && mediaInfo.duration > 0 && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-mono text-slate-400 tabular-nums px-1.5">
                        <Clock className="size-3 text-slate-500" />
                        {formatDuration(mediaInfo.duration)}
                      </span>
                    )}
                  </div>

                  <h2 className="text-base sm:text-lg font-bold tracking-tight text-white line-clamp-2 leading-snug">
                    {mediaInfo.title}
                  </h2>

                  {mediaInfo.author && (
                    <p className="text-xs sm:text-sm text-slate-400 truncate">
                      {mediaInfo.author}
                    </p>
                  )}
                </div>
              </div>

              {/* Right Column: Format, Quality & Action */}
              <div className="lg:col-span-7 space-y-5 lg:border-l lg:border-white/[0.08] lg:pl-6">
                {/* Format Selector */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                      Output Format
                    </span>
                    {isSpotify && (
                      <Badge variant="success" className="font-mono text-[10px]">
                        ID3v2.3 + Cover Art
                      </Badge>
                    )}
                  </div>

                  {isSpotify ? (
                    <div className="bg-surface-inset border border-white/[0.08] rounded-xl p-3.5 flex items-center gap-3">
                      <div className="size-10 rounded-xl bg-emerald-500/12 border border-emerald-500/25 flex items-center justify-center shrink-0">
                        <FileAudio className="size-5 text-emerald-400" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-semibold text-white">
                          MP3 Audio with Embedded Artwork
                        </p>
                        <p className="text-xs text-slate-400 truncate">
                          UTF-8 tags &amp; front cover image embedded automatically
                        </p>
                      </div>
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setFormat("mp4")}
                        className={`flex items-center justify-center gap-2 py-3 px-4 rounded-xl border font-semibold text-sm transition min-h-[46px] active:scale-[0.98] ${
                          format === "mp4"
                            ? "bg-sky-500/15 border-sky-400/60 text-sky-300"
                            : "bg-surface-inset border-white/[0.08] text-slate-400 hover:text-slate-200 hover:bg-surface-elevated/60"
                        }`}
                      >
                        <FileVideo className="size-4" />
                        <span>MP4 Video</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setFormat("mp3")}
                        className={`flex items-center justify-center gap-2 py-3 px-4 rounded-xl border font-semibold text-sm transition min-h-[46px] active:scale-[0.98] ${
                          format === "mp3"
                            ? "bg-sky-500/15 border-sky-400/60 text-sky-300"
                            : "bg-surface-inset border-white/[0.08] text-slate-400 hover:text-slate-200 hover:bg-surface-elevated/60"
                        }`}
                      >
                        <FileAudio className="size-4" />
                        <span>MP3 Audio</span>
                      </button>
                    </div>
                  )}
                </div>

                {/* Quality Preset Grid */}
                <div className="space-y-2">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 block">
                    Quality
                  </span>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {qualityOptions.map((option) => {
                      const active = quality === option.value;
                      return (
                        <button
                          key={option.value}
                          type="button"
                          onClick={() => setQuality(option.value)}
                          className={`flex flex-col items-start sm:items-center justify-center px-3 py-2.5 rounded-xl border min-h-[52px] transition active:scale-[0.98] ${
                            active
                              ? "bg-sky-500/15 border-sky-400/60 text-sky-200"
                              : "bg-surface-inset border-white/[0.08] text-slate-300 hover:bg-surface-elevated/60 hover:border-white/15"
                          }`}
                        >
                          <span className="text-xs font-semibold leading-tight">
                            {option.label}
                          </span>
                          <span
                            className={`text-[11px] font-mono tabular-nums mt-0.5 ${
                              active ? "text-sky-300" : "text-slate-500"
                            }`}
                          >
                            {option.spec}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Primary Download CTA */}
                <div className="pt-1">
                  <Button
                    variant="primary"
                    size="lg"
                    loading={downloading}
                    onClick={handleDownload}
                    className="w-full"
                  >
                    <Download className="size-4" />
                    <span>
                      Download {effectiveFormat.toUpperCase()} ·{" "}
                      {qualityOptions.find((q) => q.value === quality)?.spec}
                    </span>
                  </Button>
                </div>
              </div>
            </div>
          </section>
        ))}
    </div>
  );
};
