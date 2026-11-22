import { create } from "zustand";
import { isAndroidDownloaderAvailable, safeInvoke, safeListen } from "../utils/ipc";
import { DownloadJob, DownloadRequest } from "../types";
import { useSettingsStore } from "./settingsStore";

const STORAGE_KEY = "localflux_download_store";

interface StoredJobs {
  activeJobs: DownloadJob[];
  history: DownloadJob[];
}

function loadStoredJobs(): StoredJobs {
  if (typeof window === "undefined") {
    return { activeJobs: [], history: [] };
  }
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { activeJobs: [], history: [] };
    const parsed = JSON.parse(raw);
    return {
      activeJobs: Array.isArray(parsed.activeJobs) ? parsed.activeJobs : [],
      history: Array.isArray(parsed.history) ? parsed.history : [],
    };
  } catch (e) {
    console.warn("[downloadStore] Failed to load stored jobs from localStorage:", e);
    return { activeJobs: [], history: [] };
  }
}

function persistJobs(activeJobs: DownloadJob[], history: DownloadJob[]) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ activeJobs, history })
    );
  } catch (e) {
    console.warn("[downloadStore] Failed to save jobs to localStorage:", e);
  }
}

interface DownloadStore {
  activeJobs: DownloadJob[];
  history: DownloadJob[];
  loading: boolean;
  error: string | null;
  initialized: boolean;
  init: () => Promise<void>;
  fetchJobs: () => Promise<void>;
  startDownload: (request: DownloadRequest) => Promise<DownloadJob>;
  enqueueBatch: (requests: DownloadRequest[]) => Promise<void>;
  retryDownload: (jobId: string) => Promise<DownloadJob>;
  cancelDownload: (jobId: string) => Promise<void>;
  clearHistory: (jobId?: string) => Promise<void>;
}

const initialData = loadStoredJobs();

export const useDownloadStore = create<DownloadStore>((set, get) => ({
  activeJobs: initialData.activeJobs,
  history: initialData.history,
  loading: false,
  error: null,
  initialized: false,

  init: async () => {
    if (get().initialized) return;

    try {
      await safeListen<Partial<DownloadJob>>("download-update", (event) => {
        const updated = event.payload;
        if (!updated || !updated.id) return;

        set((state) => {
          // Deeply merge with existing job state so title, author, thumbnail, format are never wiped
          const existingJob =
            state.activeJobs.find((j) => j.id === updated.id) ||
            state.history.find((j) => j.id === updated.id);

          const mergedJob: DownloadJob = existingJob
            ? { ...existingJob, ...updated }
            : (updated as DownloadJob);

          if (mergedJob.status === "completed") {
            mergedJob.progress = 100;
            if (!mergedJob.completed_at) {
              mergedJob.completed_at = new Date().toISOString();
            }
          }

          const isActive =
            mergedJob.status === "queued" ||
            mergedJob.status === "resolving" ||
            mergedJob.status === "downloading" ||
            mergedJob.status === "converting";

          // 1. Update active jobs
          let newActive: DownloadJob[];
          if (isActive) {
            const idx = state.activeJobs.findIndex((j) => j.id === mergedJob.id);
            if (idx >= 0) {
              newActive = [...state.activeJobs];
              newActive[idx] = mergedJob;
            } else {
              newActive = [mergedJob, ...state.activeJobs];
            }
          } else {
            newActive = state.activeJobs.filter((j) => j.id !== mergedJob.id);
          }

          // 2. Update history
          const histIdx = state.history.findIndex((j) => j.id === mergedJob.id);
          let newHistory: DownloadJob[];
          if (histIdx >= 0) {
            newHistory = [...state.history];
            newHistory[histIdx] = mergedJob;
          } else {
            newHistory = [mergedJob, ...state.history];
          }

          persistJobs(newActive, newHistory);

          return {
            activeJobs: newActive,
            history: newHistory,
          };
        });
      });

      set({ initialized: true });
    } catch (e) {
      console.warn("download-update event listener registration warning:", e);
    }

    // Load any fresh state from storage or backend AFTER listener registration
    await get().fetchJobs();
  },

  fetchJobs: async () => {
    set({ loading: true });
    try {
      const [backendActive, backendAll, androidActiveIds] = await Promise.all([
        safeInvoke<DownloadJob[]>("get_active_jobs").catch(() => []),
        safeInvoke<DownloadJob[]>("get_history").catch(() => []),
        isAndroidDownloaderAvailable()
          ? safeInvoke<string[]>("get_active_job_ids").catch(() => [])
          : Promise.resolve(null),
      ]);

      set((state) => {
        // If backend returned results, merge them with stored jobs
        const activeMap = new Map<string, DownloadJob>();
        state.activeJobs.forEach((j) => activeMap.set(j.id, j));
        backendActive.forEach((j) => activeMap.set(j.id, { ...(activeMap.get(j.id) || {}), ...j }));

        const historyMap = new Map<string, DownloadJob>();
        state.history.forEach((j) => historyMap.set(j.id, j));
        backendAll.forEach((j) => historyMap.set(j.id, { ...(historyMap.get(j.id) || {}), ...j }));

        let mergedActive = Array.from(activeMap.values());
        let mergedHistory = Array.from(historyMap.values());

        // Reconcile orphaned Android jobs:
        if (androidActiveIds !== null && Array.isArray(androidActiveIds)) {
          const activeSet = new Set(androidActiveIds);
          const now = Date.now();
          const nextActive: DownloadJob[] = [];

          for (const job of mergedActive) {
            const ageMs = now - new Date(job.created_at || 0).getTime();
            // If the job is in active queue, but Android bridge confirms it is not currently downloading,
            // and it was created >10 seconds ago (allowing bridge startup time):
            if (!activeSet.has(job.id) && ageMs > 10_000) {
              const reconciled: DownloadJob = {
                ...job,
                status: "failed",
                error: job.error || "Download was interrupted or ended unexpectedly",
                completed_at: job.completed_at || new Date().toISOString(),
              };
              const hIdx = mergedHistory.findIndex((h) => h.id === job.id);
              if (hIdx >= 0) {
                mergedHistory[hIdx] = { ...mergedHistory[hIdx], ...reconciled };
              } else {
                mergedHistory.unshift(reconciled);
              }
            } else {
              nextActive.push(job);
            }
          }
          mergedActive = nextActive;
        }

        persistJobs(mergedActive, mergedHistory);

        return {
          activeJobs: mergedActive,
          history: mergedHistory,
          loading: false,
        };
      });
    } catch (e) {
      set({
        error: e instanceof Error ? e.message : "Failed to load jobs",
        loading: false,
      });
    }
  },

  startDownload: async (request: DownloadRequest) => {
    const requestWithPartial: DownloadRequest = {
      ...request,
      keep_partial:
        request.keep_partial !== undefined
          ? request.keep_partial
          : useSettingsStore.getState().settings.keep_partial_on_cancel ?? true,
    };
    const job = await safeInvoke<DownloadJob>("start_download", { request: requestWithPartial });

    // Ensure title, author, thumbnail from request are guaranteed present
    const fullJob: DownloadJob = {
      ...job,
      title: request.title || job.title || "LocalFlux Media",
      author: request.author || job.author,
      thumbnail: request.thumbnail || job.thumbnail,
    };

    set((state) => {
      const newActive = [fullJob, ...state.activeJobs.filter((j) => j.id !== fullJob.id)];
      const newHistory = [fullJob, ...state.history.filter((j) => j.id !== fullJob.id)];
      persistJobs(newActive, newHistory);
      return {
        activeJobs: newActive,
        history: newHistory,
      };
    });

    return fullJob;
  },

  enqueueBatch: async (requests: DownloadRequest[]) => {
    for (const req of requests) {
      try {
        await get().startDownload(req);
        // Throttle slightly between requests to allow smooth queue ingestion
        await new Promise((r) => setTimeout(r, 120));
      } catch (err) {
        console.error("[downloadStore] Failed to enqueue batch job:", err);
      }
    }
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
      title: job.title,
      author: job.author,
      thumbnail: job.thumbnail,
      format: job.requested_format,
      quality: job.quality,
    };
    return await get().startDownload(request);
  },

  cancelDownload: async (jobId: string) => {
    await safeInvoke("cancel_download", { jobId }).catch(() => {});
    set((state) => {
      const target =
        state.activeJobs.find((j) => j.id === jobId) ||
        state.history.find((j) => j.id === jobId);

      const updatedJob: DownloadJob = target
        ? {
            ...target,
            status: "cancelled",
            error: target.output_path ? "Cancelled by user (Partial saved)" : "Cancelled by user",
          }
        : {
            id: jobId,
            source_url: "",
            provider: "unknown",
            title: "Download",
            requested_format: "mp4",
            quality: "best",
            status: "cancelled",
            progress: 0,
            downloaded_bytes: 0,
            total_bytes: 0,
            speed: "0 B/s",
            eta: "--:--",
            created_at: new Date().toISOString(),
            error: "Cancelled by user",
          };

      const newActive = state.activeJobs.filter((j) => j.id !== jobId);
      const histIdx = state.history.findIndex((j) => j.id === jobId);
      let newHistory: DownloadJob[];
      if (histIdx >= 0) {
        newHistory = [...state.history];
        newHistory[histIdx] = updatedJob;
      } else {
        newHistory = [updatedJob, ...state.history];
      }

      persistJobs(newActive, newHistory);
      return {
        activeJobs: newActive,
        history: newHistory,
      };
    });
  },

  clearHistory: async (jobId?: string) => {
    await safeInvoke("clear_history", { jobId }).catch(() => {});
    set((state) => {
      const newHistory = jobId ? state.history.filter((j) => j.id !== jobId) : [];
      persistJobs(state.activeJobs, newHistory);
      return {
        history: newHistory,
      };
    });
  },
}));
