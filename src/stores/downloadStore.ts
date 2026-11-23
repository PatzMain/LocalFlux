import { create } from "zustand";
import { isAndroidDownloaderAvailable, safeInvoke, safeListen } from "../utils/ipc";
import { DownloadJob, DownloadRequest } from "../types";
import { useSettingsStore } from "./settingsStore";

const STORAGE_KEY = "localflux_download_store";
export const MAX_HISTORY_ITEMS = 200;
const PERSIST_DEBOUNCE_MS = 800;

interface StoredJobs {
  activeJobs: DownloadJob[];
  history: DownloadJob[];
}

function capHistory(history: DownloadJob[]): DownloadJob[] {
  return history.length > MAX_HISTORY_ITEMS ? history.slice(0, MAX_HISTORY_ITEMS) : history;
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
      history: Array.isArray(parsed.history) ? capHistory(parsed.history) : [],
    };
  } catch (e) {
    console.warn("[downloadStore] Failed to load stored jobs from localStorage:", e);
    return { activeJobs: [], history: [] };
  }
}

let persistTimer: ReturnType<typeof setTimeout> | null = null;
let pendingPersistState: { activeJobs: DownloadJob[]; history: DownloadJob[] } | null = null;

function flushPersistNow(activeJobs: DownloadJob[], history: DownloadJob[]) {
  if (persistTimer) {
    clearTimeout(persistTimer);
    persistTimer = null;
  }
  pendingPersistState = null;
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ activeJobs, history: capHistory(history) })
    );
  } catch (e) {
    console.warn("[downloadStore] Failed to save jobs to localStorage:", e);
  }
}

function persistJobs(activeJobs: DownloadJob[], history: DownloadJob[], immediate = false) {
  if (typeof window === "undefined") return;
  if (immediate) {
    flushPersistNow(activeJobs, history);
    return;
  }
  pendingPersistState = { activeJobs, history };
  if (!persistTimer) {
    persistTimer = setTimeout(() => {
      const snapshot = pendingPersistState;
      persistTimer = null;
      pendingPersistState = null;
      if (snapshot) {
        flushPersistNow(snapshot.activeJobs, snapshot.history);
      }
    }, PERSIST_DEBOUNCE_MS);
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
  retryFailed: () => Promise<number>;
  cancelDownload: (jobId: string) => Promise<void>;
  cancelAllDownloads: () => Promise<void>;
  emergencyCleanup: () => Promise<void>;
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
            ? {
                ...existingJob,
                ...updated,
                title: updated.title || existingJob.title,
                author: updated.author ?? existingJob.author,
                thumbnail: updated.thumbnail ?? existingJob.thumbnail,
              }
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

          // 2. Update history (capped to keep RAM & localStorage lean)
          const histIdx = state.history.findIndex((j) => j.id === mergedJob.id);
          let newHistory: DownloadJob[];
          if (histIdx >= 0) {
            newHistory = [...state.history];
            newHistory[histIdx] = mergedJob;
          } else {
            newHistory = capHistory([mergedJob, ...state.history]);
          }

          // Flush immediately on terminal state transitions; debounce rapid downloading progress ticks
          const statusChanged = existingJob?.status !== mergedJob.status;
          persistJobs(newActive, newHistory, !isActive || statusChanged);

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
        const activeMap = new Map<string, DownloadJob>();
        state.activeJobs.forEach((j) => activeMap.set(j.id, j));
        backendActive.forEach((j) => activeMap.set(j.id, { ...(activeMap.get(j.id) || {}), ...j }));

        const historyMap = new Map<string, DownloadJob>();
        state.history.forEach((j) => historyMap.set(j.id, j));
        backendAll.forEach((j) => historyMap.set(j.id, { ...(historyMap.get(j.id) || {}), ...j }));

        let mergedActive = Array.from(activeMap.values());
        let mergedHistory = capHistory(Array.from(historyMap.values()));

        // Reconcile orphaned Android jobs after app kill/restart
        if (androidActiveIds !== null && Array.isArray(androidActiveIds)) {
          const activeSet = new Set(androidActiveIds);
          const now = Date.now();
          const nextActive: DownloadJob[] = [];

          for (const job of mergedActive) {
            const ageMs = now - new Date(job.created_at || 0).getTime();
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
          mergedHistory = capHistory(mergedHistory);
        }

        persistJobs(mergedActive, mergedHistory, true);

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
    const settings = useSettingsStore.getState().settings;
    const requestWithDefaults: DownloadRequest = {
      ...request,
      output_dir: request.output_dir ?? settings.download_directory ?? undefined,
      keep_partial:
        request.keep_partial !== undefined
          ? request.keep_partial
          : settings.keep_partial_on_cancel ?? true,
    };
    const job = await safeInvoke<DownloadJob>("start_download", { request: requestWithDefaults });

    const fullJob: DownloadJob = {
      ...job,
      title: request.title || job.title || "LocalFlux Media",
      author: request.author || job.author,
      thumbnail: request.thumbnail || job.thumbnail,
    };

    set((state) => {
      const newActive = [fullJob, ...state.activeJobs.filter((j) => j.id !== fullJob.id)];
      const newHistory = capHistory([fullJob, ...state.history.filter((j) => j.id !== fullJob.id)]);
      persistJobs(newActive, newHistory, true);
      return {
        activeJobs: newActive,
        history: newHistory,
      };
    });

    return fullJob;
  },

  enqueueBatch: async (requests: DownloadRequest[]) => {
    const settings = useSettingsStore.getState().settings;
    const keepPartialDefault = settings.keep_partial_on_cancel ?? true;
    const defaultOutputDir = settings.download_directory || undefined;
    const addedJobs: DownloadJob[] = [];

    for (let i = 0; i < requests.length; i++) {
      const req = requests[i];
      try {
        const enriched: DownloadRequest = {
          ...req,
          output_dir: req.output_dir ?? defaultOutputDir,
          keep_partial: req.keep_partial !== undefined ? req.keep_partial : keepPartialDefault,
        };
        const job = await safeInvoke<DownloadJob>("start_download", { request: enriched });
        addedJobs.push({
          ...job,
          title: req.title || job.title || "LocalFlux Media",
          author: req.author || job.author,
          thumbnail: req.thumbnail || job.thumbnail,
        });
        // Yield briefly every 10 jobs to keep UI frame rate silky during 100+ song playlists
        if ((i + 1) % 10 === 0) {
          await new Promise((r) => setTimeout(r, 15));
        }
      } catch (err) {
        console.error("[downloadStore] Failed to enqueue batch job:", err);
      }
    }

    if (addedJobs.length > 0) {
      set((state) => {
        const existingActiveById = new Map(state.activeJobs.map((j) => [j.id, j]));
        const existingHistoryById = new Map(state.history.map((j) => [j.id, j]));
        const addedIds = new Set(addedJobs.map((j) => j.id));
        const orderedAdded = [...addedJobs].reverse();

        const isTerminal = (status: DownloadJob["status"]) =>
          status === "completed" || status === "failed" || status === "cancelled";

        // Merge with any live progress or terminal updates that already arrived while enqueuing
        const mergedAddedForActive: DownloadJob[] = [];
        const mergedAddedForHistory: DownloadJob[] = [];

        for (const job of orderedAdded) {
          const live = existingActiveById.get(job.id) || existingHistoryById.get(job.id);
          const merged: DownloadJob = live
            ? {
                ...job,
                ...live,
                title: live.title || job.title,
                author: live.author ?? job.author,
                thumbnail: live.thumbnail ?? job.thumbnail,
              }
            : job;

          mergedAddedForHistory.push(merged);
          if (!isTerminal(merged.status)) {
            mergedAddedForActive.push(merged);
          }
        }

        const newActive = [
          ...mergedAddedForActive,
          ...state.activeJobs.filter((j) => !addedIds.has(j.id)),
        ];
        const newHistory = capHistory([
          ...mergedAddedForHistory,
          ...state.history.filter((j) => !addedIds.has(j.id)),
        ]);
        persistJobs(newActive, newHistory, true);
        return {
          activeJobs: newActive,
          history: newHistory,
        };
      });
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

  retryFailed: async () => {
    const failedJobs = get().history.filter((j) => j.status === "failed" && j.source_url);
    if (failedJobs.length === 0) return 0;
    const requests: DownloadRequest[] = failedJobs.map((job) => ({
      url: job.source_url,
      provider: job.provider,
      title: job.title,
      author: job.author,
      thumbnail: job.thumbnail,
      format: job.requested_format,
      quality: job.quality,
    }));
    await get().enqueueBatch(requests);
    return requests.length;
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
        newHistory = capHistory([updatedJob, ...state.history]);
      }

      persistJobs(newActive, newHistory, true);
      return {
        activeJobs: newActive,
        history: newHistory,
      };
    });
  },

  cancelAllDownloads: async () => {
    const active = get().activeJobs;
    if (active.length === 0) return;

    const cancelledViaBatch = await safeInvoke<boolean>("cancel_all_downloads").catch(() => false);
    if (!cancelledViaBatch) {
      await Promise.all(
        active.map((j) => safeInvoke("cancel_download", { jobId: j.id }).catch(() => {}))
      );
    }

    set((state) => {
      const activeIds = new Set(state.activeJobs.map((j) => j.id));
      const newHistory = state.history.map((h) =>
        activeIds.has(h.id)
          ? { ...h, status: "cancelled" as const, error: "Cancelled by user" }
          : h
      );
      persistJobs([], newHistory, true);
      return {
        activeJobs: [],
        history: newHistory,
      };
    });
  },

  emergencyCleanup: async () => {
    await safeInvoke("emergency_cleanup").catch(() => {});
    set((state) => {
      const activeIds = new Set(state.activeJobs.map((j) => j.id));
      const newHistory = state.history.map((h) =>
        activeIds.has(h.id)
          ? { ...h, status: "cancelled" as const, error: "Terminated by emergency cleanup" }
          : h
      );
      persistJobs([], newHistory, true);
      return {
        activeJobs: [],
        history: newHistory,
      };
    });
  },

  clearHistory: async (jobId?: string) => {
    await safeInvoke("clear_history", { jobId }).catch(() => {});
    set((state) => {
      const newHistory = jobId ? state.history.filter((j) => j.id !== jobId) : [];
      persistJobs(state.activeJobs, newHistory, true);
      return {
        history: newHistory,
      };
    });
  },
}));
