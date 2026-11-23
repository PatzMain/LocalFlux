import React, { useEffect, useState } from "react";
import {
  AlertCircle,
  FileAudio,
  FileVideo,
  FolderCheck,
  History,
  RotateCw,
  Trash2,
} from "lucide-react";
import { Badge } from "../../components/ui/Badge";
import { Button } from "../../components/ui/Button";
import { YouTubeIcon, SpotifyIcon, TwitterXIcon, TikTokIcon, TwitchIcon, DirectMediaIcon } from "../../components/ui/BrandIcons";
import { formatDate } from "../../utils/formatters";
import { useDownloadStore } from "../../stores/downloadStore";
import { Pagination, pageSlice } from "../../components/ui/Pagination";

export const HistoryView: React.FC = () => {
  const { history, clearHistory, retryDownload, retryFailed, fetchJobs } = useDownloadStore();
  const [filterType, setFilterType] = useState<"all" | "audio" | "video">("all");
  const [page, setPage] = useState(0);

  useEffect(() => {
    fetchJobs();
  }, [fetchJobs]);

  useEffect(() => {
    setPage(0);
  }, [filterType]);

  const completed = history.filter(
    (j) =>
      j.status === "completed" ||
      j.status === "failed" ||
      j.status === "cancelled"
  );

  const failedCount = completed.filter((j) => j.status === "failed").length;

  const filtered = completed.filter((job) => {
    if (filterType === "audio") return job.requested_format === "mp3";
    if (filterType === "video") return job.requested_format === "mp4";
    return true;
  });

  useEffect(() => {
    const maxPage = Math.max(0, Math.ceil(filtered.length / 20) - 1);
    if (page > maxPage) {
      setPage(maxPage);
    }
  }, [filtered.length, page]);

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
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-1">
        <div className="flex items-center gap-2">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            Download History
          </h2>
          <span className="text-[11px] font-mono text-slate-400 bg-white/[0.06] border border-white/10 px-2 py-0.5 rounded-full tabular-nums">
            {completed.length}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center bg-slate-900/90 border border-white/10 rounded-xl p-1 text-xs">
            <button
              type="button"
              onClick={() => setFilterType("all")}
              className={`px-2.5 py-1 rounded-lg transition-all font-medium ${
                filterType === "all"
                  ? "bg-sky-500/20 text-sky-300 shadow-sm"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              All
            </button>
            <button
              type="button"
              onClick={() => setFilterType("audio")}
              className={`px-2.5 py-1 rounded-lg transition-all font-medium ${
                filterType === "audio"
                  ? "bg-sky-500/20 text-sky-300 shadow-sm"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              Audio
            </button>
            <button
              type="button"
              onClick={() => setFilterType("video")}
              className={`px-2.5 py-1 rounded-lg transition-all font-medium ${
                filterType === "video"
                  ? "bg-sky-500/20 text-sky-300 shadow-sm"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              Video
            </button>
          </div>

          {failedCount > 0 && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => retryFailed()}
              className="text-xs text-sky-400 hover:text-sky-300 border-sky-500/30 gap-1.5 min-h-[36px]"
            >
              <RotateCw className="size-3.5" />
              <span>Retry Failed ({failedCount})</span>
            </Button>
          )}

          {completed.length > 0 && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => clearHistory()}
              className="text-xs text-slate-400 hover:text-rose-300 hover:bg-rose-500/10 gap-1.5 min-h-[36px]"
            >
              <Trash2 className="size-3.5" />
              <span>Clear</span>
            </Button>
          )}
        </div>
      </div>

      <Pagination count={filtered.length} page={page} onChange={setPage} />

      {filtered.length === 0 ? (
        <div className="bg-slate-900/40 border border-white/[0.08] rounded-3xl p-10 flex flex-col items-center justify-center text-center space-y-4 backdrop-blur-xl">
          <div className="size-14 rounded-2xl bg-white/[0.04] border border-white/10 flex items-center justify-center text-slate-500 shadow-inner">
            <History className="size-7 text-slate-400" />
          </div>
          <div className="space-y-1">
            <p className="text-base font-bold text-slate-200">
              {completed.length === 0
                ? "No media history yet"
                : "No matching items"}
            </p>
            <p className="text-xs text-slate-400 max-w-xs leading-relaxed">
              {completed.length === 0
                ? "Files downloaded and converted on this device will be archived here."
                : "Try changing your filter settings to view your library items."}
            </p>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {pageSlice(filtered, page).map((job) => (
            <div
              key={job.id}
              className="bg-slate-900/80 border border-white/10 rounded-3xl p-4 sm:p-5 space-y-3.5 shadow-xl backdrop-blur-xl flex flex-col justify-between"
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
                  variant={
                    job.status === "completed"
                      ? "success"
                      : job.status === "cancelled"
                      ? "warning"
                      : "danger"
                  }
                  className="capitalize shrink-0 text-[10px] font-semibold py-0.5 px-2"
                >
                  {job.status}
                </Badge>
              </div>

              {job.output_path && (
                <div className="flex items-center gap-2 text-[11px] text-slate-300 font-mono bg-slate-950/80 px-3 py-2 rounded-xl border border-white/[0.08] shadow-inner">
                  <FolderCheck className="size-3.5 text-emerald-400 shrink-0" />
                  <span className="truncate">{job.output_path}</span>
                </div>
              )}

              {job.error && (
                <div className="flex items-center gap-2 text-xs text-rose-300 bg-rose-500/10 border border-rose-500/20 p-2.5 rounded-xl">
                  <AlertCircle className="size-4 shrink-0 text-rose-400" />
                  <span className="truncate">{job.error}</span>
                </div>
              )}

              <div className="flex items-center justify-between text-xs text-slate-400 pt-2 border-t border-white/[0.08]">
                <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                  {formatDate(job.created_at)}
                </span>
                <div className="flex items-center gap-2">
                  {(job.status === "failed" || job.status === "cancelled") && (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => retryDownload(job.id)}
                      className="text-sky-400 hover:text-sky-300 border-sky-500/30 gap-1.5 min-h-[34px] px-2.5"
                    >
                      <RotateCw className="size-3 text-sky-400" />
                      <span>Retry</span>
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => clearHistory(job.id)}
                    className="text-slate-400 hover:text-rose-300 hover:bg-rose-500/10 min-h-[34px] px-2.5"
                  >
                    Remove
                  </Button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
