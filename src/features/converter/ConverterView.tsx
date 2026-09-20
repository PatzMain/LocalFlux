import React, { useState, useEffect } from "react";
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
  Info,
  Loader2,
  Sparkles,
  X,
} from "lucide-react";
import { Button } from "../../components/ui/Button";
import { Badge } from "../../components/ui/Badge";
import { YouTubeIcon, SpotifyIcon, DirectMediaIcon } from "../../components/ui/BrandIcons";
import { registry } from "../../providers/registry";
import { formatDuration } from "../../utils/formatters";
import { MediaFormatType, MediaInfo, MediaQuality } from "../../types";
import { useDownloadStore } from "../../stores/downloadStore";
import { useSettingsStore, formatStoragePathForDisplay } from "../../stores/settingsStore";

export interface ConverterViewProps {
  onDownloadStarted: () => void;
}

export const ConverterView: React.FC<ConverterViewProps> = ({
  onDownloadStarted,
}) => {
  const { startDownload } = useDownloadStore();
  const { settings, presets, fetchSettings, fetchPresets, pickDirectory } =
    useSettingsStore();

  const [url, setUrl] = useState("");
  const [detectedProvider, setDetectedProvider] = useState<string | null>(null);
  const [resolving, setResolving] = useState(false);
  const [mediaInfo, setMediaInfo] = useState<MediaInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [format, setFormat] = useState<MediaFormatType>("mp4");
  const [quality, setQuality] = useState<MediaQuality>("best");
  const [selectedDir, setSelectedDir] = useState<string>("");
  const [downloading, setDownloading] = useState(false);

  useEffect(() => {
    fetchSettings();
    fetchPresets();
  }, [fetchSettings, fetchPresets]);

  useEffect(() => {
    if (!selectedDir && settings.download_directory) {
      setSelectedDir(settings.download_directory);
    }
  }, [settings.download_directory, selectedDir]);

  const handleBrowseDir = async () => {
    const picked = await pickDirectory();
    if (picked) {
      setSelectedDir(picked);
    }
  };

  // Auto-detect provider as user types or pastes
  useEffect(() => {
    const trimmed = url.trim();
    if (!trimmed) {
      setDetectedProvider(null);
      setMediaInfo(null);
      setError(null);
      return;
    }

    const provider = registry.findProviderForUrl(trimmed);
    if (provider) {
      setDetectedProvider(provider.name);
      setError(null);
    } else {
      setDetectedProvider(null);
      if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) {
        setError("Unsupported media URL or provider");
      }
    }
  }, [url]);

  const handleResolve = async () => {
    if (!url.trim()) return;
    setResolving(true);
    setError(null);
    setMediaInfo(null);

    try {
      const provider = registry.findProviderForUrl(url.trim());
      if (!provider) {
        throw new Error("No provider registered for this URL");
      }
      const info = await provider.resolve(url.trim());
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
    setDownloading(true);
    setError(null);

    try {
      const provider = registry.findProviderForUrl(url.trim());
      if (!provider) {
        throw new Error("No provider available for this URL");
      }
      if (provider.id === "spotify") {
        throw new Error("Spotify catalog audio is DRM-protected and cannot be downloaded.");
      }

      await startDownload({
        url: url.trim(),
        provider: provider.id,
        title: mediaInfo?.title,
        author: mediaInfo?.author,
        thumbnail: mediaInfo?.thumbnail,
        format,
        quality,
        output_dir: selectedDir || settings.download_directory || undefined,
      });

      // Clear input and transition to queue view
      setUrl("");
      setMediaInfo(null);
      onDownloadStarted();
    } catch (e: any) {
      console.error(e);
      setError(
        typeof e === "string"
          ? e
          : e?.message || "Failed to start media download"
      );
    } finally {
      setDownloading(false);
    }
  };

  const handlePaste = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text) {
        setUrl(text.trim());
      }
    } catch (e) {
      console.warn("Clipboard access denied:", e);
    }
  };

  const renderProviderIcon = (provider: string | null) => {
    if (!provider) return <Sparkles className="size-3.5 text-sky-400" />;
    const lower = provider.toLowerCase();
    if (lower.includes("youtube")) return <YouTubeIcon className="size-4 text-red-500 shrink-0" />;
    if (lower.includes("spotify")) return <SpotifyIcon className="size-4 text-emerald-500 shrink-0" />;
    return <DirectMediaIcon className="size-3.5 text-sky-400 shrink-0" />;
  };

  return (
    <div className="space-y-6 pb-28 md:pb-12 pt-2 animate-fadeIn">
      {/* Hero Media URL Input Box */}
      <div className="bg-slate-900/70 border border-white/[0.08] rounded-3xl p-5 md:p-6 shadow-xl backdrop-blur-xl space-y-4">
        <div className="flex items-center justify-between gap-2">
          <label className="text-xs font-semibold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
            <span>Media Source Link</span>
          </label>
          {detectedProvider && (
            <Badge variant="cyan" className="gap-1.5 py-1 px-2.5 shadow-sm">
              {renderProviderIcon(detectedProvider)}
              <span className="font-semibold">{detectedProvider}</span>
            </Badge>
          )}
        </div>

        <div className="relative flex items-center">
          <input
            type="url"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && handleResolve()}
            placeholder="Paste YouTube, audio, or video link..."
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
                className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-2 rounded-xl bg-white/[0.08] text-slate-200 hover:text-white hover:bg-white/[0.12] transition active:scale-95 border border-white/10"
              >
                <Clipboard className="size-3.5" />
                <span>Paste</span>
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
            className="w-full text-xs font-semibold"
          >
            Fetch Media Info
          </Button>
        )}
      </div>

      {/* Resolving Skeleton */}
      {resolving && (
        <div className="bg-slate-900/60 border border-white/[0.08] rounded-3xl p-6 flex flex-col items-center justify-center space-y-3 backdrop-blur-xl animate-pulse">
          <Loader2 className="size-8 text-sky-400 animate-spin" />
          <p className="text-xs text-slate-300 font-medium">
            Extracting on-device media metadata...
          </p>
        </div>
      )}

      {/* Error Banner */}
      {error && (
        <div className="bg-rose-500/10 border border-rose-500/25 rounded-2xl p-4 flex items-start gap-3 text-rose-300 text-xs shadow-sm backdrop-blur-md">
          <AlertCircle className="size-5 text-rose-400 shrink-0 mt-0.5" />
          <div className="space-y-0.5 min-w-0">
            <p className="font-semibold text-rose-200">Unable to Process</p>
            <p className="text-rose-200/80 leading-relaxed break-words">{error}</p>
          </div>
        </div>
      )}

      {/* Spotify Compliance Banner */}
      {detectedProvider === "Spotify" && (
        <div className="bg-emerald-500/10 border border-emerald-500/20 rounded-2xl p-4 space-y-2 backdrop-blur-md">
          <div className="flex items-center gap-2 text-emerald-400 font-semibold text-xs">
            <Info className="size-4" />
            <span>Spotify Legal Compliance Notice</span>
          </div>
          <p className="text-xs text-emerald-200/80 leading-relaxed">
            LocalFlux strictly enforces legal media compliance. Spotify catalog
            audio is DRM-protected and cannot be ripped. You can convert YouTube
            or direct media streams.
          </p>
        </div>
      )}

      {/* Media Preview Card */}
      {mediaInfo && (
        <div className="bg-slate-900/80 border border-white/10 rounded-3xl p-4 sm:p-5 space-y-4 shadow-xl backdrop-blur-xl">
          <div className="flex flex-col sm:flex-row gap-4">
            {mediaInfo.thumbnail ? (
              <div className="relative w-full sm:w-36 aspect-video sm:aspect-auto sm:h-24 rounded-2xl overflow-hidden border border-white/10 shrink-0 bg-slate-950">
                <img
                  src={mediaInfo.thumbnail}
                  alt={mediaInfo.title}
                  className="w-full h-full object-cover"
                />
                {mediaInfo.duration !== undefined && (
                  <span className="absolute bottom-1.5 right-1.5 bg-slate-950/80 text-white text-[10px] font-mono font-medium px-1.5 py-0.5 rounded-md backdrop-blur-sm border border-white/10 tabular-nums">
                    {formatDuration(mediaInfo.duration)}
                  </span>
                )}
              </div>
            ) : (
              <div className="w-full sm:w-36 h-24 rounded-2xl bg-slate-950 flex items-center justify-center shrink-0 text-slate-500 border border-white/10">
                <FileVideo className="size-8 text-slate-600" />
              </div>
            )}
            <div className="flex-1 min-w-0 space-y-1.5">
              <h3 className="text-sm font-bold text-white line-clamp-2 leading-snug">
                {mediaInfo.title}
              </h3>
              {mediaInfo.author && (
                <p className="text-xs text-sky-300/90 font-medium truncate">
                  {mediaInfo.author}
                </p>
              )}
              <div className="flex items-center gap-2 text-xs text-slate-400 pt-1">
                <Badge variant="cyan" className="gap-1 capitalize py-0.5">
                  {renderProviderIcon(mediaInfo.provider)}
                  <span>{mediaInfo.provider}</span>
                </Badge>
                {mediaInfo.duration !== undefined && (
                  <span className="hidden sm:flex items-center gap-1 text-[11px] text-slate-400 font-mono tabular-nums">
                    <Clock className="size-3" />
                    {formatDuration(mediaInfo.duration)}
                  </span>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Format & Conversion Configuration Panel */}
      {(mediaInfo || (detectedProvider && detectedProvider !== "Spotify")) && (
        <div className="bg-slate-900/70 border border-white/[0.08] rounded-3xl p-5 md:p-6 space-y-5 shadow-xl backdrop-blur-xl">
          {/* Format Selector: Audio vs Video */}
          <div className="space-y-2">
            <label className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Select Target Format
            </label>
            <div className="grid grid-cols-2 gap-2.5">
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
                <option value="best">Best (Highest Available Resolution / 320kbps)</option>
                <option value="high">High (1080p FHD / 256kbps)</option>
                <option value="medium">Medium (720p HD / 192kbps)</option>
                <option value="low">Low (480p SD / 128kbps)</option>
              </select>
            </div>
          </div>

          {/* Storage Directory Selector */}
          <div className="space-y-2.5 pt-2 border-t border-white/[0.08]">
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                <Folder className="size-3.5 text-sky-400" />
                <span>Destination Folder</span>
              </label>
              <button
                type="button"
                onClick={handleBrowseDir}
                className="text-xs font-medium text-sky-400 hover:text-sky-300 flex items-center gap-1 py-1 px-2 rounded-lg hover:bg-white/[0.05] transition min-h-[36px]"
              >
                <FolderOpen className="size-3.5" />
                <span>Browse...</span>
              </button>
            </div>

            {/* Storage Presets */}
            <div className="grid grid-cols-3 gap-2">
              {presets.map((preset) => {
                const isSelected =
                  (selectedDir || settings.download_directory) === preset.path;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => setSelectedDir(preset.path)}
                    className={`text-xs py-2 px-2 rounded-xl border text-center transition-all duration-150 flex items-center justify-center gap-1 font-medium select-none min-h-[40px] active:scale-95 ${
                      isSelected
                        ? "bg-sky-500/20 border-sky-400 text-sky-300 shadow-sm"
                        : "bg-slate-950/60 border-white/[0.08] text-slate-400 hover:text-slate-200"
                    }`}
                  >
                    {isSelected && <Check className="size-3 text-sky-400 shrink-0" />}
                    <span className="truncate">{preset.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Current Active Path Pill */}
            <div
              className="bg-slate-950/90 border border-white/[0.08] rounded-xl px-3.5 py-2.5 text-xs font-mono text-slate-300 truncate shadow-inner flex items-center gap-2"
              title={selectedDir || settings.download_directory || "Default Storage"}
            >
              <Folder className="size-3.5 text-slate-500 shrink-0" />
              <span className="truncate">
                {formatStoragePathForDisplay(selectedDir || settings.download_directory)}
              </span>
            </div>
          </div>

          {/* Primary Download Action Button */}
          <Button
            variant="primary"
            size="lg"
            disabled={detectedProvider === "Spotify"}
            loading={downloading}
            onClick={handleDownload}
            className="w-full gap-2.5 text-sm font-bold tracking-wide shadow-sky-500/25 min-h-[48px]"
          >
            <Download className="size-5" />
            <span>START CONVERSION &amp; DOWNLOAD</span>
          </Button>
        </div>
      )}
    </div>
  );
};
