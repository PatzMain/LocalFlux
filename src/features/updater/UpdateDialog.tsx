import React from 'react';
import {
  ArrowUpCircle,
  Download,
  X,
  Clock,
  CheckCircle2,
  AlertCircle,
  ShieldAlert,
  Loader2,
} from 'lucide-react';
import { useUpdateStore } from './useUpdateStore';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';
import { ProgressBar } from '../../components/ui/ProgressBar';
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
    downloadSpeed,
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

  const isDownloaded = Boolean(downloadedFilePath);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="relative w-full max-w-md bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="flex items-center justify-between p-4 border-b border-slate-800/80 bg-slate-900/50">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-blue-500/10 text-blue-400 border border-blue-500/20">
              <ArrowUpCircle className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-white">
                {isDownloaded ? 'Update Ready to Install' : 'New Version Available'}
              </h2>
              <div className="flex items-center gap-1.5 mt-0.5">
                <span className="text-xs text-slate-400">v{CURRENT_APP_VERSION}</span>
                <span className="text-xs text-slate-500">→</span>
                <Badge variant="primary" className="text-[10px] py-0 px-1.5 font-bold">
                  v{updateInfo.version}
                </Badge>
              </div>
            </div>
          </div>
          <button
            onClick={closeDialog}
            disabled={isDownloading || isInstalling}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800/60 transition-colors disabled:opacity-40"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Content Body */}
        <div className="p-4 space-y-4 overflow-y-auto flex-1">
          {/* Metadata Badges */}
          <div className="flex items-center justify-between text-xs text-slate-400 bg-slate-950/60 p-2.5 rounded-xl border border-slate-800/60">
            <span>Package Size</span>
            <span className="font-semibold text-slate-200">
              {formatBytes(updateInfo.assetSize)}
            </span>
          </div>

          {/* Unknown sources permission notice */}
          {!canInstall && (
            <div className="p-3 bg-amber-500/10 border border-amber-500/20 rounded-xl space-y-2">
              <div className="flex items-start gap-2">
                <ShieldAlert className="w-4 h-4 text-amber-400 flex-shrink-0 mt-0.5" />
                <div className="text-xs text-amber-200">
                  <p className="font-semibold">Install Permission Required</p>
                  <p className="text-[11px] text-amber-300/80 mt-0.5">
                    Android requires permission to update from unknown app sources.
                  </p>
                </div>
              </div>
              <Button
                variant="secondary"
                size="sm"
                onClick={requestInstallPermission}
                className="w-full text-xs"
              >
                Enable in Settings
              </Button>
            </div>
          )}

          {/* Release Notes */}
          <div className="space-y-1.5">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Changelog
            </h3>
            <div className="bg-slate-950/80 border border-slate-800 rounded-xl p-3 text-xs text-slate-300 font-mono max-h-36 overflow-y-auto whitespace-pre-wrap leading-relaxed">
              {updateInfo.releaseNotes || 'Bug fixes and performance improvements.'}
            </div>
          </div>

          {/* Download Progress Bar & Speed */}
          {isDownloading && (
            <div className="space-y-2 pt-2 border-t border-slate-800/60">
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-400">Downloading package...</span>
                <span className="font-semibold text-blue-400">{downloadSpeed} ({downloadProgress}%)</span>
              </div>
              <ProgressBar progress={downloadProgress} className="h-2.5" />
              <div className="flex justify-between text-[11px] text-slate-500">
                <span>{formatBytes(downloadedBytes)}</span>
                <span>{formatBytes(totalBytes || updateInfo.assetSize)}</span>
              </div>
            </div>
          )}

          {/* Error Banner */}
          {error && (
            <div className="flex items-center gap-2 p-3 bg-rose-500/10 border border-rose-500/20 rounded-xl text-xs text-rose-300">
              <AlertCircle className="w-4 h-4 flex-shrink-0 text-rose-400" />
              <span className="flex-1">{error}</span>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="p-4 border-t border-slate-800/80 bg-slate-900/50 flex flex-col gap-2">
          {isDownloaded ? (
            <Button
              variant="primary"
              size="md"
              onClick={install}
              disabled={isInstalling}
              className="w-full gap-2 font-bold"
            >
              {isInstalling ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Launching Installer...
                </>
              ) : (
                <>
                  <CheckCircle2 className="w-4 h-4" />
                  Install & Relaunch Update
                </>
              )}
            </Button>
          ) : isDownloading ? (
            <Button
              variant="secondary"
              size="md"
              onClick={cancelDownload}
              className="w-full gap-2 text-rose-400 hover:text-rose-300"
            >
              <X className="w-4 h-4" />
              Cancel Download
            </Button>
          ) : (
            <div className="flex gap-2">
              <Button
                variant="secondary"
                size="md"
                onClick={snooze}
                className="flex-1 gap-1.5 text-xs text-slate-300"
              >
                <Clock className="w-3.5 h-3.5" />
                Remind Later (24h)
              </Button>
              <Button
                variant="primary"
                size="md"
                onClick={startDownload}
                className="flex-1 gap-1.5 text-xs font-bold"
              >
                <Download className="w-3.5 h-3.5" />
                Update Now
              </Button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
