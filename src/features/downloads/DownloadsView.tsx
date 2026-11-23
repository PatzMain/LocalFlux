import React, { useEffect, useState } from "react";
import {
  AlertCircle,
  ArrowDownToLine,
  Clock,
  FileAudio,
  FileVideo,
  Zap,
  XCircle,
} from "lucide-react";
import { ProgressBar } from "../../components/ui/ProgressBar";
import { Badge } from "../../components/ui/Badge";
import { Button } from "../../components/ui/Button";
import { YouTubeIcon, SpotifyIcon, TwitterXIcon, TikTokIcon, TwitchIcon, DirectMediaIcon } from "../../components/ui/BrandIcons";
import { useDownloadStore } from "../../stores/downloadStore";
import { formatBytes } from "../../utils/formatters";
import { Pagination, pageSlice } from "../../components/ui/Pagination";

export interface DownloadsViewProps {
  onNavigateConverter?: () => void;
}

export const DownloadsView: React.FC<DownloadsViewProps> = ({
  onNavigateConverter,
}) => {
  const { activeJobs, cancelDownload, cancelAllDownloads, fetchJobs } = useDownloadStore();
  const [page, setPage] = useState(0);

  useEffect(() => {
    fetchJobs();
  }, [fetchJobs]);

  useEffect(() => {
    const maxPage = Math.max(0, Math.ceil(activeJobs.length / 20) - 1);
    if (page > maxPage) {
      setPage(maxPage);
    }
  }, [activeJobs.length, page]);

  const getStatusLabel = (status: string) => {
    switch (status) {
      case "queued":
        return "Queued in download pipeline...";
      case "resolving":
        return "Resolving media streams...";
      case "converting":
        return "Embedding artwork & finalizing...";
      case "downloading":
      default:
        return "Downloading payload...";
    }
  };

  const getStatusBadgeVariant = (status: string) => {
    switch (status) {
      case "converting":
        return "warning";
      case "queued":
        return "secondary";
      case "resolving":
        return "cyan";
      default:
        return "primary";
    }
  };

  const renderProviderIcon = (provider?: string) => {
    if (!provider) return <DirectMediaIcon className="size-3 text-sky-400" />;
    const lower = provider.toLowerCase();
    if (lower.includes("youtube")) return <YouTubeIcon className="size-3.5 text-red-500 shrink-0" />;
    if (lower.includes("spotify")) return <SpotifyIcon className="size-3.5 text-emerald-500 shrink-0" />;
    if (lower.includes("twitter") || lower.includes("x")) return <TwitterXIcon className="size-3 text-slate-100 shrink-0" />;
    if (lower.includes("tiktok")) return <TikTokIcon className="size-3.5 text-cyan-400 shrink-0" />;
    if (lower.includes("twitch")) return <TwitchIcon className="size-3.5 text-purple-400 shrink-0" />;
    return <DirectMediaIcon className="size-3 text-sky-400 shrink-0" />;
  };

  return (
    <div className="space-y-6 pb-28 md:pb-12 pt-2 animate-fadeIn">
      <div className="flex flex-wrap items-center justify-between gap-2 px-1">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
          Active Downloads ({activeJobs.length})
        </h2>
        <div className="flex items-center gap-2">
          {activeJobs.length > 0 && (
            <span className="text-[11px] font-mono text-sky-400 bg-sky-500/10 border border-sky-500/20 px-2 py-0.5 rounded-full tabular-nums">
              {activeJobs.length} active
            </span>
          )}
          {activeJobs.length > 1 && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => cancelAllDownloads()}
              className="text-xs text-rose-400 hover:text-rose-300 hover:bg-rose-500/10 min-h-[34px] px-2.5 gap-1"
            >
              <XCircle className="size-3.5" />
              <span>Cancel All</span>
            </Button>
          )}
        </div>
      </div>

      <Pagination count={activeJobs.length} page={page} onChange={setPage} />

      {activeJobs.length === 0 ? (
        <div className="bg-slate-900/40 border border-white/[0.08] rounded-3xl p-10 flex flex-col items-center justify-center text-center space-y-4 backdrop-blur-xl">
          <div className="size-14 rounded-2xl bg-white/[0.04] border border-white/10 flex items-center justify-center text-slate-500 shadow-inner">
            <ArrowDownToLine className="size-7 text-slate-400" />
          </div>
          <div className="space-y-1">
            <p className="text-base font-bold text-slate-200">
              Queue is completely clear
            </p>
            <p className="text-xs text-slate-400 max-w-xs leading-relaxed">
              No active downloads in progress. Paste a media link in the Converter tab to begin.
            </p>
          </div>
          {onNavigateConverter && (
            <Button
              variant="secondary"
              size="sm"
              onClick={onNavigateConverter}
              className="gap-2 mt-2"
            >
              <Zap className="size-3.5 text-sky-400" />
              <span>Go to Converter</span>
            </Button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {pageSlice(activeJobs, page).map((job) => (
            <div
              key={job.id}
              className="bg-slate-900/80 border border-white/10 rounded-3xl p-4 sm:p-5 space-y-4 shadow-xl backdrop-blur-xl relative overflow-hidden flex flex-col justify-between"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  {job.thumbnail ? (
                    <img
                      loading="lazy"
                      decoding="async"
                      src={job.thumbnail}
                      alt={job.title}
                      className="size-14 object-cover rounded-2xl border border-white/10 shrink-0 bg-slate-950"
                      onError={(e) => {
                        (e.currentTarget as HTMLElement).style.display = "none";
                      }}
                    />
                  ) : (
                    <div className="size-14 rounded-2xl bg-slate-950 border border-white/10 flex items-center justify-center shrink-0">
                      {job.requested_format === "mp3" ? (
                        <FileAudio className="size-6 text-sky-400" />
                      ) : (
                        <FileVideo className="size-6 text-blue-400" />
                      )}
                    </div>
                  )}
                  <div className="min-w-0 flex-1 space-y-1">
                    <h3
                      className="text-sm font-bold text-white truncate"
                      title={job.title}
                    >
                      {job.title}
                    </h3>
                    <div className="flex items-center gap-2 text-xs">
                      {job.author && (
                        <span className="text-sky-300/90 font-medium truncate">
                          {job.author}
                        </span>
                      )}
                      <span className="flex items-center gap-1 text-[10px] uppercase font-mono text-slate-400 bg-white/[0.06] px-1.5 py-0.2 rounded border border-white/10 shrink-0">
                        {renderProviderIcon(job.provider)}
                        {job.requested_format}
                      </span>
                    </div>
                  </div>
                </div>

                <Badge
                  variant={getStatusBadgeVariant(job.status)}
                  className="capitalize shrink-0 text-[10px] font-semibold py-0.5 px-2"
                >
                  {job.status}
                </Badge>
              </div>

              <div className="space-y-2">
                <div className="flex justify-between text-xs text-slate-400 font-medium">
                  <span className="truncate pr-2">{getStatusLabel(job.status)}</span>
                  <span className="text-sky-400 font-mono font-bold tabular-nums shrink-0">
                    {job.progress.toFixed(1)}%
                  </span>
                </div>
                <ProgressBar
                  progress={job.progress}
                  indeterminate={job.status === "resolving" || job.status === "converting"}
                />
              </div>

              <div className="flex items-center justify-between pt-2 border-t border-white/[0.08] text-xs text-slate-400">
                <div className="flex items-center gap-2 font-mono text-[11px] tabular-nums min-w-0 truncate">
                  <span className="flex items-center gap-1 text-slate-300">
                    <Clock className="size-3 text-slate-500" />
                    {job.eta ? job.eta : "--:--"}
                  </span>
                  <span className="text-slate-600">•</span>
                  <span className="text-sky-400 font-semibold">{job.speed || "0 B/s"}</span>
                  {job.total_bytes > 0 && (
                    <>
                      <span className="text-slate-600">•</span>
                      <span className="text-slate-300">{formatBytes(job.total_bytes)}</span>
                    </>
                  )}
                </div>

                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => cancelDownload(job.id)}
                  className="text-rose-400 hover:text-rose-300 hover:bg-rose-500/10 min-h-[34px] px-2.5 gap-1 shrink-0"
                >
                  <XCircle className="size-3.5" />
                  <span>Cancel</span>
                </Button>
              </div>

              {job.error && (
                <div className="flex items-center gap-2 text-xs text-rose-300 bg-rose-500/10 border border-rose-500/20 p-2.5 rounded-xl">
                  <AlertCircle className="size-4 shrink-0 text-rose-400" />
                  <span className="truncate">{job.error}</span>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
