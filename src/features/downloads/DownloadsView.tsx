import React, { useEffect } from "react";
import {
  AlertCircle,
  ArrowDownToLine,
  FileAudio,
  FileVideo,
  XCircle,
} from "lucide-react";
import { ProgressBar } from "../../components/ui/ProgressBar";
import { Badge } from "../../components/ui/Badge";
import { Button } from "../../components/ui/Button";
import { useDownloadStore } from "../../stores/downloadStore";

import { formatBytes } from "../../utils/formatters";

export const DownloadsView: React.FC = () => {
  const { activeJobs, cancelDownload, fetchJobs } = useDownloadStore();

  useEffect(() => {
    fetchJobs();
  }, [fetchJobs]);

  const getStatusLabel = (status: string) => {
    switch (status) {
      case "queued":
        return "Queued in download manager...";
      case "resolving":
        return "Resolving media metadata...";
      case "converting":
        return "Merging streams / Converting...";
      case "downloading":
      default:
        return "Downloading...";
    }
  };


  return (
    <div className="p-4 max-w-md mx-auto space-y-4 pb-24">
      <div className="flex items-center justify-between">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
          Active Downloads ({activeJobs.length})
        </h2>
      </div>

      {activeJobs.length === 0 ? (
        <div className="bg-slate-900/40 border border-slate-800/80 rounded-2xl p-10 flex flex-col items-center justify-center text-center space-y-3">
          <div className="w-12 h-12 rounded-full bg-slate-800/80 flex items-center justify-center text-slate-500">
            <ArrowDownToLine className="w-6 h-6" />
          </div>
          <div>
            <p className="text-sm font-semibold text-slate-300">
              No active downloads
            </p>
            <p className="text-xs text-slate-500 mt-1">
              Paste a URL in Converter to start downloading
            </p>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          {activeJobs.map((job) => (
            <div
              key={job.id}
              className="bg-slate-900/80 border border-slate-800 rounded-2xl p-4 space-y-3 shadow-md relative overflow-hidden"
            >
              {/* Header: Thumbnail, Title, Author & Format Badge */}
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
                    job.status === "converting" ? "warning" : "primary"
                  }
                  className="capitalize flex-shrink-0 text-[10px]"
                >
                  {job.status}
                </Badge>
              </div>

              {/* Progress Bar */}
              <div className="space-y-1.5">
                <div className="flex justify-between text-xs text-slate-400 font-medium">
                  <span>{getStatusLabel(job.status)}</span>
                  <span className="text-blue-400 font-bold">
                    {job.progress.toFixed(1)}%
                  </span>
                </div>
                <ProgressBar progress={job.progress} />
              </div>

              {/* Meta: ETA • Speed • Size, Cancel */}
              <div className="flex items-center justify-between pt-1 border-t border-slate-800/60 text-xs text-slate-400">
                <div className="flex items-center gap-1.5 text-[11px]">
                  {job.eta ? <span>ETA {job.eta}</span> : <span>ETA --:--</span>}
                  <span>•</span>
                  <span>{job.speed || "0 B/s"}</span>
                  {job.total_bytes > 0 && (
                    <>
                      <span>•</span>
                      <span>{formatBytes(job.total_bytes)}</span>
                    </>
                  )}
                </div>


                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => cancelDownload(job.id)}
                  className="text-rose-400 hover:text-rose-300 hover:bg-rose-950/40 h-7 px-2.5 gap-1"
                >
                  <XCircle className="w-3.5 h-3.5" />
                  Cancel
                </Button>
              </div>

              {/* Error warning if any */}
              {job.error && (
                <div className="flex items-center gap-1.5 text-xs text-rose-400 bg-rose-950/30 p-2 rounded-lg">
                  <AlertCircle className="w-3.5 h-3.5" />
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
