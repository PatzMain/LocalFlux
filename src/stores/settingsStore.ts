import { create } from "zustand";
import { safeInvoke, isTauriAvailable } from "../utils/ipc";
import { AppSettings, SystemInfo, StorageStatus } from "../types";

export function formatStoragePathForDisplay(raw: string): string {
  if (!raw || !raw.trim()) return "No folder selected";

  if (raw.startsWith("content://")) {
    const decoded = decodeURIComponent(raw);
    const treeIdx = decoded.indexOf("/tree/");
    const docIdx = decoded.indexOf("/document/");
    const targetSegment = treeIdx !== -1
      ? decoded.substring(treeIdx + 6)
      : (docIdx !== -1 ? decoded.substring(docIdx + 10) : decoded);

    if (targetSegment.includes(":")) {
      const colonIdx = targetSegment.indexOf(":");
      const volume = targetSegment.substring(0, colonIdx).replace(/^.*\//, "");
      const relative = targetSegment.substring(colonIdx + 1).replace(/^\/+|\/+$/g, "");
      const folderName = relative ? relative.substring(relative.lastIndexOf("/") + 1) : "";
      const isPrimary = volume.toLowerCase() === "primary";

      if (isPrimary) {
        return folderName ? `/internal/${folderName}` : "/internal";
      } else {
        return folderName ? `/sdcard/${folderName}` : "/sdcard";
      }
    }

    const name = targetSegment.substring(targetSegment.lastIndexOf("/") + 1).replace(/^\/+|\/+$/g, "");
    return name ? `/internal/${name}` : "/internal";
  }

  // Standard filesystem path (desktop / dev tests)
  const normalized = raw.replace(/\\/g, "/").replace(/\/+$/, "");
  const folderName = normalized.substring(normalized.lastIndexOf("/") + 1);
  return folderName ? `/internal/${folderName}` : "/internal";
}

interface SettingsStore {
  settings: AppSettings;
  systemInfo: SystemInfo | null;
  displayPath: string;
  storageStatus: StorageStatus | null;
  storageCheckLoading: boolean;
  loading: boolean;
  fetchSettings: () => Promise<void>;
  updateSettings: (newSettings: AppSettings) => Promise<void>;
  setDownloadDirectory: (path: string, customDisplay?: string | null) => Promise<void>;
  clearDownloadDirectory: () => Promise<void>;
  pickDirectory: () => Promise<string | null>;
  verifyStorageLocation: (targetPath?: string) => Promise<StorageStatus | null>;
  fetchSystemInfo: () => Promise<void>;
}

export const useSettingsStore = create<SettingsStore>((set, get) => ({
  settings: {
    download_directory: "",
    max_concurrent_downloads: 1,
    auto_cleanup_temp: true,
    keep_partial_on_cancel: true,
  },
  systemInfo: null,
  displayPath: "No folder selected",
  storageStatus: null,
  storageCheckLoading: false,
  loading: false,

  fetchSettings: async () => {
    ensurePersistentSafListeners();
    try {
      const settings = await safeInvoke<AppSettings>("get_settings");
      let currentDir = settings.download_directory || "";
      let resolvedDisplay: string | null = null;

      // Check native Android SAF persisted URI & validity
      const safBridge = typeof window !== "undefined" ? (window.SafBridge || window.AndroidSaf) : null;
      if (safBridge?.getPersistedDirectoryUri) {
        try {
          const raw = safBridge.getPersistedDirectoryUri();
          const parsed = JSON.parse(raw);
          if (parsed && parsed.uri && parsed.isValid) {
            currentDir = parsed.uri;
            resolvedDisplay = parsed.displayPath || null;
          } else if (currentDir.startsWith("content://") && parsed && parsed.uri === null && parsed.isValid === false) {
            // Revoked permission confirmed by native bridge: clear invalid folder
            currentDir = "";
          }
        } catch (err) {
          console.warn("[Settings] Failed to inspect native SAF persisted URI:", err);
        }
      }

      if (currentDir !== settings.download_directory) {
        settings.download_directory = currentDir;
        await safeInvoke("save_settings", { settings });
      }

      const display = resolvedDisplay || formatStoragePathForDisplay(currentDir);
      set({
        settings,
        displayPath: display,
      });

      if (currentDir) {
        await get().verifyStorageLocation(currentDir);
      } else {
        set({ storageStatus: null, storageCheckLoading: false });
      }
    } catch (e) {
      console.warn("Failed to fetch settings:", e);
    }
  },

  setDownloadDirectory: async (path: string, customDisplay?: string | null) => {
    if (!path || !path.trim()) {
      await get().clearDownloadDirectory();
      return;
    }

    const current = get().settings;
    const updated: AppSettings = { ...current, download_directory: path.trim() };
    await get().updateSettings(updated);

    const display = customDisplay || formatStoragePathForDisplay(path);
    set({ displayPath: display });

    // Live storage verification
    await get().verifyStorageLocation(path);
  },

  clearDownloadDirectory: async () => {
    const current = get().settings;
    const updated: AppSettings = { ...current, download_directory: "" };
    await get().updateSettings(updated);

    // Clear native Android SAF persisted preference
    const safBridge = typeof window !== "undefined" ? (window.SafBridge || window.AndroidSaf) : null;
    if (safBridge?.clearPersistedDirectoryUri) {
      try {
        safBridge.clearPersistedDirectoryUri();
      } catch (e) {
        console.warn("[Settings] Failed to clear native SAF persisted URI:", e);
      }
    }

    set({
      displayPath: "No folder selected",
      storageStatus: null,
      storageCheckLoading: false,
    });
  },

  verifyStorageLocation: async (targetPath?: string): Promise<StorageStatus | null> => {
    const path = targetPath !== undefined ? targetPath : get().settings.download_directory;
    if (!path || !path.trim()) {
      const emptyStatus: StorageStatus = {
        accessible: false,
        writable: false,
        path: "",
        display_name: "No folder selected",
        is_saf: false,
        error: null,
      };
      set({ storageStatus: emptyStatus, storageCheckLoading: false });
      return emptyStatus;
    }

    set({ storageCheckLoading: true });
    try {
      const status = await safeInvoke<StorageStatus>("verify_storage_location", { path });
      set({ storageStatus: status, storageCheckLoading: false });
      return status;
    } catch (err: any) {
      const errStatus: StorageStatus = {
        accessible: false,
        writable: false,
        path,
        display_name: formatStoragePathForDisplay(path),
        is_saf: path.startsWith("content://"),
        error: err?.message || "Storage verification failed",
      };
      set({ storageStatus: errStatus, storageCheckLoading: false });
      return errStatus;
    }
  },

  pickDirectory: async (): Promise<string | null> => {
    const safBridge = typeof window !== "undefined" ? (window.SafBridge || window.AndroidSaf) : null;

    // 1. Android Native SAF Folder Picker
    if (safBridge?.pickDirectory) {
      ensurePersistentSafListeners();
      return new Promise<string | null>((resolve) => {
        let settled = false;
        const finish = (value: string | null) => {
          if (settled) return;
          settled = true;
          clearTimeout(timeoutId);
          window.removeEventListener("localflux-directory-selected", handleDirectorySelected);
          window.removeEventListener("safDirectorySelected", handleDirectorySelected);
          resolve(value);
        };

        const handleDirectorySelected = (event: Event) => {
          const ce = event as CustomEvent<{ path?: string; displayPath?: string; uri?: string; cancelled?: boolean; error?: string }>;
          if (ce.detail && !ce.detail.cancelled) {
            const raw = ce.detail.uri || ce.detail.path || "";
            const friendly = ce.detail.displayPath || ce.detail.path || formatStoragePathForDisplay(raw);
            if (raw) {
              applySelectedDirectory(raw, friendly);
              finish(raw);
              return;
            }
          }
          finish(null);
        };

        const timeoutId = setTimeout(() => {
          finish(null);
        }, 60000);

        window.addEventListener("localflux-directory-selected", handleDirectorySelected);
        window.addEventListener("safDirectorySelected", handleDirectorySelected);
        safBridge.pickDirectory?.();
      });
    }

    // 2. Desktop Tauri Dialog
    if (isTauriAvailable()) {
      try {
        const { open } = await import("@tauri-apps/plugin-dialog");
        const selected = await open({
          directory: true,
          multiple: false,
          title: "Select Download Directory",
        });

        if (typeof selected === "string" && selected.trim()) {
          await get().setDownloadDirectory(selected);
          return selected;
        }
        return null;
      } catch (e) {
        console.warn("Dialog open failed, trying backend fallback:", e);
      }
    }

    // 3. Fallback dev mode
    try {
      const selected = await safeInvoke<string | null>("select_download_directory");
      if (selected) {
        await get().setDownloadDirectory(selected);
        return selected;
      }
    } catch {}

    return null;
  },

  updateSettings: async (newSettings: AppSettings) => {
    try {
      await safeInvoke("save_settings", { settings: newSettings });
    } catch (err) {
      console.warn("Failed to persist settings to backend:", err);
    }
    set({ settings: newSettings });
  },

  fetchSystemInfo: async () => {
    try {
      const systemInfo = await safeInvoke<SystemInfo>("get_system_info");
      set({ systemInfo });
    } catch (e) {
      console.warn("Failed to fetch system info:", e);
    }
  },
}));

let attachedAddEventListener: typeof window.addEventListener | null = null;
let lastAppliedSafUri = "";
let lastAppliedSafAt = 0;

function applySelectedDirectory(raw: string, friendly?: string | null): void {
  const trimmed = raw.trim();
  if (!trimmed) return;
  const now = Date.now();
  // SafBridge fires window.onDirectorySelected + two CustomEvents for one pick; deduplicate within 500ms
  if (trimmed === lastAppliedSafUri && now - lastAppliedSafAt < 500) {
    return;
  }
  lastAppliedSafUri = trimmed;
  lastAppliedSafAt = now;
  const display = friendly || formatStoragePathForDisplay(trimmed);
  void useSettingsStore.getState().setDownloadDirectory(trimmed, display);
}

function syncPersistedSafFromNative(): void {
  if (typeof window === "undefined") return;
  const safBridge = window.SafBridge || window.AndroidSaf;
  if (!safBridge?.getPersistedDirectoryUri) return;
  try {
    const rawJson = safBridge.getPersistedDirectoryUri();
    const parsed = JSON.parse(rawJson);
    if (parsed && parsed.uri && parsed.isValid) {
      const current = useSettingsStore.getState().settings.download_directory;
      if (current !== parsed.uri) {
        applySelectedDirectory(parsed.uri, parsed.displayPath || null);
      }
    }
  } catch {
    // Ignore bridge parse errors on foreground resume
  }
}

export function ensurePersistentSafListeners(): void {
  if (typeof window === "undefined" || attachedAddEventListener === window.addEventListener) return;
  attachedAddEventListener = window.addEventListener;

  const onSafEvent = (event: Event) => {
    const ce = event as CustomEvent<{ path?: string; displayPath?: string; uri?: string; cancelled?: boolean }>;
    if (ce.detail && !ce.detail.cancelled) {
      const raw = ce.detail.uri || ce.detail.path || "";
      if (raw) {
        applySelectedDirectory(raw, ce.detail.displayPath || ce.detail.path || null);
      }
    }
  };

  window.addEventListener("localflux-directory-selected", onSafEvent);
  window.addEventListener("safDirectorySelected", onSafEvent);
  window.addEventListener("focus", syncPersistedSafFromNative);

  const prevDirectCallback = window.onDirectorySelected;
  window.onDirectorySelected = (displayPath: string, treeUri: string) => {
    if (treeUri || displayPath) {
      applySelectedDirectory(treeUri || displayPath, displayPath || null);
    }
    prevDirectCallback?.(displayPath, treeUri);
  };

  if (typeof document !== "undefined") {
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") {
        syncPersistedSafFromNative();
      }
    });
  }
}
