import { describe, it, expect, beforeEach } from "vitest";
import { DEFAULT_DIRECTORY_PRESETS, DownloadRequest } from "../../types";
import { useSettingsStore } from "../../stores/settingsStore";

describe("Custom Download Location & SAF Presets", () => {
  beforeEach(() => {
    // Reset store state
    useSettingsStore.setState({
      settings: {
        download_directory: "/storage/emulated/0/Download",
        max_concurrent_downloads: 1,
        auto_cleanup_temp: true,
      },
      presets: DEFAULT_DIRECTORY_PRESETS,
      activePresetId: "downloads",
    });
  });

  it("provides standard Android storage presets", () => {
    expect(DEFAULT_DIRECTORY_PRESETS).toHaveLength(3);
    const ids = DEFAULT_DIRECTORY_PRESETS.map((p) => p.id);
    expect(ids).toContain("downloads");
    expect(ids).toContain("music");
    expect(ids).toContain("movies");

    const musicPreset = DEFAULT_DIRECTORY_PRESETS.find((p) => p.id === "music");
    expect(musicPreset?.path).toBe("/storage/emulated/0/Music");
    expect(musicPreset?.sublabel).toBe("Audio library");
  });

  it("updates active download directory and active preset in settingsStore", async () => {
    const store = useSettingsStore.getState();
    expect(store.settings.download_directory).toBe("/storage/emulated/0/Download");
    expect(store.activePresetId).toBe("downloads");

    // Switch to Music preset
    await store.setDownloadDirectory("/storage/emulated/0/Music", "music");
    const updated = useSettingsStore.getState();
    expect(updated.settings.download_directory).toBe("/storage/emulated/0/Music");
    expect(updated.activePresetId).toBe("music");

    // Switch to custom SAF path
    await store.setDownloadDirectory("/storage/emulated/0/Podcasts", null);
    const custom = useSettingsStore.getState();
    expect(custom.settings.download_directory).toBe("/storage/emulated/0/Podcasts");
    expect(custom.activePresetId).toBeNull();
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
    await store.setDownloadDirectory(safUri, null, "Internal Storage > Music");

    const state = useSettingsStore.getState();
    expect(state.settings.download_directory).toBe(safUri);
    expect(state.displayPath).toBe("Internal Storage > Music");
    expect(state.storageStatus?.is_saf).toBe(true);
    expect(state.storageStatus?.writable).toBe(true);
  });
});
