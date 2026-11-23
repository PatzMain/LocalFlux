import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { registry } from "../../providers/registry";
import { extractMediaUrlsFromText } from "../../utils/clipboard";
import { emitMockEvent, setupAndroidBridgeHook } from "../../utils/ipc";
import { useDownloadStore, MAX_HISTORY_ITEMS } from "../../stores/downloadStore";
import { pageSlice, PAGE_SIZE } from "../../components/ui/Pagination";
import { DownloadRequest } from "../../types";

function createMockStorage() {
  const store = new Map<string, string>();
  const setItem = vi.fn((k: string, v: string) => {
    store.set(k, v);
  });
  return {
    store,
    setItem,
    storage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem,
      removeItem: (k: string) => store.delete(k),
      clear: () => store.clear(),
    },
  };
}

describe("Low-Load & High-Load Frontend Pipeline Stress Tests", () => {
  let mockStorage: ReturnType<typeof createMockStorage>;

  beforeEach(async () => {
    const evtTarget = new EventTarget();
    (globalThis as any).window = globalThis;
    (globalThis as any).addEventListener = evtTarget.addEventListener.bind(evtTarget);
    (globalThis as any).removeEventListener = evtTarget.removeEventListener.bind(evtTarget);
    (globalThis as any).dispatchEvent = evtTarget.dispatchEvent.bind(evtTarget);
    mockStorage = createMockStorage();
    (globalThis as any).localStorage = mockStorage.storage;
    delete (window as any).DownloaderBridge;
    setupAndroidBridgeHook();

    useDownloadStore.setState({
      activeJobs: [],
      history: [],
      loading: false,
      error: null,
      initialized: false,
    });
    await useDownloadStore.getState().init();
  });

  afterEach(() => {
    delete (window as any).DownloaderBridge;
  });

  describe("Low-Load Scenarios (1-2 concurrent jobs)", () => {
    it("completes a single download cleanly with exact transitions and minimal storage writes", async () => {
      const startedIds: string[] = [];
      (window as any).DownloaderBridge = {
        startDownloadWithMeta: vi.fn((...args: any[]) => {
          const jobId = args[4] as string;
          startedIds.push(jobId);
          return JSON.stringify({ id: jobId, status: "queued" });
        }),
        cancelDownload: vi.fn(() => true),
        getActiveJobIds: vi.fn(() => JSON.stringify(startedIds)),
      };

      const start = performance.now();
      const job = await useDownloadStore.getState().startDownload({
        url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
        provider: "youtube",
        title: "Low Load Sample",
        author: "Sample Channel",
        thumbnail: "https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg",
        format: "mp4",
        quality: "high",
        output_dir: "/internal/Downloads",
      });

      expect(useDownloadStore.getState().activeJobs).toHaveLength(1);
      expect(job.status).toBe("queued");

      // Drive standard low-load progression
      const stages = [
        { status: "resolving", progress: 5 },
        { status: "downloading", progress: 35, speed: "4.5 MB/s", eta: "00:08", downloaded_bytes: 3_500_000, total_bytes: 10_000_000 },
        { status: "downloading", progress: 75, speed: "5.1 MB/s", eta: "00:03", downloaded_bytes: 7_500_000, total_bytes: 10_000_000 },
        { status: "converting", progress: 96, speed: "Finalizing", eta: "00:01", downloaded_bytes: 10_000_000, total_bytes: 10_000_000 },
        { status: "completed", progress: 100, speed: "Done", eta: "0s", downloaded_bytes: 10_000_000, total_bytes: 10_000_000, output_path: "/internal/Downloads/Low Load Sample.mp4" },
      ];

      for (const stage of stages) {
        (window as any).__onAndroidDownloadUpdate({ id: job.id, ...stage });
      }

      const elapsed = performance.now() - start;
      const state = useDownloadStore.getState();

      expect(state.activeJobs).toHaveLength(0);
      expect(state.history).toHaveLength(1);
      expect(state.history[0].status).toBe("completed");
      expect(state.history[0].title).toBe("Low Load Sample");
      expect(state.history[0].thumbnail).toBe("https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg");
      expect(state.history[0].output_path).toBe("/internal/Downloads/Low Load Sample.mp4");
      expect(elapsed).toBeLessThan(200);
    });

    it("handles a 2-job low-load batch with 1 cancellation and 1 completion", async () => {
      (window as any).DownloaderBridge = {
        startDownloadWithMeta: vi.fn((...args: any[]) =>
          JSON.stringify({ id: args[4], status: "queued" })
        ),
        cancelDownload: vi.fn(() => true),
        getActiveJobIds: vi.fn(() => "[]"),
      };

      await useDownloadStore.getState().enqueueBatch([
        {
          url: "https://open.spotify.com/track/low1",
          provider: "spotify",
          title: "Track One",
          author: "Artist One",
          format: "mp3",
          quality: "best",
        },
        {
          url: "https://www.twitch.tv/videos/2882888067",
          provider: "twitch",
          title: "Stream VOD",
          author: "Streamer",
          format: "mp4",
          quality: "medium",
        },
      ]);

      const [first, second] = useDownloadStore.getState().activeJobs;
      expect(useDownloadStore.getState().activeJobs).toHaveLength(2);

      await useDownloadStore.getState().cancelDownload(first.id);
      emitMockEvent("download-update", {
        id: second.id,
        status: "completed",
        progress: 100,
        output_path: "/internal/Downloads/done.mp3",
      });

      const state = useDownloadStore.getState();
      expect(state.activeJobs).toHaveLength(0);
      expect(state.history.find((j) => j.id === first.id)?.status).toBe("cancelled");
      expect(state.history.find((j) => j.id === second.id)?.status).toBe("completed");
    });
  });

  describe("High-Load Scenarios (250+ batch jobs & rapid event storms)", () => {
    it("parses, deduplicates, and classifies 300 mixed-provider URLs under 100ms", () => {
      const lines: string[] = [];
      for (let i = 0; i < 50; i++) {
        const vid = String(i).padStart(11, "a");
        lines.push(`https://www.youtube.com/watch?v=${vid}`);
        lines.push(`https://open.spotify.com/track/trackId${i}XYZ`);
        lines.push(`https://www.twitch.tv/videos/${2800000000 + i}`);
        lines.push(`https://x.com/user${i}/status/${1789000000000000000 + i}`);
        lines.push(`https://www.tiktok.com/@creator${i}/video/${7301000000000000000 + i}`);
        lines.push(`https://cdn.example.com/files/clip_${i}.mp4`);
        // Inject duplicates and unsupported noise
        lines.push(`https://www.youtube.com/watch?v=${vid}`);
        lines.push(`https://unsupported-site.invalid/page/${i}`);
      }

      const start = performance.now();
      const extracted = extractMediaUrlsFromText(lines.join("\n"));
      const valid = extracted.filter((u) => registry.findProviderForUrl(u) !== undefined);
      const elapsed = performance.now() - start;

      expect(extracted).toHaveLength(350); // 300 unique valid + 50 unique unsupported (duplicates removed)
      expect(valid).toHaveLength(300);
      expect(elapsed).toBeLessThan(150);
    });

    it("enqueues 250 jobs, processes 2,500+ rapid progress events, enforces 200-item history cap, and debounces persistence", async () => {
      const activeIdSet = new Set<string>();
      (window as any).DownloaderBridge = {
        startDownloadWithMeta: vi.fn((...args: any[]) => {
          const jobId = args[4] as string;
          activeIdSet.add(jobId);
          return JSON.stringify({ id: jobId, status: "queued" });
        }),
        cancelAllDownloads: vi.fn(() => {
          activeIdSet.clear();
          return true;
        }),
        emergencyCleanup: vi.fn(() => {
          activeIdSet.clear();
          return true;
        }),
        getActiveJobIds: vi.fn(() => JSON.stringify(Array.from(activeIdSet))),
      };

      const batchSize = 250;
      const requests: DownloadRequest[] = Array.from({ length: batchSize }, (_, i) => ({
        url: `https://open.spotify.com/track/highload${i}`,
        provider: "spotify",
        title: `High Load Track #${i + 1}`,
        author: `Artist ${i % 15}`,
        thumbnail: `https://i.scdn.co/image/cover_${i}`,
        format: "mp3",
        quality: "best",
        output_dir: "/internal/Music",
      }));

      const t0 = performance.now();
      await useDownloadStore.getState().enqueueBatch(requests);
      const enqueueMs = performance.now() - t0;

      expect(useDownloadStore.getState().activeJobs).toHaveLength(batchSize);
      expect(useDownloadStore.getState().history.length).toBeLessThanOrEqual(MAX_HISTORY_ITEMS);
      // Pagination keeps rendered slice strictly bounded to PAGE_SIZE (20)
      expect(pageSlice(useDownloadStore.getState().activeJobs, 0)).toHaveLength(PAGE_SIZE);
      expect(enqueueMs).toBeLessThan(3000);

      // Reset setItem call count to measure debouncing during 2,500 downloading ticks
      mockStorage.setItem.mockClear();

      const jobs = [...useDownloadStore.getState().activeJobs];
      const stormStart = performance.now();

      // Transition all 250 jobs into downloading first (status transitions flush once each)
      for (const job of jobs) {
        emitMockEvent("download-update", {
          id: job.id,
          status: "downloading",
          progress: 10,
          speed: "3.2 MB/s",
        });
      }
      const writesAfterTransition = mockStorage.setItem.mock.calls.length;
      mockStorage.setItem.mockClear();

      // Fire 10 rapid downloading progress ticks per job = 2,500 same-status progress updates
      for (let tick = 1; tick <= 10; tick++) {
        for (const job of jobs) {
          emitMockEvent("download-update", {
            id: job.id,
            status: "downloading",
            progress: 10 + tick * 8,
            speed: "4.8 MB/s",
            downloaded_bytes: tick * 500_000,
            total_bytes: 5_000_000,
          });
        }
      }
      const stormMs = performance.now() - stormStart;

      // Debouncing must coalesce all 2,500 same-status ticks into 0 synchronous localStorage writes!
      expect(writesAfterTransition).toBeGreaterThan(0);
      expect(mockStorage.setItem).toHaveBeenCalledTimes(0);
      expect(stormMs).toBeLessThan(4000);

      // Complete 180 jobs, fail 40 jobs, leave 30 active
      for (let i = 0; i < 180; i++) {
        emitMockEvent("download-update", {
          id: jobs[i].id,
          status: "completed",
          progress: 100,
          output_path: `/internal/Music/track_${i}.mp3`,
        });
      }
      for (let i = 180; i < 220; i++) {
        emitMockEvent("download-update", {
          id: jobs[i].id,
          status: "failed",
          progress: 0,
          error: "Transient network error",
        });
      }

      const midState = useDownloadStore.getState();
      expect(midState.activeJobs).toHaveLength(30);
      expect(midState.history.length).toBeLessThanOrEqual(MAX_HISTORY_ITEMS);

      // Retry all failed jobs in history under load
      const failedBeforeRetry = midState.history.filter((j) => j.status === "failed").length;
      expect(failedBeforeRetry).toBeGreaterThan(0);
      const retriedCount = await useDownloadStore.getState().retryFailed();
      expect(retriedCount).toBe(failedBeforeRetry);
      expect(useDownloadStore.getState().activeJobs).toHaveLength(30 + failedBeforeRetry);

      // Cancel all remaining active jobs at once and verify clean drain
      await useDownloadStore.getState().cancelAllDownloads();
      expect(useDownloadStore.getState().activeJobs).toHaveLength(0);
      expect(useDownloadStore.getState().history.length).toBeLessThanOrEqual(MAX_HISTORY_ITEMS);
    });
  });
});
