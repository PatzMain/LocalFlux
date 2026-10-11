import { create } from "zustand";
import { hasDurableAndroidQueue, isAndroidDownloaderAvailable, newDownloadId, safeInvoke, safeListen } from "../utils/ipc";
import { DownloadJob, DownloadRequest } from "../types";
import { useSettingsStore } from "./settingsStore";

const STORAGE_KEY = "localflux_download_store";
const PENDING_KEY = "localflux_pending_admission";
let pendingBatch: { signature: string; requests: DownloadRequest[] } | null = null;
let unlistenDownloads: (() => void) | undefined;
let unlistenQueue: (() => void) | undefined;

const isActive = (job: DownloadJob) => ["queued", "resolving", "downloading", "converting"].includes(job.status);
const latest = (current: DownloadJob | undefined, incoming: DownloadJob): DownloadJob =>
  current && (current._revision ?? -1) > (incoming._revision ?? -1) ? current : { ...current, ...incoming };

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
  if (hasDurableAndroidQueue()) return;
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
  needsResume: boolean;
  init: () => Promise<void>;
  fetchJobs: () => Promise<void>;
  startDownload: (request: DownloadRequest) => Promise<DownloadJob>;
  enqueueBatch: (requests: DownloadRequest[]) => Promise<void>;
  retryDownload: (jobId: string) => Promise<DownloadJob>;
  cancelDownload: (jobId: string) => Promise<void>;
  clearHistory: (jobId?: string) => Promise<void>;
  resumeDownloads: () => Promise<void>;
}

const initialData = loadStoredJobs();

export const useDownloadStore = create<DownloadStore>((set, get) => ({
  activeJobs: initialData.activeJobs,
  history: initialData.history,
  loading: false,
  error: null,
  initialized: false,
  needsResume: false,

  init: async () => {
    if (get().initialized) return;
    set({ initialized: true });

    try {
      unlistenDownloads?.();
      unlistenQueue?.();
      unlistenDownloads = await safeListen<Partial<DownloadJob>>("download-update", (event) => {
        const updated = event.payload;
        if (!updated || !updated.id) return;

        set((state) => {
          // Deeply merge with existing job state so title, author, thumbnail, format are never wiped
          const existingJob =
            state.activeJobs.find((j) => j.id === updated.id) ||
            state.history.find((j) => j.id === updated.id);

          const mergedJob: DownloadJob = latest(existingJob, updated as DownloadJob);

          if (mergedJob.status === "completed") {
            mergedJob.progress = 100;
            if (!mergedJob.completed_at) {
              mergedJob.completed_at = new Date().toISOString();
            }
          }

          const isActiveJob =
            mergedJob.status === "queued" ||
            mergedJob.status === "resolving" ||
            mergedJob.status === "downloading" ||
            mergedJob.status === "converting";

          // 1. Update active jobs
          let newActive: DownloadJob[];
          if (isActiveJob) {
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

          if (hasDurableAndroidQueue()) newHistory = newHistory.filter((job) => !isActive(job));

          persistJobs(newActive, newHistory);

          return {
            activeJobs: newActive,
            history: newHistory,
          };
        });
      });

      if (hasDurableAndroidQueue()) {
        unlistenQueue = await safeListen<{ needs_resume: boolean; error?: string | null }>("download-queue-state", ({ payload }) => {
          set({ needsResume: payload.needs_resume, error: payload.error ?? null });
        });
        const legacy = loadStoredJobs();
        const jobs = Array.from(new Map([...legacy.history, ...legacy.activeJobs].map((job) => [job.id, job])).values());
        await safeInvoke("migrate_downloads", { jobs });
        localStorage.removeItem(STORAGE_KEY);
        const pending = localStorage.getItem(PENDING_KEY);
        if (pending) {
          pendingBatch = JSON.parse(pending);
          await safeInvoke("enqueue_batch", { requests: pendingBatch!.requests, start: false });
          localStorage.removeItem(PENDING_KEY);
          pendingBatch = null;
        }
      }

      set({ initialized: true });
    } catch (e) {
      set({ initialized: false, error: e instanceof Error ? e.message : "Unable to restore download queue" });
    }

    // Load any fresh state from storage or backend AFTER listener registration
    await get().fetchJobs();
  },

  fetchJobs: async () => {
    set({ loading: true });
    try {
      if (hasDurableAndroidQueue()) {
        const snapshot = await safeInvoke<{ jobs: DownloadJob[]; needs_resume: boolean; error?: string | null }>("get_queue_snapshot");
        set((state) => {
          const existing = new Map([...state.activeJobs, ...state.history].map((job) => [job.id, job]));
          const jobs = snapshot.jobs.map((job) => latest(existing.get(job.id), job));
          return {
            activeJobs: jobs.filter(isActive), history: jobs.filter((job) => !isActive(job)),
            needsResume: snapshot.needs_resume, error: snapshot.error ?? null, loading: false,
          };
        });
        return;
      }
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
    if (hasDurableAndroidQueue()) {
      await get().enqueueBatch([request]);
      const saved = [...get().activeJobs, ...get().history].find((job) => job.id === request.id);
      if (!saved) throw new Error("Saved download was not returned by Android");
      return saved;
    }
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
    if (hasDurableAndroidQueue()) {
      if (!requests.length) return;
      // One small journal write protects admission itself; ongoing queue/progress lives in SQLite.
      const signature = JSON.stringify(requests.map(({ id: _id, ...request }) => request));
      if (!pendingBatch || pendingBatch.signature !== signature) {
        if (pendingBatch) throw new Error("A previous batch needs recovery. Reopen Downloads before adding another batch.");
        pendingBatch = { signature, requests: requests.map((request) => ({
          ...request, id: request.id || newDownloadId(),
          keep_partial: request.keep_partial ?? useSettingsStore.getState().settings.keep_partial_on_cancel ?? true,
        })) };
      }
      requests.forEach((request, index) => { request.id = pendingBatch!.requests[index].id; });
      try { localStorage.setItem(PENDING_KEY, JSON.stringify(pendingBatch)); } catch {
        // Native admission remains atomic even if the optional WebView journal is full.
      }
      const jobs = await safeInvoke<DownloadJob[]>("enqueue_batch", { requests: pendingBatch.requests });
      set((state) => {
        const map = new Map([...state.activeJobs, ...state.history].map((job) => [job.id, job]));
        jobs.forEach((job) => map.set(job.id, latest(map.get(job.id), job)));
        const all = Array.from(map.values());
        return { activeJobs: all.filter(isActive), history: all.filter((job) => !isActive(job)), error: null };
      });
      pendingBatch = null;
      try { localStorage.removeItem(PENDING_KEY); } catch { /* Native queue is already committed. */ }
      await get().fetchJobs();
      return;
    }
    for (const req of requests) {
        await get().startDownload(req);
        // Throttle slightly between requests to allow smooth queue ingestion
        await new Promise((r) => setTimeout(r, 120));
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
      album: job.album,
      output_dir: job.output_dir || useSettingsStore.getState().settings.download_directory,
      keep_partial: job.keep_partial,
      format: job.requested_format,
      quality: job.quality,
    };
    return await get().startDownload(request);
  },

  cancelDownload: async (jobId: string) => {
    if (hasDurableAndroidQueue()) {
      await safeInvoke("cancel_download", { jobId });
      await get().fetchJobs();
      return;
    }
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
    if (hasDurableAndroidQueue()) {
      await safeInvoke("clear_history", { jobId });
      await get().fetchJobs();
      return;
    }
    await safeInvoke("clear_history", { jobId }).catch(() => {});
    set((state) => {
      const newHistory = jobId ? state.history.filter((j) => j.id !== jobId) : [];
      persistJobs(state.activeJobs, newHistory);
      return {
        history: newHistory,
      };
    });
  },

  resumeDownloads: async () => {
    try {
      await safeInvoke("resume_downloads", { output_dir: useSettingsStore.getState().settings.download_directory });
      await get().fetchJobs();
      set({ error: null });
    } catch (error) {
      set({ error: error instanceof Error ? error.message : "Unable to resume downloads" });
    }
  },
}));
