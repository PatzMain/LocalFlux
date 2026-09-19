import { create } from "zustand";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { DownloadJob, DownloadRequest } from "../types";

interface DownloadStore {
  activeJobs: DownloadJob[];
  history: DownloadJob[];
  loading: boolean;
  error: string | null;
  initialized: boolean;
  init: () => Promise<void>;
  fetchJobs: () => Promise<void>;
  startDownload: (request: DownloadRequest) => Promise<DownloadJob>;
  retryDownload: (jobId: string) => Promise<DownloadJob>;
  cancelDownload: (jobId: string) => Promise<void>;
  clearHistory: (jobId?: string) => Promise<void>;
}

export const useDownloadStore = create<DownloadStore>((set, get) => ({
  activeJobs: [],
  history: [],
  loading: false,
  error: null,
  initialized: false,

  init: async () => {
    if (get().initialized) return;
    await get().fetchJobs();

    try {
      await listen<DownloadJob>("download-update", (event) => {
        const updated = event.payload;
        set((state) => {
          const isActive =
            updated.status === "queued" ||
            updated.status === "resolving" ||
            updated.status === "downloading" ||
            updated.status === "converting";

          // Update active jobs
          let newActive: DownloadJob[];
          if (isActive) {
            const idx = state.activeJobs.findIndex((j) => j.id === updated.id);
            if (idx >= 0) {
              newActive = [...state.activeJobs];
              newActive[idx] = updated;
            } else {
              newActive = [updated, ...state.activeJobs];
            }
          } else {
            newActive = state.activeJobs.filter((j) => j.id !== updated.id);
          }

          // Update history
          const histIdx = state.history.findIndex((j) => j.id === updated.id);
          let newHistory: DownloadJob[];
          if (histIdx >= 0) {
            newHistory = [...state.history];
            newHistory[histIdx] = updated;
          } else {
            newHistory = [updated, ...state.history];
          }

          return {
            activeJobs: newActive,
            history: newHistory,
          };
        });
      });
      set({ initialized: true });
    } catch (e) {
      console.warn("Tauri event listener failed (possibly running outside Tauri):", e);
    }
  },

  fetchJobs: async () => {
    set({ loading: true });
    try {
      const [active, all] = await Promise.all([
        invoke<DownloadJob[]>("get_active_jobs").catch(() => []),
        invoke<DownloadJob[]>("get_history").catch(() => []),
      ]);
      set({
        activeJobs: active,
        history: all,
        loading: false,
      });
    } catch (e) {
      set({
        error: e instanceof Error ? e.message : "Failed to load jobs",
        loading: false,
      });
    }
  },

  startDownload: async (request: DownloadRequest) => {
    const job = await invoke<DownloadJob>("start_download", { request });
    set((state) => ({
      activeJobs: [job, ...state.activeJobs.filter((j) => j.id !== job.id)],
      history: [job, ...state.history.filter((j) => j.id !== job.id)],
    }));
    return job;
  },

  retryDownload: async (jobId: string) => {
    const job =
      get().history.find((j) => j.id === jobId) ||
      get().activeJobs.find((j) => j.id === jobId);
    if (!job) {
      throw new Error(`Job ${jobId} not found`);
    }
    const request: DownloadRequest = {
      url: job.source_url,
      provider: job.provider,
      format: job.requested_format,
      quality: job.quality,
    };
    return await get().startDownload(request);
  },

  cancelDownload: async (jobId: string) => {
    await invoke("cancel_download", { jobId });
    set((state) => ({
      activeJobs: state.activeJobs.filter((j) => j.id !== jobId),
      history: state.history.map((j) =>
        j.id === jobId ? { ...j, status: "cancelled", error: "Cancelled by user" } : j
      ),
    }));
  },

  clearHistory: async (jobId?: string) => {
    await invoke("clear_history", { jobId });
    set((state) => ({
      history: jobId ? state.history.filter((j) => j.id !== jobId) : [],
    }));
  },
}));

