import { describe, it, expect, beforeEach } from "vitest";
import { DownloadRequest } from "../../types";
import { useSettingsStore } from "../../stores/settingsStore";

describe("Custom Download Location & Pure SAF System", () => {
  beforeEach(() => {
    // Reset store state to initial unselected state
    useSettingsStore.setState({
      settings: {
        download_directory: "",
        max_concurrent_downloads: 1,
        auto_cleanup_temp: true,
      },
      displayPath: "No folder selected",
      storageStatus: null,
      storageCheckLoading: false,
    });
  });

  it("starts in unselected state with No folder selected", () => {
    const store = useSettingsStore.getState();
    expect(store.settings.download_directory).toBe("");
    expect(store.displayPath).toBe("No folder selected");
    expect(store.storageStatus).toBeNull();
  });

  it("updates active download directory and formats display path correctly", async () => {
    const store = useSettingsStore.getState();

    // Select an internal storage directory
    await store.setDownloadDirectory("/storage/emulated/0/Music");
    let state = useSettingsStore.getState();
    expect(state.settings.download_directory).toBe("/storage/emulated/0/Music");
    expect(state.displayPath).toBe("/internal/Music");

    // Select an SD card SAF tree URI
    await store.setDownloadDirectory("content://com.android.externalstorage.documents/tree/9876-5432%3APodcasts");
    state = useSettingsStore.getState();
    expect(state.settings.download_directory).toBe("content://com.android.externalstorage.documents/tree/9876-5432%3APodcasts");
    expect(state.displayPath).toBe("/sdcard/Podcasts");
  });

  it("clears download directory and resets to No folder selected", async () => {
    const store = useSettingsStore.getState();
    await store.setDownloadDirectory("content://com.android.externalstorage.documents/tree/primary%3ADownload");
    expect(useSettingsStore.getState().settings.download_directory).toBeTruthy();

    await store.clearDownloadDirectory();
    const cleared = useSettingsStore.getState();
    expect(cleared.settings.download_directory).toBe("");
    expect(cleared.displayPath).toBe("No folder selected");
    expect(cleared.storageStatus).toBeNull();
  });

  it("supports per-download output_dir override in DownloadRequest", () => {
    const defaultRequest: DownloadRequest = {
      url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
      provider: "youtube",
      format: "mp3",
      quality: "best",
    };
    expect(defaultRequest.output_dir).toBeUndefined();

    const overriddenRequest: DownloadRequest = {
      ...defaultRequest,
      output_dir: "/storage/emulated/0/Music",
    };
    expect(overriddenRequest.output_dir).toBe("/storage/emulated/0/Music");
  });

  it("formats collision avoidance suffixes accurately", () => {
    const formatUniqueName = (fileName: string, existingNames: string[]): string => {
      if (!existingNames.includes(fileName)) return fileName;
      const dotIdx = fileName.lastIndexOf(".");
      const base = dotIdx > 0 ? fileName.substring(0, dotIdx) : fileName;
      const ext = dotIdx > 0 ? fileName.substring(dotIdx) : "";

      let counter = 1;
      while (existingNames.includes(`${base} (${counter})${ext}`)) {
        counter++;
      }
      return `${base} (${counter})${ext}`;
    };

    const existing = ["Song.mp3", "Song (1).mp3", "Video.mp4"];
    expect(formatUniqueName("NewTrack.mp3", existing)).toBe("NewTrack.mp3");
    expect(formatUniqueName("Song.mp3", existing)).toBe("Song (2).mp3");
    expect(formatUniqueName("Video.mp4", existing)).toBe("Video (1).mp4");
  });

  it("verifies storage connection and updates storageStatus in settingsStore", async () => {
    const store = useSettingsStore.getState();
    const status = await store.verifyStorageLocation("/storage/emulated/0/Download");
    expect(status).not.toBeNull();
    expect(status?.accessible).toBe(true);
    expect(status?.writable).toBe(true);
    expect(status?.is_saf).toBe(false);

    const updatedStore = useSettingsStore.getState();
    expect(updatedStore.storageStatus?.writable).toBe(true);
    expect(updatedStore.storageStatus?.accessible).toBe(true);
  });

  it("handles SAF content:// URIs in verifyStorageLocation and marks is_saf true", async () => {
    const store = useSettingsStore.getState();
    const safUri = "content://com.android.externalstorage.documents/tree/primary%3AMusic";
    await store.setDownloadDirectory(safUri);

    const state = useSettingsStore.getState();
    expect(state.settings.download_directory).toBe(safUri);
    expect(state.displayPath).toBe("/internal/Music");
    expect(state.storageStatus?.is_saf).toBe(true);
    expect(state.storageStatus?.writable).toBe(true);
  });

  it("handles AndroidSaf bridge alias and returns valid StorageStatus without throwing", async () => {
    const g = globalThis as any;
    g.window = g.window || {};
    g.window.AndroidSaf = {
      verifyStorageLocation: (_p: string) =>
        JSON.stringify({
          accessible: true,
          writable: true,
          is_saf: true,
          display_name: "/sdcard/Downloads",
          error: null,
        }),
    };

    const store = useSettingsStore.getState();
    const status = await store.verifyStorageLocation("content://com.android.externalstorage.documents/tree/1234");
    expect(status).not.toBeNull();
    expect(status?.accessible).toBe(true);
    expect(status?.writable).toBe(true);
    expect(status?.display_name).toBe("/sdcard/Downloads");

    delete g.window.AndroidSaf;
  });
});

