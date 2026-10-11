import React, { useEffect } from "react";
import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  FolderOpen,
  FolderCheck,
  HardDrive,
  Loader2,
  RefreshCw,
  Server,
  Trash2,
  Zap,
} from "lucide-react";
import { Badge } from "../../components/ui/Badge";
import { Button } from "../../components/ui/Button";
import { useSettingsStore } from "../../stores/settingsStore";
import { SettingsAppUpdateCard } from "./components/SettingsAppUpdateCard";
import { hasDurableAndroidQueue, safeInvoke, updateAndroidEngine } from "../../utils/ipc";

export const SettingsView: React.FC = () => {
  const [isUpdatingEngine, setIsUpdatingEngine] = React.useState(false);
  const [engineStatusMsg, setEngineStatusMsg] = React.useState<string | null>(null);
  const [downloadDiagnostics, setDownloadDiagnostics] = React.useState<string | null>(null);

  const {
    settings,
    systemInfo,
    displayPath,
    storageStatus,
    storageCheckLoading,
    fetchSettings,
    pickDirectory,
    clearDownloadDirectory,
    updateSettings,
    fetchSystemInfo,
  } = useSettingsStore();

  useEffect(() => {
    fetchSettings();
    fetchSystemInfo();
  }, [fetchSettings, fetchSystemInfo]);

  const handleUpdateEngine = async () => {
    setIsUpdatingEngine(true);
    setEngineStatusMsg(null);
    try {
      const res = await updateAndroidEngine();
      if (res.success) {
        setEngineStatusMsg(`yt-dlp engine updated: ${res.version || "Latest"}`);
        fetchSystemInfo();
      } else {
        setEngineStatusMsg(res.error || "Engine is up to date.");
      }
    } catch (e: any) {
      setEngineStatusMsg(e?.message || "Failed to update engine.");
    } finally {
      setIsUpdatingEngine(false);
    }
  };

  const handleDirectorySelect = async () => {
    await pickDirectory();
  };

  const handleEmergencyCleanup = async () => {
    try {
      await safeInvoke("emergency_cleanup");
      alert(hasDurableAndroidQueue()
        ? "Downloads stopped. Unfinished songs remain saved; temporary files are cleaned when processing stops."
        : "Emergency cleanup executed: all child processes terminated and temporary scratch files purged.");
    } catch (e) {
      console.error(e);
    }
  };

  return (
    <div className="space-y-6 pb-28 md:pb-12 pt-2 animate-fadeIn">
      {/* Top Section Header */}
      <div className="flex items-center justify-between px-1">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
          Preferences &amp; System
        </h2>
      </div>

      {hasDurableAndroidQueue() && (
        <details className="rounded-xl border border-white/10 bg-slate-900/70 p-4 text-sm text-slate-300">
          <summary>Download diagnostics</summary>
          <p className="my-3 text-xs text-slate-400">Local queue and memory events. Song titles and media links are excluded.</p>
          <Button size="sm" variant="secondary" onClick={async () => {
            try { setDownloadDiagnostics(await safeInvoke<string>("get_download_diagnostics")); }
            catch { setDownloadDiagnostics("Unable to read diagnostics. Reopen the app and try again."); }
          }}>Load local diagnostics</Button>
          {downloadDiagnostics !== null && <pre className="mt-3 max-h-64 overflow-auto whitespace-pre-wrap text-xs">{downloadDiagnostics || "No download events recorded yet."}</pre>}
        </details>
      )}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        {/* Storage Destination Card (Catalyst-Mobile SAF style) */}
        <div className="bg-slate-900/70 border border-white/[0.08] rounded-3xl p-5 md:p-6 space-y-4 shadow-xl backdrop-blur-xl">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-xl bg-sky-500/10 border border-sky-500/20 flex items-center justify-center text-sky-400">
                <HardDrive className="size-4" />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-white">Storage Destination (SAF)</h3>
                <p className="text-xs text-slate-400">Location for completed downloads</p>
              </div>
            </div>

            <span
              className={`text-[11px] px-2.5 py-1 rounded-full border font-mono ${
                typeof window !== "undefined" && ((window as any).SafBridge || (window as any).AndroidSaf)
                  ? "bg-emerald-500/10 text-emerald-400 border-emerald-500/20"
                  : "bg-white/[0.04] text-slate-400 border-white/10"
              }`}
            >
              {typeof window !== "undefined" && ((window as any).SafBridge || (window as any).AndroidSaf)
                ? "Android SAF Active"
                : "Local Storage"}
            </span>
          </div>

          <div className="p-4 rounded-2xl bg-slate-950/80 border border-white/[0.08] space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-3 min-w-0 flex-1">
                <div
                  className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 transition-colors ${
                    Boolean(settings.download_directory)
                      ? "bg-emerald-500/15 border-emerald-500/30 text-emerald-400"
                      : "bg-white/[0.04] border-white/10 text-slate-500"
                  }`}
                >
                  {Boolean(settings.download_directory) ? (
                    <FolderCheck className="size-4 text-emerald-400" />
                  ) : (
                    <FolderOpen className="size-4 text-slate-500" />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <span className="text-xs text-slate-400 block font-medium">Selected Folder</span>
                  <span
                    className="font-mono text-xs text-slate-200 block truncate"
                    title={settings.download_directory || "No folder selected"}
                  >
                    {displayPath || "No folder selected"}
                  </span>
                </div>
              </div>

              {/* Live Connection Badge */}
              <div className="shrink-0 flex items-center gap-1.5 font-sans">
                {storageCheckLoading ? (
                  <span className="inline-flex items-center gap-1 text-[11px] text-amber-400 bg-amber-500/10 border border-amber-500/20 px-2 py-0.5 rounded-full">
                    <Loader2 className="size-3 animate-spin" />
                    <span>Verifying</span>
                  </span>
                ) : settings.download_directory && storageStatus?.writable ? (
                  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 px-2 py-0.5 rounded-full">
                    <Check className="size-3" />
                    <span>Connected</span>
                  </span>
                ) : settings.download_directory && storageStatus && !storageStatus.writable ? (
                  <div className="flex items-center gap-1.5">
                    <span className="inline-flex items-center gap-1 text-[11px] font-medium text-rose-400 bg-rose-500/10 border border-rose-500/20 px-2 py-0.5 rounded-full">
                      <AlertCircle className="size-3" />
                      <span>Permission Needed</span>
                    </span>
                    <button
                      type="button"
                      onClick={handleDirectorySelect}
                      className="text-[11px] text-sky-400 hover:text-sky-300 underline font-semibold"
                    >
                      Grant
                    </button>
                  </div>
                ) : (
                  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 bg-white/[0.04] border border-white/10 px-2 py-0.5 rounded-full">
                    <span>Not Selected</span>
                  </span>
                )}
              </div>
            </div>

            {storageStatus && !storageStatus.writable && storageStatus.error && (
              <p className="text-[11px] text-rose-400 leading-snug">
                {storageStatus.error}
              </p>
            )}

            <div className="flex items-center gap-2 pt-1">
              {Boolean(settings.download_directory) ? (
                <>
                  <button
                    type="button"
                    onClick={handleDirectorySelect}
                    className="flex-1 flex items-center justify-center gap-1.5 px-3 py-2.5 bg-white/[0.04] hover:bg-white/[0.08] border border-white/10 text-slate-200 rounded-xl font-semibold text-xs transition min-h-[42px] active:scale-[0.98]"
                  >
                    <FolderOpen className="size-4 text-sky-400" />
                    <span>Change Folder</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => clearDownloadDirectory()}
                    aria-label="Clear Destination Folder"
                    className="flex items-center justify-center gap-1.5 px-3.5 py-2.5 bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 border border-rose-500/25 rounded-xl font-semibold text-xs transition min-h-[42px] active:scale-[0.98]"
                    title="Clear Destination Folder"
                  >
                    <Trash2 className="size-4 text-rose-400" />
                    <span>Clear</span>
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={handleDirectorySelect}
                  className="w-full flex items-center justify-center gap-1.5 px-3 py-2.5 text-white bg-sky-600 hover:bg-sky-500 border border-sky-400/30 rounded-xl font-semibold text-xs transition min-h-[42px] shadow-sm active:scale-[0.98]"
                >
                  <FolderOpen className="size-4" />
                  <span>Select Folder</span>
                </button>
              )}
            </div>
          </div>

          <p className="text-[11px] text-slate-500 leading-relaxed">
            All media conversion and saving happens purely on-device via Android Storage Access Framework (SAF).
          </p>
        </div>

        {/* Performance & Memory Settings */}
        <div className="bg-slate-900/70 border border-white/[0.08] rounded-3xl p-5 md:p-6 space-y-4 shadow-xl backdrop-blur-xl flex flex-col justify-between">
          <div className="space-y-4">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
              <Zap className="size-4 text-sky-400" />
              <span>Performance &amp; Memory</span>
            </h3>

            <div className="flex items-center justify-between gap-4">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-white truncate">
                  Max Concurrent Downloads
                </p>
                <p className="text-xs text-slate-400 leading-relaxed">
                  Limit to 1 to protect device RAM and ensure thermal stability.
                </p>
              </div>
              <select
                value={settings.max_concurrent_downloads}
                onChange={(e) =>
                  updateSettings({
                    ...settings,
                    max_concurrent_downloads: parseInt(e.target.value, 10),
                  })
                }
                className="bg-slate-950 border border-white/10 rounded-xl px-3 py-2 text-xs font-mono text-slate-200 focus:outline-none min-h-[40px] cursor-pointer"
              >
                <option value="1">1 (Recommended)</option>
                <option value="2">2</option>
                <option value="3">3</option>
              </select>
            </div>

            <div className="flex items-center justify-between gap-4 pt-3 border-t border-white/[0.08]">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-white truncate">
                  Auto-Purge Temp Files
                </p>
                <p className="text-xs text-slate-400 leading-relaxed">
                  Immediately delete scratch files on download completion.
                </p>
              </div>
              <input
                type="checkbox"
                checked={settings.auto_cleanup_temp}
                onChange={(e) =>
                  updateSettings({
                    ...settings,
                    auto_cleanup_temp: e.target.checked,
                  })
                }
                className="size-5 rounded-lg border-white/20 bg-slate-950 text-sky-500 focus:ring-sky-400/50 cursor-pointer"
              />
            </div>

            <div className="flex items-center justify-between gap-4 pt-3 border-t border-white/[0.08]">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-white truncate">
                  Save Partial Downloads on Cancel
                </p>
                <p className="text-xs text-slate-400 leading-relaxed">
                  Keep and finalize downloaded media parts (MP3/MP4) if a download is cancelled.
                </p>
              </div>
              <input
                type="checkbox"
                checked={settings.keep_partial_on_cancel ?? true}
                onChange={(e) =>
                  updateSettings({
                    ...settings,
                    keep_partial_on_cancel: e.target.checked,
                  })
                }
                className="size-5 rounded-lg border-white/20 bg-slate-950 text-sky-500 focus:ring-sky-400/50 cursor-pointer"
              />
            </div>
          </div>
        </div>

        {/* Native Engine Diagnostics */}
        <div className="bg-slate-900/70 border border-white/[0.08] rounded-3xl p-5 md:p-6 space-y-4 shadow-xl backdrop-blur-xl">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
            <Server className="size-4 text-sky-400" />
            <span>Native Engine Diagnostics</span>
          </h3>

          <div className="space-y-3 text-xs">
            <div className="flex items-center justify-between py-1 border-b border-white/[0.05]">
              <span className="text-slate-400">Platform OS</span>
              <span className="font-semibold text-slate-200 font-mono">
                {systemInfo?.platform || "Local Device"}
              </span>
            </div>

            <div className="flex items-center justify-between py-1 border-b border-white/[0.05]">
              <span className="text-slate-400">yt-dlp Core</span>
              {systemInfo?.ytdlp_available ? (
                <Badge variant="success" className="gap-1 py-0.5">
                  <CheckCircle2 className="size-3" /> Ready
                </Badge>
              ) : (
                <Badge variant="neutral" className="gap-1 py-0.5">
                  Embedded Native
                </Badge>
              )}
            </div>

            <div className="flex items-center justify-between py-1 border-b border-white/[0.05]">
              <span className="text-slate-400">FFmpeg Transcoder</span>
              {systemInfo?.ffmpeg_available ? (
                <Badge variant="success" className="gap-1 py-0.5">
                  <CheckCircle2 className="size-3" /> Ready
                </Badge>
              ) : (
                <Badge variant="neutral" className="gap-1 py-0.5">
                  Embedded Native
                </Badge>
              )}
            </div>
          </div>

          {engineStatusMsg && (
            <div className="text-xs text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 rounded-xl p-3">
              {engineStatusMsg}
            </div>
          )}

          <Button
            variant="secondary"
            size="sm"
            onClick={handleUpdateEngine}
            disabled={isUpdatingEngine}
            className="w-full gap-2 text-xs min-h-[40px]"
          >
            <RefreshCw className={`size-3.5 ${isUpdatingEngine ? "animate-spin" : ""}`} />
            <span>{isUpdatingEngine ? "Checking for updates..." : "Update Engine Binaries"}</span>
          </Button>
        </div>

        {/* App Updates & Releases */}
        <div className="bg-slate-900/70 border border-white/[0.08] rounded-3xl p-5 md:p-6 space-y-4 shadow-xl backdrop-blur-xl">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
            <HardDrive className="size-4 text-sky-400" />
            <span>In-App Updates &amp; Releases</span>
          </h3>
          <SettingsAppUpdateCard />
        </div>
      </div>

      {/* Emergency Process Cleanup */}
      <div className="bg-rose-500/[0.06] border border-rose-500/20 rounded-3xl p-5 md:p-6 space-y-3 backdrop-blur-xl">
        <div className="flex items-center gap-2 text-rose-300 font-semibold text-xs uppercase tracking-wider">
          <AlertTriangle className="size-4 text-rose-400" />
          <span>Process Management</span>
        </div>
        <p className="text-xs text-rose-200/80 leading-relaxed">
          If an extraction or transcoding job becomes unresponsive, force terminate all native child processes and purge scratch buffers immediately.
        </p>
        <Button
          variant="danger"
          size="md"
          onClick={handleEmergencyCleanup}
          className="w-full gap-2 text-xs font-semibold min-h-[44px]"
        >
          <Trash2 className="size-4" />
          <span>Emergency Terminate All Processes</span>
        </Button>
      </div>
    </div>
  );
};
