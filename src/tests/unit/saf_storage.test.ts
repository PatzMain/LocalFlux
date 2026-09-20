import { describe, it, expect, beforeEach } from "vitest";
import { formatStoragePathForDisplay, useSettingsStore } from "../../stores/settingsStore";
import { DEFAULT_DIRECTORY_PRESETS } from "../../types";

describe("SAF Storage & SD Card URI Handling", () => {
  beforeEach(() => {
    useSettingsStore.setState({
      settings: {
        download_directory: "/storage/emulated/0/Download",
        max_concurrent_downloads: 1,
        auto_cleanup_temp: true,
      },
      presets: DEFAULT_DIRECTORY_PRESETS,
      activePresetId: "downloads",
      displayPath: "Downloads",
    });
  });

  describe("formatStoragePathForDisplay", () => {
    it("returns default fallback for empty paths", () => {
      expect(formatStoragePathForDisplay("")).toBe("Default Downloads");
    });

    it("returns standard filesystem paths as-is", () => {
      expect(formatStoragePathForDisplay("/storage/emulated/0/Download")).toBe(
        "/storage/emulated/0/Download"
      );
      expect(formatStoragePathForDisplay("C:\\Users\\Patz\\Downloads")).toBe(
        "C:\\Users\\Patz\\Downloads"
      );
    });

    it("formats primary internal storage SAF tree URIs", () => {
      const uri =
        "content://com.android.externalstorage.documents/tree/primary%3AMusic";
      expect(formatStoragePathForDisplay(uri)).toBe("Internal Storage > Music");

      const nestedUri =
        "content://com.android.externalstorage.documents/tree/primary%3APodcasts%2FTech";
      expect(formatStoragePathForDisplay(nestedUri)).toBe(
        "Internal Storage > Podcasts/Tech"
      );

      const rootUri =
        "content://com.android.externalstorage.documents/tree/primary%3A";
      expect(formatStoragePathForDisplay(rootUri)).toBe("Internal Storage");
    });

    it("formats removable SD card SAF tree URIs", () => {
      const sdUri =
        "content://com.android.externalstorage.documents/tree/1A2B-3C4D%3AMedia%2FVideos";
      expect(formatStoragePathForDisplay(sdUri)).toBe("SD Card > Media/Videos");

      const sdRootUri =
        "content://com.android.externalstorage.documents/tree/ABCD-1234%3A";
      expect(formatStoragePathForDisplay(sdRootUri)).toBe("SD Card");
    });

    it("handles generic SAF content URIs gracefully", () => {
      const genericUri =
        "content://com.android.providers.downloads.documents/tree/downloads";
      expect(formatStoragePathForDisplay(genericUri)).toBe(
        "SD Card / Custom Storage"
      );
    });
  });

  describe("Store displayPath synchronization", () => {
    it("updates displayPath when setting an SD card SAF URI", async () => {
      const store = useSettingsStore.getState();
      const sdUri =
        "content://com.android.externalstorage.documents/tree/9876-5432%3AOfflineMusic";

      await store.setDownloadDirectory(sdUri);

      const updated = useSettingsStore.getState();
      expect(updated.settings.download_directory).toBe(sdUri);
      expect(updated.displayPath).toBe("SD Card > OfflineMusic");
      expect(updated.activePresetId).toBeNull();
    });

    it("supports custom display name overrides when provided by native picker", async () => {
      const store = useSettingsStore.getState();
      const rawUri =
        "content://com.android.externalstorage.documents/tree/9876-5432%3AMyFolder";

      await store.setDownloadDirectory(rawUri, null, "External SD > MyFolder");

      const updated = useSettingsStore.getState();
      expect(updated.settings.download_directory).toBe(rawUri);
      expect(updated.displayPath).toBe("External SD > MyFolder");
    });

    it("reverts displayPath to preset label when choosing a standard preset", async () => {
      const store = useSettingsStore.getState();
      await store.setDownloadDirectory("/storage/emulated/0/Music", "music");

      const updated = useSettingsStore.getState();
      expect(updated.settings.download_directory).toBe("/storage/emulated/0/Music");
      expect(updated.displayPath).toBe("Music");
      expect(updated.activePresetId).toBe("music");
    });
  });
});
