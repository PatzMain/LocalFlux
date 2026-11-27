import React from "react";
import {
  Sparkles,
  Download,
  CheckCircle2,
  AlertTriangle,
  ArrowRight,
  ShieldAlert,
  Loader2,
  XCircle,
  X,
} from "lucide-react";
import { useUpdateStore } from "./useUpdateStore";
import { formatBytes } from "../../utils/formatters";
import { CURRENT_APP_VERSION } from "./updateService";
import { Button } from "../../components/ui/Button";
import { Badge } from "../../components/ui/Badge";
import { ProgressBar } from "../../components/ui/ProgressBar";

export const UpdateDialog: React.FC = () => {
  const {
    isDialogOpen,
    updateInfo,
    isDownloading,
    downloadProgress,
    downloadedBytes,
    totalBytes,
    downloadedFilePath,
    isInstalling,
    error,
    canInstall,
    startDownload,
    cancelDownload,
    install,
    snooze,
    closeDialog,
    requestInstallPermission,
  } = useUpdateStore();

  if (!isDialogOpen || !updateInfo) {
    return null;
  }

  const isReady = Boolean(downloadedFilePath) && !isDownloading;
  const isError = Boolean(error);

  const formattedDate = updateInfo.publishedAt
    ? new Date(updateInfo.publishedAt).toLocaleDateString(undefined, {
        year: "numeric",
        month: "short",
        day: "numeric",
      })
    : "";

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="update-dialog-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-fadeIn"
    >
      <div className="relative w-full max-w-md bg-surface border border-white/12 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[88vh]">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 p-4 border-b border-white/[0.08]">
          <div className="flex items-center gap-3 min-w-0">
            <div className="size-10 rounded-xl bg-sky-500/12 border border-sky-400/25 flex items-center justify-center text-sky-400 shrink-0">
              <Sparkles className="size-5" />
            </div>
            <div className="min-w-0">
              <h2
                id="update-dialog-title"
                className="text-sm font-bold text-white truncate"
              >
                {isDownloading
                  ? "Downloading Update..."
                  : isReady
                  ? "Ready to Install"
                  : isInstalling
                  ? "Installing Update..."
                  : isError
                  ? "Update Problem"
                  : "Update Available"}
              </h2>
              <div className="flex items-center gap-1.5 mt-0.5 font-mono text-xs tabular-nums">
                <span className="text-slate-400">v{CURRENT_APP_VERSION}</span>
                <ArrowRight className="size-3 text-slate-500" />
                <span className="text-sky-400 font-semibold">
                  v{updateInfo.version}
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <Badge variant="success" className="text-[10px] uppercase tracking-wider">
              Latest
            </Badge>
            <button
              type="button"
              onClick={isDownloading ? cancelDownload : closeDialog}
              disabled={isInstalling}
              className="size-9 flex items-center justify-center rounded-xl text-slate-400 hover:text-white hover:bg-white/[0.06] transition disabled:opacity-40"
              aria-label="Close"
            >
              <X className="size-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-4 space-y-4 overflow-y-auto flex-1 text-slate-200">
          <div className="flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-surface-inset border border-white/[0.06] text-xs">
            <span className="text-slate-400">Package</span>
            <span className="text-slate-200 font-mono tabular-nums">
              {formattedDate ? `${formattedDate} · ` : ""}
              {formatBytes(updateInfo.assetSize)}
            </span>
          </div>

          {isDownloading ? (
            <div className="space-y-2.5 py-1">
              <div className="flex items-center justify-between text-xs text-slate-400">
                <span>Downloading APK package...</span>
                <span className="font-mono text-sky-400 font-bold tabular-nums">
                  {downloadProgress}%
                </span>
              </div>

              <ProgressBar progress={Math.max(3, downloadProgress)} />

              <div className="flex justify-between text-[11px] text-slate-500 font-mono tabular-nums">
                <span>{formatBytes(downloadedBytes)}</span>
                <span>{formatBytes(totalBytes || updateInfo.assetSize)}</span>
              </div>
            </div>
          ) : isReady ? (
            <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-emerald-200 space-y-1.5">
              <div className="flex items-center gap-2 font-semibold text-sm">
                <CheckCircle2 className="size-4 text-emerald-400" />
                <span>Download Complete</span>
              </div>
              <p className="text-xs text-emerald-200/80 leading-relaxed">
                The update package is verified and ready to install.
              </p>
            </div>
          ) : isInstalling ? (
            <div className="p-3.5 rounded-xl bg-sky-500/10 border border-sky-400/25 text-sky-200 space-y-1.5">
              <div className="flex items-center gap-2 font-semibold text-sm">
                <Loader2 className="size-4 text-sky-400 animate-spin" />
                <span>Launching Installer...</span>
              </div>
              <p className="text-xs text-sky-200/80 leading-relaxed">
                Confirm the system prompt to install while keeping your settings.
              </p>
            </div>
          ) : isError ? (
            <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/25 text-rose-200 space-y-2.5">
              <div className="flex items-center gap-2 font-semibold text-sm">
                <AlertTriangle className="size-4 text-rose-400" />
                <span>Update Failed</span>
              </div>
              <p className="text-xs text-rose-300/90 font-mono break-all">
                {error}
              </p>

              {!canInstall && (
                <Button
                  variant="danger"
                  size="sm"
                  onClick={requestInstallPermission}
                  className="w-full"
                >
                  <ShieldAlert className="size-3.5" />
                  <span>Enable Install Unknown Apps</span>
                </Button>
              )}
            </div>
          ) : (
            <div className="space-y-1.5">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 block">
                Release Notes
              </span>
              <div className="max-h-48 overflow-y-auto p-3.5 rounded-xl bg-surface-inset border border-white/[0.06] text-xs text-slate-300 leading-relaxed whitespace-pre-wrap">
                {updateInfo.releaseNotes || "No release notes provided."}
              </div>
            </div>
          )}

          {!canInstall && !isError && (
            <div className="p-3 bg-amber-500/10 border border-amber-500/20 rounded-xl space-y-2.5">
              <div className="flex items-start gap-2">
                <ShieldAlert className="size-4 text-amber-400 shrink-0 mt-0.5" />
                <div className="text-xs text-amber-200">
                  <p className="font-semibold">Install Permission Required</p>
                  <p className="text-[11px] text-amber-200/80 mt-0.5">
                    Allow LocalFlux to install APK updates in Android settings.
                  </p>
                </div>
              </div>
              <Button
                variant="secondary"
                size="sm"
                onClick={requestInstallPermission}
                className="w-full text-amber-200 border-amber-400/30"
              >
                Enable in Settings
              </Button>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="p-4 border-t border-white/[0.08] flex items-center gap-2">
          {isDownloading ? (
            <Button
              variant="secondary"
              size="md"
              onClick={cancelDownload}
              className="w-full"
            >
              <XCircle className="size-4 text-slate-400" />
              <span>Cancel Download</span>
            </Button>
          ) : isReady ? (
            <Button
              variant="primary"
              size="md"
              onClick={install}
              disabled={isInstalling}
              loading={isInstalling}
              className="w-full bg-emerald-500 hover:bg-emerald-400 text-slate-950 border-emerald-300/30"
            >
              {!isInstalling && <CheckCircle2 className="size-4" />}
              <span>
                {isInstalling ? "Launching Installer..." : "Install Update"}
              </span>
            </Button>
          ) : isError ? (
            <>
              <Button
                variant="secondary"
                size="md"
                onClick={closeDialog}
                className="flex-1"
              >
                Close
              </Button>
              <Button
                variant="primary"
                size="md"
                onClick={startDownload}
                className="flex-1"
              >
                <Download className="size-4" />
                <span>Retry</span>
              </Button>
            </>
          ) : (
            <>
              <Button
                variant="secondary"
                size="md"
                onClick={snooze}
                className="flex-1"
              >
                Later (24h)
              </Button>
              <Button
                variant="primary"
                size="md"
                onClick={startDownload}
                className="flex-[1.3]"
              >
                <Download className="size-4" />
                <span>Update Now</span>
              </Button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
