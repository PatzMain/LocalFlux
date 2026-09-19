import React, { useEffect } from "react";
import {
  CheckCircle2,
  Folder,
  Trash2,
  RefreshCw,
  Key,
  ArrowUpCircle,
} from "lucide-react";
import { Badge } from "../../components/ui/Badge";
import { Button } from "../../components/ui/Button";
import { useSettingsStore } from "../../stores/settingsStore";
import { useUpdateStore, CURRENT_APP_VERSION } from "../updater";
import { safeInvoke } from "../../utils/ipc";

export const SettingsView: React.FC = () => {
  const { settings, systemInfo, fetchSettings, updateSettings, fetchSystemInfo } =
    useSettingsStore();
  const {
    isChecking,
    hasUpdate,
    updateInfo,
    githubToken,
    setGithubToken,
    check: checkUpdates,
    openDialog,
    statusMessage,
  } = useUpdateStore();

  useEffect(() => {
    fetchSettings();
    fetchSystemInfo();
  }, [fetchSettings, fetchSystemInfo]);

  const handleDirectorySelect = async () => {
    try {
      const { open } = await import("@tauri-apps/plugin-dialog");
      const chosen = await open({
        directory: true,
        multiple: false,
        defaultPath: settings.download_directory || undefined,
        title: "Select Download Directory",
      });
      if (chosen && typeof chosen === "string") {
        await updateSettings({ ...settings, download_directory: chosen });
        return;
      }
    } catch (e) {
      console.warn("Native folder dialog unavailable, attempting backend fallback:", e);
    }

    try {
      const selected = await safeInvoke<string | null>("select_download_directory");
      if (selected) {
        await updateSettings({ ...settings, download_directory: selected });
      }
    } catch (e) {
      console.warn("Folder picker error:", e);
    }
  };


  const handleEmergencyCleanup = async () => {
    try {
      await safeInvoke("emergency_cleanup");
      alert("Emergency cleanup executed: all child processes terminated and temporary scratch files purged.");
    } catch (e) {
      console.error(e);
    }
  };

  return (
    <div className="p-4 max-w-md mx-auto space-y-5 pb-24">
      {/* Storage Settings */}
      <div className="space-y-3">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
          Storage & SAF Location
        </h3>
        <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-4 space-y-3">
          <div className="space-y-1">
            <label className="text-xs text-slate-300 font-medium">
              Destination Directory
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                readOnly
                value={settings.download_directory || "Default Downloads"}
                className="w-full bg-slate-950/80 border border-slate-800 rounded-xl px-3 py-2 text-xs font-mono text-slate-300"
              />
              <Button
                variant="secondary"
                size="sm"
                onClick={handleDirectorySelect}
                className="flex-shrink-0"
              >
                <Folder className="w-4 h-4" />
              </Button>
            </div>
          </div>
          <p className="text-[11px] text-slate-500">
            Files are saved locally on the Android device via Storage Access
            Framework / user downloads.
          </p>
        </div>
      </div>

      {/* Performance Settings */}
      <div className="space-y-3">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
          Performance & Memory
        </h3>
        <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-4 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm font-semibold text-white">
                Max Concurrent Heavy Jobs
              </p>
              <p className="text-xs text-slate-500">
                Limit to 1 to protect low-RAM mobile devices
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
              className="bg-slate-950 border border-slate-800 rounded-xl px-3 py-1.5 text-xs text-slate-300 focus:outline-none"
            >
              <option value="1">1 (Recommended)</option>
              <option value="2">2</option>
              <option value="3">3</option>
            </select>
          </div>

          <div className="flex items-center justify-between pt-3 border-t border-slate-800/60">
            <div>
              <p className="text-sm font-semibold text-white">
                Auto-Purge Temp Files
              </p>
              <p className="text-xs text-slate-500">
                Immediately delete scratch files on completion/cancel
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
              className="w-4 h-4 rounded border-slate-800 text-blue-600 focus:ring-blue-500/50"
            />
          </div>
        </div>
      </div>

      {/* Local System Diagnostics */}
      <div className="space-y-3">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
          Native Engine Diagnostics
        </h3>
        <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-4 space-y-3 text-xs">
          <div className="flex items-center justify-between">
            <span className="text-slate-400">Platform OS</span>
            <span className="font-semibold text-slate-200">
              {systemInfo?.platform || "Local Device"}
            </span>
          </div>

          <div className="flex items-center justify-between">
            <span className="text-slate-400">yt-dlp Engine</span>
            {systemInfo?.ytdlp_available ? (
              <Badge variant="success" className="gap-1">
                <CheckCircle2 className="w-3 h-3" /> Ready
              </Badge>
            ) : (
              <Badge variant="neutral" className="gap-1">
                Embedded Native
              </Badge>
            )}
          </div>

          <div className="flex items-center justify-between">
            <span className="text-slate-400">FFmpeg Engine</span>
            {systemInfo?.ffmpeg_available ? (
              <Badge variant="success" className="gap-1">
                <CheckCircle2 className="w-3 h-3" /> Ready
              </Badge>
            ) : (
              <Badge variant="neutral" className="gap-1">
                Embedded Native
              </Badge>
            )}
          </div>
        </div>
      </div>

      {/* App Updates & GitHub Releases */}
      <div className="space-y-3">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
          In-App Updates & Releases
        </h3>
        <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-4 space-y-4 text-xs">
          <div className="flex items-center justify-between">
            <span className="text-slate-400">Installed Version</span>
            <div className="flex items-center gap-2">
              <span className="font-mono font-semibold text-slate-200">
                v{CURRENT_APP_VERSION}
              </span>
              {hasUpdate && updateInfo && (
                <button type="button" onClick={openDialog} className="cursor-pointer">
                  <Badge variant="primary">
                    v{updateInfo.version} Available
                  </Badge>
                </button>
              )}
            </div>
          </div>

          <div className="space-y-1.5 pt-2 border-t border-slate-800/60">
            <label className="text-slate-300 font-medium flex items-center gap-1.5">
              <Key className="w-3.5 h-3.5 text-slate-400" />
              GitHub Token (Optional for Private Repos)
            </label>
            <input
              type="password"
              value={githubToken}
              onChange={(e) => setGithubToken(e.target.value)}
              placeholder="ghp_... (PAT for private repo updates)"
              className="w-full bg-slate-950/80 border border-slate-800 rounded-xl px-3 py-2 font-mono text-slate-300 focus:outline-none focus:border-blue-500/50"
            />
            <p className="text-[11px] text-slate-500">
              Only required if downloading release APKs from a private repository.
            </p>
          </div>

          {statusMessage && (
            <div className="text-[11px] text-blue-400 bg-blue-500/10 border border-blue-500/20 rounded-xl p-2.5">
              {statusMessage}
            </div>
          )}

          <div className="pt-2 flex gap-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => checkUpdates(true)}
              disabled={isChecking}
              className="flex-1 gap-1.5 text-xs"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isChecking ? "animate-spin" : ""}`} />
              {isChecking ? "Checking..." : "Check for Updates"}
            </Button>
            {hasUpdate && (
              <Button
                variant="primary"
                size="sm"
                onClick={openDialog}
                className="gap-1.5 text-xs font-semibold"
              >
                <ArrowUpCircle className="w-3.5 h-3.5" />
                View Update
              </Button>
            )}
          </div>
        </div>
      </div>

      {/* Emergency Process Cleanup */}
      <div className="space-y-3">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
          Process Control
        </h3>
        <Button
          variant="danger"
          size="md"
          onClick={handleEmergencyCleanup}
          className="w-full gap-2"
        >
          <Trash2 className="w-4 h-4" />
          Emergency Terminate All Processes
        </Button>
      </div>
    </div>
  );
};
