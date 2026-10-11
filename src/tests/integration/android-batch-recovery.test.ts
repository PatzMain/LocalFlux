import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DownloadJob, DownloadRequest } from "../../types";

describe("Durable Android batch admission and recovery", () => {
  let jobs: Map<string, DownloadJob>;
  let win: EventTarget & Record<string, any>;
  let storage: Storage;
  let needsResume: boolean;
  let failure: string | null;
  let dropAdmissionReply: boolean;
  let requestsSeen: Array<{ operation: string; args: any }>;
  let store: typeof import("../../stores/downloadStore").useDownloadStore;

  const batch = (count: number): DownloadRequest[] => Array.from({ length: count }, (_, index) => ({
    url: `https://open.spotify.com/track/track${index}`, provider: "spotify", title: `Song ${index}`,
    author: "Artist", album: "Album", format: "mp3", quality: "best",
    output_dir: "content://music/folder", keep_partial: false,
  }));

  beforeEach(async () => {
    vi.resetModules();
    jobs = new Map();
    requestsSeen = [];
    needsResume = false;
    failure = null;
    dropAdmissionReply = false;
    const values = new Map<string, string>();
    storage = {
      getItem: vi.fn((key) => values.get(key) ?? null),
      setItem: vi.fn((key, value) => { values.set(key, value); }),
      removeItem: vi.fn((key) => { values.delete(key); }),
      clear: vi.fn(() => values.clear()), key: vi.fn(), length: 0,
    };
    win = Object.assign(new EventTarget(), { DownloaderBridge: { request: vi.fn() } });
    vi.stubGlobal("window", win);
    vi.stubGlobal("localStorage", storage);
    if (typeof CustomEvent === "undefined") vi.stubGlobal("CustomEvent", class<T> extends Event {
      detail: T;
      constructor(type: string, options: { detail: T }) { super(type); this.detail = options.detail; }
    });
    win.DownloaderBridge.request.mockImplementation((id: string, operation: string, argumentsJson: string) => {
      const args = JSON.parse(argumentsJson);
      requestsSeen.push({ operation, args });
      queueMicrotask(() => {
        if (failure === operation) {
          win.__onAndroidQueueReply({ id, error: "Storage is full" });
          return;
        }
        let result: any = true;
        if (operation === "enqueue_batch") {
          result = args.requests.map((request: DownloadRequest & { id: string }) => {
            if (!jobs.has(request.id)) jobs.set(request.id, {
              ...request, id: request.id, source_url: request.url, title: request.title!,
              requested_format: request.format, status: "queued", progress: 0, _revision: 0,
              downloaded_bytes: 0, total_bytes: 0, speed: "0 B/s", eta: "--:--", created_at: new Date().toISOString(),
            });
            return jobs.get(request.id);
          });
          if (dropAdmissionReply) return;
        }
        if (operation === "migrate_downloads") {
          for (const job of args.jobs) if (!jobs.has(job.id)) jobs.set(job.id, job);
        }
        if (operation === "get_queue_snapshot" || operation === "migrate_downloads") {
          result = { jobs: [...jobs.values()], needs_resume: needsResume };
        }
        if (operation === "resume_downloads") needsResume = false;
        if (operation === "cancel_download") {
          const job = jobs.get(args.jobId)!;
          jobs.set(job.id, { ...job, status: "cancelled", _revision: (job._revision ?? 0) + 1 });
        }
        win.__onAndroidQueueReply({ id, result });
      });
    });
    store = (await import("../../stores/downloadStore")).useDownloadStore;
    await store.getState().init();
  });

  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

  it.each([51, 100, 500])("admits %i songs in one bridge transaction with complete requests", async (count) => {
    await store.getState().enqueueBatch(batch(count));
    const admissions = requestsSeen.filter((request) => request.operation === "enqueue_batch");
    expect(admissions).toHaveLength(1);
    expect(admissions[0].args.requests).toHaveLength(count);
    expect(new Set(admissions[0].args.requests.map((request: DownloadRequest) => request.id)).size).toBe(count);
    expect(admissions[0].args.requests[0]).toMatchObject({ album: "Album", keep_partial: false, output_dir: "content://music/folder" });
    expect(store.getState().activeJobs).toHaveLength(count);
    expect(store.getState().history).toHaveLength(0);
    expect(requestsSeen.some((request) => request.operation === "start_download")).toBe(false);
  });

  it("surfaces admission failure and reuses the original IDs when retried", async () => {
    const tracks = batch(100);
    failure = "enqueue_batch";
    await expect(store.getState().enqueueBatch(tracks)).rejects.toThrow("Storage is full");
    expect(store.getState().activeJobs).toHaveLength(0);
    const first = requestsSeen.find((request) => request.operation === "enqueue_batch")!;
    failure = null;
    await store.getState().enqueueBatch(tracks);
    const last = requestsSeen.filter((request) => request.operation === "enqueue_batch").at(-1)!;
    expect(last.args.requests.map((request: DownloadRequest) => request.id)).toEqual(first.args.requests.map((request: DownloadRequest) => request.id));
    expect(jobs.size).toBe(100);
  });

  it("recovers a committed batch whose acknowledgment was lost, without starting it on reopen", async () => {
    vi.useFakeTimers();
    dropAdmissionReply = true;
    const admission = store.getState().enqueueBatch(batch(100));
    const rejected = expect(admission).rejects.toThrow("did not respond");
    await vi.advanceTimersByTimeAsync(30_000);
    await rejected;
    expect(jobs.size).toBe(100);
    expect(storage.getItem("localflux_pending_admission")).toBeTruthy();
    dropAdmissionReply = false;
    needsResume = true;
    vi.resetModules();
    store = (await import("../../stores/downloadStore")).useDownloadStore;
    await store.getState().init();
    expect(store.getState().activeJobs).toHaveLength(100);
    expect(store.getState().needsResume).toBe(true);
    expect(jobs.size).toBe(100);
    expect(requestsSeen.filter((request) => request.operation === "enqueue_batch").at(-1)!.args.start).toBe(false);
    expect(storage.getItem("localflux_pending_admission")).toBeNull();
  });

  it("loads unfinished native jobs after reopening without marking them as failed", async () => {
    const tracks = batch(51);
    await store.getState().enqueueBatch(tracks);
    const first = jobs.get(tracks[0].id!)!;
    jobs.set(first.id, { ...first, status: "completed", output_path: "content://music/completed", _revision: 1 });
    needsResume = true;
    store.setState({ activeJobs: [], history: [] });
    await store.getState().fetchJobs();
    expect(store.getState().activeJobs).toHaveLength(50);
    expect(store.getState().history[0].output_path).toBe("content://music/completed");
    expect(store.getState().needsResume).toBe(true);
    await store.getState().resumeDownloads();
    expect(store.getState().needsResume).toBe(false);
  });

  it("preserves terminal events against stale admission/snapshot responses and avoids progress storage writes", async () => {
    const tracks = batch(100);
    await store.getState().enqueueBatch(tracks);
    vi.mocked(storage.setItem).mockClear();
    const job = jobs.get(tracks[0].id!)!;
    win.__onAndroidDownloadUpdate({ ...job, status: "completed", progress: 100, _revision: 2 });
    await store.getState().fetchJobs(); // simulated native snapshot still contains revision zero
    win.__onAndroidDownloadUpdate({ ...job, status: "downloading", progress: 30, _revision: 1 });
    expect(store.getState().activeJobs).toHaveLength(99);
    expect(store.getState().history[0].status).toBe("completed");
    expect(storage.setItem).not.toHaveBeenCalled();
  });

  it("retains queued songs when cancellation is rejected by native storage", async () => {
    const tracks = batch(51);
    await store.getState().enqueueBatch(tracks);
    failure = "cancel_download";
    await expect(store.getState().cancelDownload(tracks[0].id!)).rejects.toThrow("Storage is full");
    expect(store.getState().activeJobs).toHaveLength(51);
  });

  it("retries a failed song with its original destination, album, and cancellation setting", async () => {
    const tracks = batch(1);
    await store.getState().enqueueBatch(tracks);
    const failed = { ...jobs.get(tracks[0].id!)!, status: "failed" as const, _revision: 1 };
    jobs.set(failed.id, failed);
    await store.getState().fetchJobs();
    await store.getState().retryDownload(failed.id);
    const request = requestsSeen.filter((entry) => entry.operation === "enqueue_batch").at(-1)!.args.requests[0];
    expect(request).toMatchObject({ album: "Album", output_dir: "content://music/folder", keep_partial: false });
    expect(request.id).not.toBe(failed.id);
  });
});
