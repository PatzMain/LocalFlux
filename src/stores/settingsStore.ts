import { create } from "zustand";
import { safeInvoke, isTauriAvailable } from "../utils/ipc";
import { AppSettings, DirectoryPreset, DEFAULT_DIRECTORY_PRESETS, SystemInfo, StorageStatus } from "../types";

export function formatStoragePathForDisplay(raw: string): string {
  if (!raw) return "Default Downloads";
  if (raw.startsWith("content://")) {
    const decoded = decodeURIComponent(raw);
    if (decoded.includes("primary:")) {
      const sub = decoded.substring(decoded.indexOf("primary:") + 8).trim();
      return sub ? `Internal Storage > ${sub}` : "Internal Storage";
    }
    const match = decoded.match(/tree\/([A-Za-z0-9_-]+):(.*)/);
    if (match) {
      const vol = match[1];
      const sub = match[2];
      const volName = vol.includes("-") ? "SD Card" : vol;
      return sub ? `${volName} > ${sub}` : volName;
    }
    return "SD Card / Custom Storage";
  }
  return raw;
}

interface SettingsStore {
  settings: AppSettings;
  systemInfo: SystemInfo | null;
  presets: DirectoryPreset[];
  activePresetId: string | null;
  displayPath: string;
  storageStatus: StorageStatus | null;
  storageCheckLoading: boolean;
  loading: boolean;
  fetchSettings: () => Promise<void>;
  fetchPresets: () => Promise<void>;
  updateSettings: (newSettings: AppSettings) => Promise<void>;
  setDownloadDirectory: (path: string, presetId?: string | null, customDisplay?: string | null) => Promise<void>;
  pickDirectory: () => Promise<string | null>;
  verifyStorageLocation: (targetPath?: string) => Promise<StorageStatus | null>;
  fetchSystemInfo: () => Promise<void>;
}

export const useSettingsStore = create<SettingsStore>((set, get) => ({
  settings: {
    download_directory: "",
    max_concurrent_downloads: 1,
    auto_cleanup_temp: true,
  },
  systemInfo: null,
  presets: DEFAULT_DIRECTORY_PRESETS,
  activePresetId: "downloads",
  displayPath: "Default Downloads",
  storageStatus: null,
  storageCheckLoading: false,
  loading: false,

  fetchSettings: async () => {
    try {
      const settings = await safeInvoke<AppSettings>("get_settings");
      const currentDir = settings.download_directory;
      const matched = get().presets.find((p) => p.path === currentDir);
      set({
        settings,
        activePresetId: matched ? matched.id : null,
        displayPath: matched ? matched.label : formatStoragePathForDisplay(currentDir),
      });
      if (currentDir) {
        await get().verifyStorageLocation(currentDir);
      }
    } catch (e) {
      console.warn("Failed to fetch settings:", e);
    }
  },

  fetchPresets: async () => {
    try {
      // 1. Check if SafBridge provides native Android presets
      const safBridge = typeof window !== "undefined" ? (window as any).SafBridge : null;
      if (safBridge?.getDirectoryPresets) {
        try {
          const raw = safBridge.getDirectoryPresets();
          const parsed = JSON.parse(raw) as DirectoryPreset[];
          if (Array.isArray(parsed) && parsed.length > 0) {
            set({ presets: parsed });
            return;
          }
        } catch (err) {
          console.warn("Failed to parse SafBridge presets:", err);
        }
      }

      // 2. Fetch from Rust backend
      const backendPresets = await safeInvoke<DirectoryPreset[]>("get_directory_presets");
      if (Array.isArray(backendPresets) && backendPresets.length > 0) {
        set({ presets: backendPresets });
      }
    } catch (e) {
      console.warn("Failed to fetch presets, using defaults:", e);
      set({ presets: DEFAULT_DIRECTORY_PRESETS });
    }
  },

  setDownloadDirectory: async (path: string, presetId?: string | null, customDisplay?: string | null) => {
    const current = get().settings;
    const updated: AppSettings = { ...current, download_directory: path };
    await get().updateSettings(updated);

    const matched =
      presetId !== undefined
        ? presetId
        : get().presets.find((p) => p.path === path)?.id || null;

    const display = customDisplay || (matched ? get().presets.find(p => p.id === matched)?.label : null) || formatStoragePathForDisplay(path);

    set({ activePresetId: matched, displayPath: display });

    // Live backend connection verification
    await get().verifyStorageLocation(path);
  },

  verifyStorageLocation: async (targetPath?: string): Promise<StorageStatus | null> => {
    const path = targetPath !== undefined ? targetPath : get().settings.download_directory;
    if (!path) {
      const emptyStatus: StorageStatus = {
        accessible: false,
        writable: false,
        path: "",
        display_name: "Default Downloads",
        is_saf: false,
        error: "No storage directory selected",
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
    const safBridge = typeof window !== "undefined" ? (window as any).SafBridge : null;

    // 1. Android Native SAF Folder Picker
    if (safBridge?.pickDirectory) {
      return new Promise<string | null>((resolve) => {
        const handleDirectorySelected = (event: Event) => {
          window.removeEventListener("localflux-directory-selected", handleDirectorySelected);
          const ce = event as CustomEvent<{ path?: string; uri?: string; cancelled?: boolean; error?: string }>;
          if (ce.detail && !ce.detail.cancelled) {
            const raw = ce.detail.uri || ce.detail.path || "";
            const friendly = ce.detail.path || formatStoragePathForDisplay(raw);
            if (raw) {
              get().setDownloadDirectory(raw, null, friendly);
              resolve(raw);
              return;
            }
          }
          resolve(null);
        };

        window.addEventListener("localflux-directory-selected", handleDirectorySelected);
        safBridge.pickDirectory();

        setTimeout(() => {
          window.removeEventListener("localflux-directory-selected", handleDirectorySelected);
        }, 60000);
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
          await get().setDownloadDirectory(selected, null);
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
        await get().setDownloadDirectory(selected, null);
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
