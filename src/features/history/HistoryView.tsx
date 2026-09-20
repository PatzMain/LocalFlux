import React, { useEffect } from "react";
import {
  AlertCircle,
  FileAudio,
  FileVideo,
  History,
  RotateCw,
  Trash2,
} from "lucide-react";
import { Badge } from "../../components/ui/Badge";
import { Button } from "../../components/ui/Button";
import { formatDate } from "../../utils/formatters";
import { useDownloadStore } from "../../stores/downloadStore";

export const HistoryView: React.FC = () => {
  const { history, clearHistory, retryDownload, fetchJobs } = useDownloadStore();

  useEffect(() => {
    fetchJobs();
  }, [fetchJobs]);

  const completed = history.filter(
    (j) => j.status === "completed" || j.status === "failed" || j.status === "cancelled"
  );

  return (
    <div className="p-4 max-w-md mx-auto space-y-4 pb-24">
      <div className="flex items-center justify-between">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
          Download History ({completed.length})
        </h2>
        {completed.length > 0 && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => clearHistory()}
            className="text-xs text-slate-400 hover:text-rose-400 gap-1 h-7"
          >
            <Trash2 className="w-3 h-3" />
            Clear All
          </Button>
        )}
      </div>

      {completed.length === 0 ? (
        <div className="bg-slate-900/40 border border-slate-800/80 rounded-2xl p-10 flex flex-col items-center justify-center text-center space-y-3">
          <div className="w-12 h-12 rounded-full bg-slate-800/80 flex items-center justify-center text-slate-500">
            <History className="w-6 h-6" />
          </div>
          <div>
            <p className="text-sm font-semibold text-slate-300">
              No download history
            </p>
            <p className="text-xs text-slate-500 mt-1">
              Completed and past downloads will appear here
            </p>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          {completed.map((job) => (
            <div
              key={job.id}
              className="bg-slate-900/80 border border-slate-800 rounded-2xl p-4 space-y-2.5 shadow-sm"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  {job.thumbnail ? (
                    <img
                      src={job.thumbnail}
                      alt={job.title}
                      className="w-12 h-12 object-cover rounded-xl border border-slate-800 flex-shrink-0 bg-slate-950"
                    />
                  ) : (
                    <div className="w-12 h-12 rounded-xl bg-slate-800/80 border border-slate-700/50 flex items-center justify-center flex-shrink-0">
                      {job.requested_format === "mp3" ? (
                        <FileAudio className="w-6 h-6 text-blue-400" />
                      ) : (
                        <FileVideo className="w-6 h-6 text-cyan-400" />
                      )}
                    </div>
                  )}
                  <div className="min-w-0 space-y-0.5">
                    <h3 className="text-sm font-bold text-white truncate" title={job.title}>
                      {job.title}
                    </h3>
                    {job.author && (
                      <p className="text-xs text-blue-300/80 font-medium truncate">
                        {job.author}
                      </p>
                    )}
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
                  className="capitalize flex-shrink-0 text-[10px]"
                >
                  {job.status}
                </Badge>
              </div>

              {job.output_path && (
                <p className="text-[11px] text-slate-400 font-mono truncate bg-slate-950/60 p-2 rounded-lg border border-slate-800/60">
                  {job.output_path}
                </p>
              )}

              {job.error && (
                <div className="flex items-center gap-1.5 text-xs text-rose-400 bg-rose-950/30 p-2 rounded-lg">
                  <AlertCircle className="w-3.5 h-3.5 flex-shrink-0" />
                  <span className="truncate">{job.error}</span>
                </div>
              )}

              <div className="flex items-center justify-between text-xs text-slate-500 pt-1">
                <span>{formatDate(job.created_at)}</span>
                <div className="flex items-center gap-3">
                  {(job.status === "failed" || job.status === "cancelled") && (
                    <button
                      onClick={() => retryDownload(job.id)}
                      className="inline-flex items-center gap-1 text-blue-400 hover:text-blue-300 font-medium transition"
                    >
                      <RotateCw className="w-3 h-3" />
                      Retry
                    </button>
                  )}
                  <button
                    onClick={() => clearHistory(job.id)}
                    className="text-slate-500 hover:text-rose-400 transition"
                  >
                    Remove
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

