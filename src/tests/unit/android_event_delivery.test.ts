import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { safeListen, isTauriAvailable, setupAndroidBridgeHook } from "../../utils/ipc";
import { useDownloadStore } from "../../stores/downloadStore";

// Polyfill localStorage & window for Node test environment
const storageMock = (() => {
  let store: Record<string, string> = {};
  return {
    getItem: (key: string) => store[key] ?? null,
    setItem: (key: string, value: string) => {
      store[key] = value;
    },
    removeItem: (key: string) => {
      delete store[key];
    },
    clear: () => {
      store = {};
    },
  };
})();
(globalThis as any).localStorage = storageMock;
(globalThis as any).window = globalThis;

const eventListeners: Record<string, Function[]> = {};
(globalThis as any).addEventListener = (event: string, fn: Function) => {
  eventListeners[event] = eventListeners[event] || [];
  eventListeners[event].push(fn);
};
(globalThis as any).removeEventListener = (event: string, fn: Function) => {
  if (eventListeners[event]) {
    eventListeners[event] = eventListeners[event].filter((f) => f !== fn);
  }
};
(globalThis as any).dispatchEvent = (e: any) => {
  (eventListeners[e.type] || []).forEach((fn) => fn(e));
  return true;
};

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

describe("Android Native Event Delivery & History Synchronization", () => {
  beforeEach(() => {
    storageMock.clear();
    setupAndroidBridgeHook();
    useDownloadStore.setState({
      activeJobs: [],
      history: [],
      loading: false,
      error: null,
      initialized: false,
    });
  });

  afterEach(() => {
    delete (globalThis as any).DownloaderBridge;
    delete (globalThis as any).__TAURI_INTERNALS__;
  });

  it("delivers events from __onAndroidDownloadUpdate even when isTauriAvailable is true", async () => {
    // Simulate real Android Tauri runtime where __TAURI_INTERNALS__ is present
    (globalThis as any).__TAURI_INTERNALS__ = {
      invoke: vi.fn(),
    };
    expect(isTauriAvailable()).toBe(true);

    const receivedPayloads: any[] = [];
    const unlisten = await safeListen("download-update", (event) => {
      receivedPayloads.push(event.payload);
    });

    // Simulate Android Kotlin DownloaderBridge evaluating JS
    expect(typeof (window as any).__onAndroidDownloadUpdate).toBe("function");
    (window as any).__onAndroidDownloadUpdate({
      id: "job-test-1",
      status: "downloading",
      progress: 35.5,
      speed: "2.5 MB/s",
      eta: "10s",
      downloaded_bytes: 1000,
      total_bytes: 3000,
    });

    expect(receivedPayloads).toHaveLength(1);
    expect(receivedPayloads[0]).toMatchObject({
      id: "job-test-1",
      status: "downloading",
      progress: 35.5,
      speed: "2.5 MB/s",
    });

    unlisten();
  });

  it("updates real-time download progress in downloadStore when Kotlin emits updates", async () => {
    // Populate store with an initial queued job
    const initialJob = {
      id: "job-progress-1",
      source_url: "https://youtu.be/test",
      provider: "youtube",
      title: "Test Music Video",
      requested_format: "mp4" as const,
      quality: "best" as const,
      status: "queued" as const,
      progress: 0,
      downloaded_bytes: 0,
      total_bytes: 0,
      speed: "0 MB/s",
      eta: "--:--",
      created_at: new Date().toISOString(),
    };

    useDownloadStore.setState({
      activeJobs: [initialJob],
      history: [initialJob],
      initialized: false,
    });

    await useDownloadStore.getState().init();

    // 1. First progress tick
    (window as any).__onAndroidDownloadUpdate({
      id: "job-progress-1",
      status: "downloading",
      progress: 42.0,
      speed: "3.1 MB/s",
      eta: "14s",
      downloaded_bytes: 4200,
      total_bytes: 10000,
    });

    const activeState = useDownloadStore.getState().activeJobs;
    expect(activeState).toHaveLength(1);
    expect(activeState[0].progress).toBe(42.0);
    expect(activeState[0].speed).toBe("3.1 MB/s");
    expect(activeState[0].eta).toBe("14s");
    expect(activeState[0].status).toBe("downloading");

    // 2. Completion tick
    (window as any).__onAndroidDownloadUpdate({
      id: "job-progress-1",
      status: "completed",
      progress: 100.0,
      speed: "Done",
      eta: "0s",
      downloaded_bytes: 10000,
      total_bytes: 10000,
      output_path: "/storage/emulated/0/Download/Test Music Video.mp4",
    });

    const stateAfterDone = useDownloadStore.getState();
    // Active jobs should be empty!
    expect(stateAfterDone.activeJobs).toHaveLength(0);
    // History should have completed job with output path and 100% progress
    expect(stateAfterDone.history).toHaveLength(1);
    expect(stateAfterDone.history[0].status).toBe("completed");
    expect(stateAfterDone.history[0].progress).toBe(100);
    expect(stateAfterDone.history[0].output_path).toBe(
      "/storage/emulated/0/Download/Test Music Video.mp4"
    );
    expect(stateAfterDone.history[0].completed_at).toBeDefined();
  });

  it("reconciles orphaned Android jobs when DownloaderBridge is no longer running them", async () => {
    // Setup an orphaned job created 20 seconds ago
    const orphanedJob = {
      id: "job-stuck-old",
      source_url: "https://youtu.be/stuck",
      provider: "youtube",
      title: "Stuck Media",
      requested_format: "mp4" as const,
      quality: "best" as const,
      status: "queued" as const,
      progress: 0,
      downloaded_bytes: 0,
      total_bytes: 0,
      speed: "0 MB/s",
      eta: "--:--",
      created_at: new Date(Date.now() - 20_000).toISOString(),
    };

    useDownloadStore.setState({
      activeJobs: [orphanedJob],
      history: [orphanedJob],
      initialized: true,
    });

    // Mock Android DownloaderBridge with empty active jobs
    (window as any).DownloaderBridge = {
      getActiveJobIds: vi.fn().mockReturnValue(JSON.stringify([])),
    };

    await useDownloadStore.getState().fetchJobs();

    const state = useDownloadStore.getState();
    // Active queue should be cleared of the orphaned job
    expect(state.activeJobs).toHaveLength(0);
    // It should be moved to history with failed status
    expect(state.history).toHaveLength(1);
    expect(state.history[0].id).toBe("job-stuck-old");
    expect(state.history[0].status).toBe("failed");
  });
});
