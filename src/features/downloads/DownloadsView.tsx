import React, { useEffect, useState } from "react";
import {
  AlertCircle,
  ArrowDownToLine,
  Clock,
  Zap,
  XCircle,
} from "lucide-react";
import { ProgressBar } from "../../components/ui/ProgressBar";
import { Badge } from "../../components/ui/Badge";
import { Button } from "../../components/ui/Button";
import { MediaArtwork } from "../../components/ui/MediaArtwork";
import {
  YouTubeIcon,
  SpotifyIcon,
  TwitterXIcon,
  TikTokIcon,
  TwitchIcon,
  DirectMediaIcon,
} from "../../components/ui/BrandIcons";
import { useDownloadStore } from "../../stores/downloadStore";
import { formatBytes } from "../../utils/formatters";
import { Pagination, pageSlice } from "../../components/ui/Pagination";

export interface DownloadsViewProps {
  onNavigateConverter?: () => void;
}

export const DownloadsView: React.FC<DownloadsViewProps> = ({
  onNavigateConverter,
}) => {
  const { activeJobs, cancelDownload, cancelAllDownloads, fetchJobs } =
    useDownloadStore();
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
        return "Waiting in queue...";
      case "resolving":
        return "Resolving stream...";
      case "converting":
        return "Embedding cover art & finalizing...";
      case "downloading":
      default:
        return "Downloading media...";
    }
  };

  const getStatusBadgeVariant = (status: string) => {
    switch (status) {
      case "converting":
        return "warning";
      case "queued":
        return "neutral";
      case "resolving":
        return "cyan";
      default:
        return "primary";
    }
  };

  const renderProviderIcon = (provider?: string) => {
    if (!provider) return <DirectMediaIcon className="size-3 text-sky-400 shrink-0" />;
    const lower = provider.toLowerCase();
    if (lower.includes("youtube")) return <YouTubeIcon className="size-3 text-rose-500 shrink-0" />;
    if (lower.includes("spotify")) return <SpotifyIcon className="size-3 text-emerald-400 shrink-0" />;
    if (lower.includes("twitter") || lower === "x") return <TwitterXIcon className="size-3 text-slate-100 shrink-0" />;
    if (lower.includes("tiktok")) return <TikTokIcon className="size-3 text-cyan-400 shrink-0" />;
    if (lower.includes("twitch")) return <TwitchIcon className="size-3 text-purple-400 shrink-0" />;
    return <DirectMediaIcon className="size-3 text-sky-400 shrink-0" />;
  };

  const inProgressCount = activeJobs.filter((j) => j.status !== "queued").length;
  const queuedCount = activeJobs.length - inProgressCount;

  return (
    <div className="space-y-5 animate-fadeIn">
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2 flex-wrap">
          <h2 className="text-base font-bold tracking-tight text-white">
            Active Queue
          </h2>
          {activeJobs.length > 0 && (
            <Badge variant="primary" className="font-mono text-[11px]">
              {activeJobs.length}
            </Badge>
          )}
          {queuedCount > 0 && (
            <span className="text-xs text-slate-400 tabular-nums">
              {inProgressCount} running · {queuedCount} waiting
            </span>
          )}
        </div>

        {activeJobs.length > 1 && (
          <Button
            variant="danger"
            size="sm"
            onClick={() => cancelAllDownloads()}
          >
            <XCircle className="size-3.5" />
            <span>Cancel All</span>
          </Button>
        )}
      </div>

      <Pagination count={activeJobs.length} page={page} onChange={setPage} />

      {activeJobs.length === 0 ? (
        <div className="bg-surface border border-white/[0.08] rounded-2xl px-6 py-12 flex flex-col items-center justify-center text-center space-y-4">
          <div className="size-12 rounded-2xl bg-surface-elevated border border-white/[0.08] flex items-center justify-center text-slate-400">
            <ArrowDownToLine className="size-6" />
          </div>
          <div className="space-y-1 max-w-xs">
            <p className="text-sm font-semibold text-white">
              No active downloads
            </p>
            <p className="text-xs text-slate-400 leading-relaxed">
              Paste a link in Convert to start downloading video or audio directly on this device.
            </p>
          </div>
          {onNavigateConverter && (
            <Button
              variant="primary"
              size="md"
              onClick={onNavigateConverter}
            >
              <Zap className="size-4" />
              <span>Convert Media</span>
            </Button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {pageSlice(activeJobs, page).map((job) => (
            <article
              key={job.id}
              className="bg-surface border border-white/[0.08] hover:border-white/14 transition-colors rounded-2xl p-4 space-y-3.5 flex flex-col justify-between"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <MediaArtwork
                    src={job.thumbnail}
                    alt={job.title}
                    provider={job.provider}
                    format={job.requested_format}
                    eager={true}
                    className="size-14 rounded-xl"
                    iconClassName="size-6"
                  />
                  <div className="min-w-0 flex-1 space-y-1">
                    <h3
                      className="text-sm font-semibold text-white truncate leading-snug"
                      title={job.title}
                    >
                      {job.title}
                    </h3>
                    <div className="flex items-center gap-1.5 text-xs min-w-0">
                      {job.author && (
                        <span className="text-slate-400 truncate">
                          {job.author}
                        </span>
                      )}
                      <span className="inline-flex items-center gap-1 text-[10px] uppercase font-mono text-slate-300 bg-surface-inset px-1.5 py-0.5 rounded-md border border-white/[0.08] shrink-0">
                        {renderProviderIcon(job.provider)}
                        {job.requested_format}
                      </span>
                    </div>
                  </div>
                </div>

                <Badge
                  variant={getStatusBadgeVariant(job.status)}
                  className="capitalize shrink-0 text-[10px] font-semibold"
                >
                  {job.status}
                </Badge>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="text-slate-400 truncate">
                    {getStatusLabel(job.status)}
                  </span>
                  <span className="text-sky-400 font-mono font-semibold tabular-nums shrink-0">
                    {job.progress.toFixed(1)}%
                  </span>
                </div>
                <ProgressBar
                  progress={job.progress}
                  indeterminate={
                    job.status === "resolving" || job.status === "converting"
                  }
                />
              </div>

              <div className="flex items-center justify-between gap-2 pt-2.5 border-t border-white/[0.06] text-xs">
                <div className="flex items-center gap-2 font-mono text-[11px] text-slate-400 tabular-nums min-w-0 truncate">
                  <span className="inline-flex items-center gap-1 text-slate-300 shrink-0">
                    <Clock className="size-3 text-slate-500" />
                    {job.eta || "--:--"}
                  </span>
                  <span className="text-slate-600">·</span>
                  <span className="text-sky-400 font-semibold truncate">
                    {job.speed || "0 B/s"}
                  </span>
                  {job.total_bytes > 0 && (
                    <>
                      <span className="text-slate-600 hidden sm:inline">·</span>
                      <span className="text-slate-400 hidden sm:inline shrink-0">
                        {formatBytes(job.total_bytes)}
                      </span>
                    </>
                  )}
                </div>

                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => cancelDownload(job.id)}
                  className="text-rose-400 hover:text-rose-300 hover:bg-rose-500/10 shrink-0"
                >
                  <XCircle className="size-3.5" />
                  <span>Cancel</span>
                </Button>
              </div>

              {job.error && (
                <div className="flex items-center gap-2 text-xs text-rose-300 bg-rose-500/10 border border-rose-500/20 px-3 py-2 rounded-xl">
                  <AlertCircle className="size-4 shrink-0 text-rose-400" />
                  <span className="truncate">{job.error}</span>
                </div>
              )}
            </article>
          ))}
        </div>
      )}
    </div>
  );
};
