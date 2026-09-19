import { create } from "zustand";
import { invoke } from "@tauri-apps/api/core";
import { AppSettings, SystemInfo } from "../types";

interface SettingsStore {
  settings: AppSettings;
  systemInfo: SystemInfo | null;
  loading: boolean;
  fetchSettings: () => Promise<void>;
  updateSettings: (newSettings: AppSettings) => Promise<void>;
  fetchSystemInfo: () => Promise<void>;
}

export const useSettingsStore = create<SettingsStore>((set) => ({
  settings: {
    download_directory: "",
    max_concurrent_downloads: 1,
    auto_cleanup_temp: true,
  },
  systemInfo: null,
  loading: false,

  fetchSettings: async () => {
    try {
      const settings = await invoke<AppSettings>("get_settings");
      set({ settings });
    } catch (e) {
      console.warn("Failed to fetch settings from Tauri:", e);
    }
  },

  updateSettings: async (newSettings: AppSettings) => {
    await invoke("save_settings", { settings: newSettings });
    set({ settings: newSettings });
  },

  fetchSystemInfo: async () => {
    try {
      const systemInfo = await invoke<SystemInfo>("get_system_info");
      set({ systemInfo });
    } catch (e) {
      console.warn("Failed to fetch system info from Tauri:", e);
    }
  },
}));
