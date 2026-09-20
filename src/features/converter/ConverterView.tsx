import React, { useState, useEffect } from "react";
import {
  AlertCircle,
  Check,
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
import { registry } from "../../providers/registry";
import { formatDuration } from "../../utils/formatters";
import { MediaFormatType, MediaInfo, MediaQuality } from "../../types";
import { useDownloadStore } from "../../stores/downloadStore";
import { useSettingsStore, formatStoragePathForDisplay } from "../../stores/settingsStore";

interface ConverterViewProps {
  onDownloadStarted: () => void;
}

export const ConverterView: React.FC<ConverterViewProps> = ({
  onDownloadStarted,
}) => {
  const { startDownload } = useDownloadStore();
  const { settings, presets, fetchSettings, fetchPresets, pickDirectory } = useSettingsStore();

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


      // Clear input and switch to queue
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

  return (
    <div className="p-4 max-w-md mx-auto space-y-5 pb-24">
      {/* URL Input Box */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <label className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            Paste Media URL
          </label>
          {detectedProvider && (
            <Badge variant="primary" className="gap-1 animate-fadeIn">
              <Sparkles className="w-3 h-3" />
              Detected: {detectedProvider}
            </Badge>
          )}
        </div>

        <div className="relative">
          <input
            type="text"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && handleResolve()}
            placeholder="https://www.youtube.com/watch?v=..."
            className="w-full bg-slate-900/90 text-white placeholder-slate-500 text-sm rounded-xl pl-3.5 pr-20 py-3.5 border border-slate-800 focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500/50 shadow-inner"
          />

          <div className="absolute right-2 top-2 flex items-center gap-1">
            {url ? (
              <button
                type="button"
                onClick={() => {
                  setUrl("");
                  setMediaInfo(null);
                  setError(null);
                }}
                className="p-1.5 text-slate-400 hover:text-slate-200 rounded-lg"
              >
                <X className="w-4 h-4" />
              </button>
            ) : (
              <button
                type="button"
                onClick={handlePaste}
                className="text-xs font-semibold px-2.5 py-1.5 rounded-lg bg-slate-800 text-slate-300 hover:bg-slate-700 transition"
              >
                Paste
              </button>
            )}
          </div>
        </div>

        {url.trim() && !mediaInfo && !resolving && (
          <Button
            variant="secondary"
            size="sm"
            onClick={handleResolve}
            className="w-full mt-1 border-slate-700/60"
          >
            Fetch Metadata
          </Button>
        )}
      </div>

      {/* Resolving State */}
      {resolving && (
        <div className="bg-slate-900/50 border border-slate-800/80 rounded-2xl p-6 flex flex-col items-center justify-center space-y-3">
          <Loader2 className="w-8 h-8 text-blue-500 animate-spin" />
          <p className="text-xs text-slate-400 font-medium">
            Extracting local media metadata...
          </p>
        </div>
      )}

      {/* Error Message */}
      {error && (
        <div className="bg-rose-950/40 border border-rose-800/50 rounded-xl p-3.5 flex items-start gap-3 text-rose-300 text-xs">
          <AlertCircle className="w-5 h-5 text-rose-400 flex-shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-semibold">Notice</p>
            <p className="text-rose-200/90 leading-relaxed">{error}</p>
          </div>
        </div>
      )}

      {/* Spotify Notice if Spotify is detected */}
      {detectedProvider === "Spotify" && (
        <div className="bg-emerald-950/30 border border-emerald-800/40 rounded-xl p-4 space-y-2">
          <div className="flex items-center gap-2 text-emerald-400 font-semibold text-xs">
            <Info className="w-4 h-4" />
            <span>Spotify Legal Compliance Notice</span>
          </div>
          <p className="text-xs text-emerald-200/80 leading-relaxed">
            LocalFlux strictly enforces legal media compliance. Spotify catalog
            audio is DRM-protected and cannot be downloaded or ripped. You can
            use YouTube or direct media URLs for conversion.
          </p>
        </div>
      )}

      {/* Media Preview Card */}
      {mediaInfo && (
        <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-4 space-y-3.5 shadow-lg">
          <div className="flex gap-3">
            {mediaInfo.thumbnail ? (
              <img
                src={mediaInfo.thumbnail}
                alt={mediaInfo.title}
                className="w-24 h-20 object-cover rounded-xl border border-slate-800 flex-shrink-0 bg-slate-950"
              />
            ) : (
              <div className="w-24 h-20 rounded-xl bg-slate-800 flex items-center justify-center flex-shrink-0 text-slate-500">
                <FileVideo className="w-8 h-8" />
              </div>
            )}
            <div className="flex-1 min-w-0 space-y-1">
              <h3 className="text-sm font-bold text-white line-clamp-2 leading-snug">
                {mediaInfo.title}
              </h3>
              {mediaInfo.author && (
                <p className="text-xs text-blue-300/90 font-medium truncate">
                  {mediaInfo.author}
                </p>
              )}
              <div className="flex items-center gap-2 text-xs text-slate-400">
                <Badge variant="secondary" className="capitalize">
                  {mediaInfo.provider}
                </Badge>
                {mediaInfo.duration !== undefined && (
                  <span className="flex items-center gap-1 text-[11px]">
                    <Clock className="w-3 h-3" />
                    {formatDuration(mediaInfo.duration)}
                  </span>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Format and Quality Selection */}
      {(mediaInfo || (detectedProvider && detectedProvider !== "Spotify")) && (
        <div className="bg-slate-900/60 border border-slate-800/80 rounded-2xl p-4 space-y-4 shadow-md">
          {/* Format Selector */}
          <div className="space-y-2">
            <label className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Format
            </label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setFormat("mp3")}
                className={`flex items-center justify-center gap-2 py-3 px-4 rounded-xl border font-bold text-sm transition-all ${
                  format === "mp3"
                    ? "bg-blue-600/20 border-blue-500 text-blue-300 shadow-sm shadow-blue-500/10"
                    : "bg-slate-950/60 border-slate-800 text-slate-400 hover:text-slate-200"
                }`}
              >
                <FileAudio className="w-4 h-4" />
                MP3 Audio
              </button>

              <button
                type="button"
                onClick={() => setFormat("mp4")}
                className={`flex items-center justify-center gap-2 py-3 px-4 rounded-xl border font-bold text-sm transition-all ${
                  format === "mp4"
                    ? "bg-blue-600/20 border-blue-500 text-blue-300 shadow-sm shadow-blue-500/10"
                    : "bg-slate-950/60 border-slate-800 text-slate-400 hover:text-slate-200"
                }`}
              >
                <FileVideo className="w-4 h-4" />
                MP4 Video
              </button>
            </div>
          </div>

          {/* Quality Selector */}
          <div className="space-y-2">
            <label className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Quality
            </label>
            <select
              value={quality}
              onChange={(e) => setQuality(e.target.value as MediaQuality)}
              className="w-full bg-slate-950/80 border border-slate-800 rounded-xl px-3.5 py-3 text-sm text-slate-200 focus:outline-none focus:border-blue-500"
            >
              <option value="best">Best (Source Max)</option>
              <option value="high">High (1080p / 320kbps)</option>
              <option value="medium">Medium (720p / 192kbps)</option>
              <option value="low">Low (480p / 128kbps)</option>
            </select>
          </div>

          {/* Destination Folder Selector */}
          <div className="space-y-2 pt-1 border-t border-slate-800/60">
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                <Folder className="w-3.5 h-3.5 text-blue-400" />
                Save Location
              </label>
              <button
                type="button"
                onClick={handleBrowseDir}
                className="text-[11px] font-medium text-blue-400 hover:text-blue-300 flex items-center gap-1"
              >
                <FolderOpen className="w-3.5 h-3.5" />
                Browse...
              </button>
            </div>

            {/* Quick Presets */}
            <div className="grid grid-cols-3 gap-1.5">
              {presets.map((preset) => {
                const isSelected =
                  (selectedDir || settings.download_directory) === preset.path;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => setSelectedDir(preset.path)}
                    className={`text-xs py-2 px-1.5 rounded-xl border text-center transition flex items-center justify-center gap-1 font-medium ${
                      isSelected
                        ? "bg-blue-600/20 border-blue-500 text-blue-300 shadow-sm shadow-blue-500/10"
                        : "bg-slate-950/60 border-slate-800 text-slate-400 hover:text-slate-200"
                    }`}
                  >
                    {isSelected && <Check className="w-3 h-3 text-blue-400 flex-shrink-0" />}
                    <span className="truncate">{preset.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Current Path Label */}
            <div
              className="bg-slate-950/80 border border-slate-800/80 rounded-xl px-3 py-2 text-[11px] font-mono text-slate-300 truncate"
              title={selectedDir || settings.download_directory || "Default Downloads"}
            >
              {formatStoragePathForDisplay(selectedDir || settings.download_directory)}
            </div>
          </div>

          {/* Download Button */}
          <Button
            variant="primary"
            size="lg"
            disabled={detectedProvider === "Spotify"}
            loading={downloading}
            onClick={handleDownload}
            className="w-full gap-2 shadow-blue-600/30"
          >
            <Download className="w-5 h-5" />
            DOWNLOAD {format.toUpperCase()}
          </Button>
        </div>
      )}
    </div>
  );
};
