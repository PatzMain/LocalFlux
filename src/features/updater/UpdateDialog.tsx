import React from 'react';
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
} from 'lucide-react';
import { useUpdateStore } from './useUpdateStore';
import { formatBytes } from '../../utils/formatters';
import { CURRENT_APP_VERSION } from './updateService';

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
        year: 'numeric',
        month: 'short',
        day: 'numeric',
      })
    : '';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm animate-in fade-in duration-200">
      <div role="dialog" aria-modal="true" aria-label="App update" className="relative min-w-0 w-full max-w-md bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[90dvh]">
        {/* Header */}
        <div className="flex flex-wrap shrink-0 gap-2 items-center justify-between p-4 border-b border-slate-800/80 bg-slate-900/50">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-xl bg-blue-500/15 border border-blue-500/30 text-blue-400">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-white">
                {isDownloading
                  ? 'Downloading Update...'
                  : isReady
                  ? 'Ready to Install'
                  : isInstalling
                  ? 'Installing Update...'
                  : isError
                  ? 'Update Problem'
                  : 'Update Available'}
              </h2>
              <div className="flex items-center gap-1.5 mt-0.5">
                <span className="text-xs text-slate-400">v{CURRENT_APP_VERSION}</span>
                <ArrowRight className="w-3.5 h-3.5 text-slate-500" />
                <span className="text-blue-400 font-bold text-xs">v{updateInfo.version}</span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span className="px-2 py-0.5 text-[10px] font-semibold tracking-wide uppercase rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
              Latest
            </span>
            <button
              onClick={isDownloading ? cancelDownload : closeDialog}
              disabled={isInstalling}
              className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800/60 transition-colors disabled:opacity-40"
              aria-label="Close"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Content Body */}
        <div className="p-4 min-h-0 space-y-4 overflow-y-auto flex-1 text-slate-200 break-words">
          {/* Metadata Card */}
          <div className="flex items-center justify-between p-3 rounded-xl bg-slate-950/60 border border-slate-800/80 text-xs">
            <span className="text-slate-400">Release Details</span>
            <span className="text-slate-300 font-medium">
              {formattedDate ? `${formattedDate} · ` : ''}
              {formatBytes(updateInfo.assetSize)}
            </span>
          </div>

          {/* Status Content */}
          {isDownloading ? (
            <div className="space-y-3 py-2">
              <div className="flex items-center justify-between text-xs text-slate-400">
                <span>Downloading update package...</span>
                <span className="font-mono text-slate-200 font-bold">{downloadProgress}%</span>
              </div>

              {/* Progress Track */}
              <div className="w-full h-3 bg-slate-950 rounded-full overflow-hidden p-0.5 border border-slate-800">
                <div
                  className="h-full bg-gradient-to-r from-blue-600 via-indigo-500 to-sky-400 rounded-full transition-all duration-200"
                  style={{ width: `${Math.max(3, downloadProgress)}%` }}
                />
              </div>

              <div className="flex justify-between text-[11px] text-slate-500 font-mono">
                <span>{formatBytes(downloadedBytes)}</span>
                <span>{formatBytes(totalBytes || updateInfo.assetSize)}</span>
              </div>
            </div>
          ) : isReady ? (
            <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-200 space-y-1.5">
              <div className="flex items-center gap-2 font-semibold text-sm">
                <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                <span>Package Download Complete</span>
              </div>
              <p className="text-xs text-emerald-300/80 leading-relaxed">
                The updated APK has been downloaded and verified. Click below to launch the Android Package Installer.
              </p>
            </div>
          ) : isInstalling ? (
            <div className="p-3.5 rounded-xl bg-sky-500/10 border border-sky-500/30 text-sky-200 space-y-1.5">
              <div className="flex items-center gap-2 font-semibold text-sm">
                <Loader2 className="w-4 h-4 text-sky-400 animate-spin" />
                <span>Launching Android Package Installer...</span>
              </div>
              <p className="text-xs text-sky-300/80 leading-relaxed">
                Please confirm the update on the system prompt to preserve your settings and complete installation.
              </p>
            </div>
          ) : isError ? (
            <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-200 space-y-2">
              <div className="flex items-center gap-2 font-semibold text-sm">
                <AlertTriangle className="w-4 h-4 text-rose-400" />
                <span>Update Encountered an Issue</span>
              </div>
              <p className="text-xs text-rose-300/90 font-mono break-all">{error}</p>

              {!canInstall && (
                <button
                  type="button"
                  onClick={requestInstallPermission}
                  className="w-full mt-2 flex items-center justify-center gap-2 py-2 px-3 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 text-xs font-semibold text-rose-200 border border-rose-500/40 transition-colors"
                >
                  <ShieldAlert className="w-3.5 h-3.5" />
                  Enable "Install Unknown Apps" in Settings
                </button>
              )}
            </div>
          ) : (
            /* Release Notes / Changelog */
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-400">What's New in this Version</label>
              <div className="max-h-48 overflow-y-auto p-3 rounded-xl bg-slate-950/80 border border-slate-800 text-xs text-slate-300 leading-relaxed font-sans whitespace-pre-wrap">
                {updateInfo.releaseNotes || 'No release notes provided.'}
              </div>
            </div>
          )}

          {/* Unknown sources permission banner when not in error state */}
          {!canInstall && !isError && (
            <div className="p-3 bg-amber-500/10 border border-amber-500/20 rounded-xl space-y-2">
              <div className="flex items-start gap-2">
                <ShieldAlert className="w-4 h-4 text-amber-400 flex-shrink-0 mt-0.5" />
                <div className="text-xs text-amber-200">
                  <p className="font-semibold">Install Permission Required</p>
                  <p className="text-[11px] text-amber-300/80 mt-0.5">
                    Android requires permission to install APK updates from outside Google Play.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={requestInstallPermission}
                className="w-full py-1.5 px-3 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-xs font-semibold text-amber-200 border border-amber-500/40 transition-colors"
              >
                Enable in Settings
              </button>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="p-4 shrink-0 border-t border-slate-800/80 bg-slate-900/50 flex flex-wrap items-center gap-2">
          {isDownloading ? (
            <button
              type="button"
              onClick={cancelDownload}
              className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold border border-slate-700 transition-colors"
            >
              <XCircle className="w-4 h-4 text-slate-400" />
              Cancel Download
            </button>
          ) : isReady ? (
            <button
              type="button"
              onClick={install}
              disabled={isInstalling}
              className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white text-xs font-bold shadow-lg shadow-emerald-950/40 transition-all disabled:opacity-50"
            >
              {isInstalling ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Launching Installer...</span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Install Update Now</span>
                </>
              )}
            </button>
          ) : isError ? (
            <>
              <button
                type="button"
                onClick={closeDialog}
                className="flex-1 py-2.5 px-4 rounded-xl bg-slate-800/80 hover:bg-slate-700 text-slate-300 text-xs font-medium border border-slate-700 transition-colors"
              >
                Close
              </button>
              <button
                type="button"
                onClick={startDownload}
                className="flex-1 flex items-center justify-center gap-1.5 py-2.5 px-4 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold transition-colors"
              >
                <Download className="w-3.5 h-3.5" />
                Retry
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={snooze}
                className="flex-1 py-2.5 px-4 rounded-xl bg-slate-800/80 hover:bg-slate-700 text-slate-400 hover:text-slate-200 text-xs font-medium border border-slate-700 transition-colors"
              >
                Later (24h)
              </button>
              <button
                type="button"
                onClick={startDownload}
                className="flex-[1.4] flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white text-xs font-bold shadow-lg shadow-blue-950/40 transition-all"
              >
                <Download className="w-4 h-4" />
                Update Now
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
