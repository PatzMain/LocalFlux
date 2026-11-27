import React, { useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  Check,
  Copy,
  FolderCheck,
  History,
  RotateCw,
  Search,
  Trash2,
  X,
  Zap,
} from "lucide-react";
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
import { formatDate } from "../../utils/formatters";
import { useDownloadStore } from "../../stores/downloadStore";
import { Pagination, pageSlice } from "../../components/ui/Pagination";

export interface HistoryViewProps {
  onNavigateConverter?: () => void;
}

export const HistoryView: React.FC<HistoryViewProps> = ({
  onNavigateConverter,
}) => {
  const { history, clearHistory, retryDownload, retryFailed, fetchJobs } =
    useDownloadStore();
  const [filterType, setFilterType] = useState<"all" | "audio" | "video">("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [page, setPage] = useState(0);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  useEffect(() => {
    fetchJobs();
  }, [fetchJobs]);

  useEffect(() => {
    setPage(0);
  }, [filterType, searchQuery]);

  const completed = useMemo(
    () =>
      history.filter(
        (j) =>
          j.status === "completed" ||
          j.status === "failed" ||
          j.status === "cancelled"
      ),
    [history]
  );

  const failedCount = useMemo(
    () => completed.filter((j) => j.status === "failed").length,
    [completed]
  );

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return completed.filter((job) => {
      if (filterType === "audio" && job.requested_format !== "mp3") return false;
      if (filterType === "video" && job.requested_format !== "mp4") return false;
      if (q) {
        const hay = `${job.title || ""} ${job.author || ""} ${job.provider || ""}`.toLowerCase();
        return hay.includes(q);
      }
      return true;
    });
  }, [completed, filterType, searchQuery]);

  useEffect(() => {
    const maxPage = Math.max(0, Math.ceil(filtered.length / 20) - 1);
    if (page > maxPage) {
      setPage(maxPage);
    }
  }, [filtered.length, page]);

  const handleCopyPath = async (jobId: string, path: string) => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(path);
        setCopiedId(jobId);
        setTimeout(() => setCopiedId((prev) => (prev === jobId ? null : prev)), 1800);
      }
    } catch {
      // Ignore clipboard write failures on restricted WebViews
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

  return (
    <div className="space-y-5 animate-fadeIn">
      {/* Header & Controls */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <h2 className="text-base font-bold tracking-tight text-white">
            Library History
          </h2>
          <Badge variant="neutral" className="font-mono text-[11px]">
            {completed.length}
          </Badge>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label="Filter media type"
            className="inline-flex items-center bg-surface border border-white/[0.08] rounded-xl p-0.5 text-xs"
          >
            {(["all", "audio", "video"] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setFilterType(tab)}
                className={`px-3 py-1.5 rounded-[10px] transition font-semibold capitalize min-h-[34px] ${
                  filterType === tab
                    ? "bg-surface-elevated text-white shadow-sm"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                {tab}
              </button>
            ))}
          </div>

          {failedCount > 0 && (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => retryFailed()}
              className="text-sky-300 border-sky-400/25"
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
              className="text-slate-400 hover:text-rose-300 hover:bg-rose-500/10"
            >
              <Trash2 className="size-3.5" />
              <span>Clear</span>
            </Button>
          )}
        </div>
      </div>

      {/* Live History Search (shown when history has items) */}
      {completed.length > 3 && (
        <div className="relative">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 size-4 text-slate-500 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search saved songs, artists, or videos..."
            className="w-full bg-surface border border-white/[0.08] rounded-xl pl-10 pr-10 py-2.5 text-base sm:text-sm text-white placeholder-slate-500 focus:outline-none focus:border-sky-400/70 focus:ring-2 focus:ring-sky-400/20 transition min-h-[44px]"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery("")}
              aria-label="Clear search"
              className="absolute right-1.5 top-1/2 -translate-y-1/2 size-9 flex items-center justify-center text-slate-400 hover:text-white rounded-lg"
            >
              <X className="size-4" />
            </button>
          )}
        </div>
      )}

      <Pagination count={filtered.length} page={page} onChange={setPage} />

      {filtered.length === 0 ? (
        <div className="bg-surface border border-white/[0.08] rounded-2xl px-6 py-12 flex flex-col items-center justify-center text-center space-y-4">
          <div className="size-12 rounded-2xl bg-surface-elevated border border-white/[0.08] flex items-center justify-center text-slate-400">
            <History className="size-6" />
          </div>
          <div className="space-y-1 max-w-xs">
            <p className="text-sm font-semibold text-white">
              {completed.length === 0
                ? "No downloads archived yet"
                : "No matching items"}
            </p>
            <p className="text-xs text-slate-400 leading-relaxed">
              {completed.length === 0
                ? "Completed, cancelled, and failed downloads will appear here for quick access."
                : "Try clearing your search query or switching the format filter."}
            </p>
          </div>
          {completed.length === 0 && onNavigateConverter && (
            <Button variant="primary" size="md" onClick={onNavigateConverter}>
              <Zap className="size-4" />
              <span>Start Converting</span>
            </Button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {pageSlice(filtered, page).map((job) => (
            <article
              key={job.id}
              className="bg-surface border border-white/[0.08] hover:border-white/14 transition-colors rounded-2xl p-4 space-y-3 flex flex-col justify-between"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <MediaArtwork
                    src={job.thumbnail}
                    alt={job.title}
                    provider={job.provider}
                    format={job.requested_format}
                    eager={false}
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
                  variant={
                    job.status === "completed"
                      ? "success"
                      : job.status === "cancelled"
                      ? "warning"
                      : "danger"
                  }
                  className="capitalize shrink-0 text-[10px] font-semibold"
                >
                  {job.status}
                </Badge>
              </div>

              {job.output_path && (
                <div className="flex items-center justify-between gap-2 text-[11px] text-slate-300 font-mono bg-surface-inset px-3 py-2 rounded-xl border border-white/[0.06]">
                  <div className="flex items-center gap-2 min-w-0 flex-1">
                    <FolderCheck className="size-3.5 text-emerald-400 shrink-0" />
                    <span className="truncate" title={job.output_path}>
                      {job.output_path}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleCopyPath(job.id, job.output_path!)}
                    aria-label="Copy file path"
                    title="Copy file path"
                    className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/[0.06] transition shrink-0"
                  >
                    {copiedId === job.id ? (
                      <Check className="size-3.5 text-emerald-400" />
                    ) : (
                      <Copy className="size-3.5" />
                    )}
                  </button>
                </div>
              )}

              {job.error && (
                <div className="flex items-center gap-2 text-xs text-rose-300 bg-rose-500/10 border border-rose-500/20 px-3 py-2 rounded-xl">
                  <AlertCircle className="size-4 shrink-0 text-rose-400" />
                  <span className="truncate">{job.error}</span>
                </div>
              )}

              <div className="flex items-center justify-between gap-2 text-xs text-slate-400 pt-2.5 border-t border-white/[0.06]">
                <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                  {formatDate(job.created_at)}
                </span>
                <div className="flex items-center gap-1.5">
                  {(job.status === "failed" || job.status === "cancelled") && (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => retryDownload(job.id)}
                      className="text-sky-300"
                    >
                      <RotateCw className="size-3.5" />
                      <span>Retry</span>
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => clearHistory(job.id)}
                    className="text-slate-400 hover:text-rose-300 hover:bg-rose-500/10"
                  >
                    Remove
                  </Button>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
};
