import { describe, it, expect, vi, beforeEach } from "vitest";
import { extractYouTubeVideoId, YouTubeProvider } from "../../providers/youtube";
import { useDownloadStore } from "../../stores/downloadStore";
import { DownloadJob, DownloadRequest } from "../../types";

// Polyfill localStorage & window for Node test environment
const storageMock = (() => {
  let store: Record<string, string> = {};
  return {
    getItem: (key: string) => store[key] ?? null,
    setItem: (key: string, value: string) => { store[key] = value; },
    removeItem: (key: string) => { delete store[key]; },
    clear: () => { store = {}; },
  };
})();
(globalThis as any).localStorage = storageMock;
(globalThis as any).window = globalThis;

if (!(globalThis as any).CustomEvent) {
  (globalThis as any).CustomEvent = class CustomEvent {
    type: string;
    detail: any;
    constructor(type: string, params: any = {}) {
      this.type = type;
      this.detail = params.detail;
    }
  };
}

const listeners = new Map<string, Function[]>();
(globalThis as any).window.addEventListener = (event: string, fn: Function) => {
  if (!listeners.has(event)) listeners.set(event, []);
  listeners.get(event)!.push(fn);
};
(globalThis as any).window.removeEventListener = (event: string, fn: Function) => {
  if (!listeners.has(event)) return;
  listeners.set(event, listeners.get(event)!.filter((f) => f !== fn));
};
(globalThis as any).window.dispatchEvent = (e: any) => {
  (listeners.get(e.type) || []).forEach((fn) => fn(e));
};

describe("YouTube Metadata Extraction & Queue/History Sync", () => {
  beforeEach(() => {
    storageMock.clear();
    useDownloadStore.setState({
      activeJobs: [],
      history: [],
      loading: false,
      error: null,
      initialized: false,
    });
  });

  describe("extractYouTubeVideoId", () => {
    it("extracts 11-char ID from standard watch URL", () => {
      expect(extractYouTubeVideoId("https://www.youtube.com/watch?v=dQw4w9WgXcQ")).toBe("dQw4w9WgXcQ");
      expect(extractYouTubeVideoId("https://youtube.com/watch?v=dQw4w9WgXcQ&t=42")).toBe("dQw4w9WgXcQ");
    });

    it("extracts 11-char ID from short youtu.be URL", () => {
      expect(extractYouTubeVideoId("https://youtu.be/dQw4w9WgXcQ")).toBe("dQw4w9WgXcQ");
      expect(extractYouTubeVideoId("http://youtu.be/dQw4w9WgXcQ?feature=share")).toBe("dQw4w9WgXcQ");
    });

    it("extracts 11-char ID from shorts URL", () => {
      expect(extractYouTubeVideoId("https://www.youtube.com/shorts/dQw4w9WgXcQ")).toBe("dQw4w9WgXcQ");
    });

    it("extracts 11-char ID from embed URL", () => {
      expect(extractYouTubeVideoId("https://www.youtube.com/embed/dQw4w9WgXcQ")).toBe("dQw4w9WgXcQ");
    });

    it("extracts 11-char ID from music.youtube.com URL", () => {
      expect(extractYouTubeVideoId("https://music.youtube.com/watch?v=dQw4w9WgXcQ")).toBe("dQw4w9WgXcQ");
    });

    it("returns null for non-YouTube or invalid URLs", () => {
      expect(extractYouTubeVideoId("https://example.com/video.mp4")).toBeNull();
      expect(extractYouTubeVideoId("")).toBeNull();
    });
  });

  describe("YouTubeProvider client resolution", () => {
    it("resolves metadata with real thumbnail and title/author", async () => {
      const provider = new YouTubeProvider();
      const mockFetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          title: "Rick Astley - Never Gonna Give You Up",
          author_name: "Rick Astley",
          thumbnail_url: "https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg",
        }),
      });
      global.fetch = mockFetch;

      const info = await provider.resolve("https://www.youtube.com/watch?v=dQw4w9WgXcQ");
      expect(info.title).toBe("Rick Astley - Never Gonna Give You Up");
      expect(info.author).toBe("Rick Astley");
      expect(info.thumbnail).toBe("https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg");
      expect(info.provider).toBe("youtube");
    });

    it("falls back to deterministic thumbnail when oEmbed is unreachable", async () => {
      const provider = new YouTubeProvider();
      global.fetch = vi.fn().mockRejectedValue(new Error("Network offline"));

      const info = await provider.resolve("https://www.youtube.com/watch?v=dQw4w9WgXcQ");
      expect(info.thumbnail).toBe("https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg");
      expect(info.title).toContain("dQw4w9WgXcQ");
    });
  });

  describe("DownloadStore deep merging & metadata preservation", () => {
    it("preserves title, author, and thumbnail during progress updates", async () => {
      const req: DownloadRequest = {
        url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
        provider: "youtube",
        title: "Never Gonna Give You Up",
        author: "Rick Astley",
        thumbnail: "https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg",
        format: "mp4",
        quality: "best",
      };

      const job = await useDownloadStore.getState().startDownload(req);
      expect(job.title).toBe("Never Gonna Give You Up");
      expect(job.author).toBe("Rick Astley");
      expect(job.thumbnail).toBe("https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg");

      // Verify stored in active queue and history
      const state1 = useDownloadStore.getState();
      expect(state1.activeJobs).toHaveLength(1);
      expect(state1.history).toHaveLength(1);

      // Initialize listener
      await useDownloadStore.getState().init();

      // Simulate partial update from Android bridge (which only sends progress and speed)
      const partialUpdate: Partial<DownloadJob> = {
        id: job.id,
        status: "downloading",
        progress: 55,
        speed: "4.5 MB/s",
        eta: "5s",
        downloaded_bytes: 25000000,
        total_bytes: 45000000,
      };

      // Trigger update
      window.dispatchEvent(
        new CustomEvent("mock-event-download-update", { detail: partialUpdate })
      );

      const state2 = useDownloadStore.getState();
      const updatedJob = state2.activeJobs.find((j) => j.id === job.id);
      expect(updatedJob).toBeDefined();
      expect(updatedJob?.title).toBe("Never Gonna Give You Up");
      expect(updatedJob?.author).toBe("Rick Astley");
      expect(updatedJob?.thumbnail).toBe("https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg");
      expect(updatedJob?.progress).toBe(55);
      expect(updatedJob?.speed).toBe("4.5 MB/s");
    });
  });
});
