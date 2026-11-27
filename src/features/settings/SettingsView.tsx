import React, { useEffect, useState } from "react";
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
  Sparkles,
  Trash2,
  Zap,
} from "lucide-react";
import { Badge } from "../../components/ui/Badge";
import { Button } from "../../components/ui/Button";
import { ToggleSwitch } from "../../components/ui/ToggleSwitch";
import { useSettingsStore } from "../../stores/settingsStore";
import { useDownloadStore } from "../../stores/downloadStore";
import { SettingsAppUpdateCard } from "./components/SettingsAppUpdateCard";
import { updateAndroidEngine } from "../../utils/ipc";

export const SettingsView: React.FC = () => {
  const [isUpdatingEngine, setIsUpdatingEngine] = useState(false);
  const [engineStatusMsg, setEngineStatusMsg] = useState<string | null>(null);
  const [cleanupNotice, setCleanupNotice] = useState<string | null>(null);
  const [cleaningUp, setCleaningUp] = useState(false);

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
    setCleaningUp(true);
    setCleanupNotice(null);
    try {
      await useDownloadStore.getState().emergencyCleanup();
      setCleanupNotice(
        "All active child processes terminated and temporary scratch files purged."
      );
    } catch (e) {
      console.error(e);
      setCleanupNotice("Cleanup encountered an error while stopping background tasks.");
    } finally {
      setCleaningUp(false);
    }
  };

  const hasAndroidSaf =
    typeof window !== "undefined" &&
    Boolean((window as any).SafBridge || (window as any).AndroidSaf);

  return (
    <div className="space-y-5 animate-fadeIn">
      <div className="flex items-center justify-between">
        <h2 className="text-base font-bold tracking-tight text-white">
          Settings
        </h2>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Storage Destination */}
        <section className="bg-surface border border-white/[0.08] rounded-2xl p-4 sm:p-5 space-y-4 flex flex-col justify-between">
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="size-9 rounded-xl bg-sky-500/12 border border-sky-500/20 flex items-center justify-center text-sky-400 shrink-0">
                  <HardDrive className="size-4" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm font-semibold text-white truncate">
                    Storage Destination
                  </h3>
                  <p className="text-xs text-slate-400 truncate">
                    Folder for completed downloads
                  </p>
                </div>
              </div>

              <Badge
                variant={hasAndroidSaf ? "success" : "neutral"}
                className="font-mono text-[10px] shrink-0"
              >
                {hasAndroidSaf ? "Android SAF" : "Local FS"}
              </Badge>
            </div>

            <div className="p-3.5 rounded-xl bg-surface-inset border border-white/[0.08] space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                  <div
                    className={`size-9 rounded-xl border flex items-center justify-center shrink-0 transition-colors ${
                      settings.download_directory
                        ? "bg-emerald-500/12 border-emerald-500/25 text-emerald-400"
                        : "bg-white/[0.04] border-white/10 text-slate-500"
                    }`}
                  >
                    {settings.download_directory ? (
                      <FolderCheck className="size-4" />
                    ) : (
                      <FolderOpen className="size-4" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <span className="text-[11px] text-slate-400 block font-medium">
                      Selected Folder
                    </span>
                    <span
                      className="font-mono text-xs text-slate-100 block truncate"
                      title={settings.download_directory || "No folder selected"}
                    >
                      {displayPath || "No folder selected"}
                    </span>
                  </div>
                </div>

                <div className="shrink-0 flex items-center gap-1.5">
                  {storageCheckLoading ? (
                    <Badge variant="warning" className="gap-1 text-[10px]">
                      <Loader2 className="size-3 animate-spin" />
                      Verifying
                    </Badge>
                  ) : settings.download_directory && storageStatus?.writable ? (
                    <Badge variant="success" className="gap-1 text-[10px]">
                      <Check className="size-3" />
                      Connected
                    </Badge>
                  ) : settings.download_directory &&
                    storageStatus &&
                    !storageStatus.writable ? (
                    <div className="flex items-center gap-1.5">
                      <Badge variant="danger" className="gap-1 text-[10px]">
                        <AlertCircle className="size-3" />
                        Denied
                      </Badge>
                      <button
                        type="button"
                        onClick={handleDirectorySelect}
                        className="text-xs text-sky-400 hover:text-sky-300 underline font-semibold px-1"
                      >
                        Grant
                      </button>
                    </div>
                  ) : (
                    <Badge variant="neutral" className="text-[10px]">
                      Unset
                    </Badge>
                  )}
                </div>
              </div>

              {storageStatus && !storageStatus.writable && storageStatus.error && (
                <p className="text-xs text-rose-400 leading-snug">
                  {storageStatus.error}
                </p>
              )}

              <div className="flex items-center gap-2 pt-0.5">
                {settings.download_directory ? (
                  <>
                    <Button
                      variant="secondary"
                      size="md"
                      onClick={handleDirectorySelect}
                      className="flex-1 text-xs"
                    >
                      <FolderOpen className="size-4 text-sky-400" />
                      <span>Change Folder</span>
                    </Button>
                    <Button
                      variant="danger"
                      size="md"
                      onClick={() => clearDownloadDirectory()}
                      aria-label="Clear Destination Folder"
                      title="Clear Destination Folder"
                      className="text-xs"
                    >
                      <Trash2 className="size-4" />
                      <span>Clear</span>
                    </Button>
                  </>
                ) : (
                  <Button
                    variant="primary"
                    size="md"
                    onClick={handleDirectorySelect}
                    className="w-full text-xs"
                  >
                    <FolderOpen className="size-4" />
                    <span>Select Folder</span>
                  </Button>
                )}
              </div>
            </div>
          </div>

          <p className="text-xs text-slate-500 leading-relaxed">
            Media is converted and saved directly on-device via Android SAF or your local filesystem.
          </p>
        </section>

        {/* Performance & Memory */}
        <section className="bg-surface border border-white/[0.08] rounded-2xl p-4 sm:p-5 space-y-4">
          <div className="flex items-center gap-2.5">
            <div className="size-9 rounded-xl bg-sky-500/12 border border-sky-500/20 flex items-center justify-center text-sky-400 shrink-0">
              <Zap className="size-4" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-white">
                Performance &amp; Memory
              </h3>
              <p className="text-xs text-slate-400">
                Queue concurrency and scratch retention
              </p>
            </div>
          </div>

          <div className="space-y-4 pt-1">
            {/* Segmented Concurrency Control */}
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-white">
                  Concurrent Downloads
                </p>
                <p className="text-xs text-slate-400 leading-relaxed">
                  1 is recommended on mobile to keep RAM usage low.
                </p>
              </div>
              <div
                role="group"
                aria-label="Max concurrent downloads"
                className="inline-flex items-center bg-surface-inset p-0.5 rounded-xl border border-white/[0.08] shrink-0"
              >
                {[1, 2, 3].map((n) => {
                  const active = settings.max_concurrent_downloads === n;
                  return (
                    <button
                      key={n}
                      type="button"
                      onClick={() =>
                        updateSettings({
                          ...settings,
                          max_concurrent_downloads: n,
                        })
                      }
                      className={`min-w-[40px] min-h-[38px] rounded-[10px] font-mono text-xs font-bold tabular-nums transition ${
                        active
                          ? "bg-sky-500 text-slate-950 shadow-sm"
                          : "text-slate-400 hover:text-white"
                      }`}
                    >
                      {n}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex items-center justify-between gap-3 pt-3 border-t border-white/[0.06]">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-white">
                  Auto-Purge Temp Files
                </p>
                <p className="text-xs text-slate-400 leading-relaxed">
                  Delete scratch files immediately after completion.
                </p>
              </div>
              <ToggleSwitch
                checked={settings.auto_cleanup_temp}
                ariaLabel="Toggle auto-purge temporary files"
                onChange={(checked) =>
                  updateSettings({
                    ...settings,
                    auto_cleanup_temp: checked,
                  })
                }
              />
            </div>

            <div className="flex items-center justify-between gap-3 pt-3 border-t border-white/[0.06]">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-white">
                  Save Partial Media on Cancel
                </p>
                <p className="text-xs text-slate-400 leading-relaxed">
                  Keep playable partial MP3/MP4 files if cancelled mid-stream.
                </p>
              </div>
              <ToggleSwitch
                checked={settings.keep_partial_on_cancel ?? true}
                ariaLabel="Toggle save partial downloads on cancel"
                onChange={(checked) =>
                  updateSettings({
                    ...settings,
                    keep_partial_on_cancel: checked,
                  })
                }
              />
            </div>
          </div>
        </section>

        {/* Native Engine Diagnostics */}
        <section className="bg-surface border border-white/[0.08] rounded-2xl p-4 sm:p-5 space-y-4 flex flex-col justify-between">
          <div className="space-y-4">
            <div className="flex items-center gap-2.5">
              <div className="size-9 rounded-xl bg-sky-500/12 border border-sky-500/20 flex items-center justify-center text-sky-400 shrink-0">
                <Server className="size-4" />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-white">
                  Engine Diagnostics
                </h3>
                <p className="text-xs text-slate-400">
                  Local media runtime status
                </p>
              </div>
            </div>

            <div className="rounded-xl bg-surface-inset border border-white/[0.06] divide-y divide-white/[0.05] px-3.5 text-xs">
              <div className="flex items-center justify-between gap-3 py-2.5">
                <span className="text-slate-400 shrink-0">Platform</span>
                <span className="font-mono text-slate-200 truncate text-right">
                  {systemInfo?.platform || "Local Device"}
                </span>
              </div>

              <div className="flex items-center justify-between gap-3 py-2.5">
                <span className="text-slate-400">yt-dlp Core</span>
                {systemInfo?.ytdlp_available ? (
                  <Badge variant="success" className="gap-1">
                    <CheckCircle2 className="size-3" /> Ready
                  </Badge>
                ) : (
                  <Badge variant="neutral">Embedded</Badge>
                )}
              </div>

              <div className="flex items-center justify-between gap-3 py-2.5">
                <span className="text-slate-400">FFmpeg Transcoder</span>
                {systemInfo?.ffmpeg_available ? (
                  <Badge variant="success" className="gap-1">
                    <CheckCircle2 className="size-3" /> Ready
                  </Badge>
                ) : (
                  <Badge variant="neutral">Embedded</Badge>
                )}
              </div>
            </div>

            {engineStatusMsg && (
              <div className="text-xs text-emerald-300 bg-emerald-500/10 border border-emerald-500/20 rounded-xl px-3 py-2.5">
                {engineStatusMsg}
              </div>
            )}
          </div>

          <Button
            variant="secondary"
            size="md"
            onClick={handleUpdateEngine}
            disabled={isUpdatingEngine}
            className="w-full text-xs"
          >
            <RefreshCw
              className={`size-3.5 text-sky-400 ${isUpdatingEngine ? "animate-spin" : ""}`}
            />
            <span>
              {isUpdatingEngine ? "Checking Engine..." : "Update Engine Binaries"}
            </span>
          </Button>
        </section>

        {/* App Updates & Releases */}
        <section className="bg-surface border border-white/[0.08] rounded-2xl p-4 sm:p-5 space-y-4">
          <div className="flex items-center gap-2.5">
            <div className="size-9 rounded-xl bg-sky-500/12 border border-sky-500/20 flex items-center justify-center text-sky-400 shrink-0">
              <Sparkles className="size-4" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-white">
                App Updates
              </h3>
              <p className="text-xs text-slate-400">
                GitHub Releases &amp; standalone APK
              </p>
            </div>
          </div>
          <SettingsAppUpdateCard />
        </section>
      </div>

      {/* Process Management / Emergency Cleanup */}
      <section className="bg-rose-500/[0.06] border border-rose-500/20 rounded-2xl p-4 sm:p-5 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-2 text-rose-300 font-semibold text-sm">
              <AlertTriangle className="size-4 text-rose-400 shrink-0" />
              <span>Emergency Process Cleanup</span>
            </div>
            <p className="text-xs text-rose-200/75 leading-relaxed max-w-prose">
              Force terminate all active native child processes and purge scratch buffers if a job becomes unresponsive.
            </p>
          </div>

          <Button
            variant="danger"
            size="md"
            loading={cleaningUp}
            onClick={handleEmergencyCleanup}
            className="w-full sm:w-auto shrink-0 text-xs"
          >
            <Trash2 className="size-4" />
            <span>Terminate &amp; Purge</span>
          </Button>
        </div>

        {cleanupNotice && (
          <div
            role="status"
            className="flex items-center gap-2 text-xs text-emerald-300 bg-emerald-500/10 border border-emerald-500/20 rounded-xl px-3 py-2 animate-fadeIn"
          >
            <CheckCircle2 className="size-4 shrink-0 text-emerald-400" />
            <span>{cleanupNotice}</span>
          </div>
        )}
      </section>
    </div>
  );
};
