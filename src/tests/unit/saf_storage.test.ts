import { describe, it, expect, beforeEach } from "vitest";
import { formatStoragePathForDisplay, useSettingsStore } from "../../stores/settingsStore";

describe("SAF Storage & SD Card URI Handling", () => {
  beforeEach(() => {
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

  describe("formatStoragePathForDisplay", () => {
    it("returns 'No folder selected' for empty paths", () => {
      expect(formatStoragePathForDisplay("")).toBe("No folder selected");
      expect(formatStoragePathForDisplay("   ")).toBe("No folder selected");
    });

    it("formats standard filesystem paths into /internal/{folderName}", () => {
      expect(formatStoragePathForDisplay("/storage/emulated/0/Download")).toBe(
        "/internal/Download"
      );
      expect(formatStoragePathForDisplay("C:\\Users\\Patz\\Downloads")).toBe(
        "/internal/Downloads"
      );
      expect(formatStoragePathForDisplay("/home/user/Music")).toBe(
        "/internal/Music"
      );
    });

    it("formats primary internal storage SAF tree URIs as /internal/{folder}", () => {
      const uri =
        "content://com.android.externalstorage.documents/tree/primary%3AMusic";
      expect(formatStoragePathForDisplay(uri)).toBe("/internal/Music");

      const nestedUri =
        "content://com.android.externalstorage.documents/tree/primary%3APodcasts%2FTech";
      expect(formatStoragePathForDisplay(nestedUri)).toBe(
        "/internal/Tech"
      );

      const rootUri =
        "content://com.android.externalstorage.documents/tree/primary%3A";
      expect(formatStoragePathForDisplay(rootUri)).toBe("/internal");
    });

    it("formats removable SD card SAF tree URIs as /sdcard/{folder}", () => {
      const sdUri =
        "content://com.android.externalstorage.documents/tree/1A2B-3C4D%3AMedia%2FVideos";
      expect(formatStoragePathForDisplay(sdUri)).toBe("/sdcard/Videos");

      const sdRootUri =
        "content://com.android.externalstorage.documents/tree/ABCD-1234%3A";
      expect(formatStoragePathForDisplay(sdRootUri)).toBe("/sdcard");
    });

    it("handles generic SAF content URIs gracefully", () => {
      const genericUri =
        "content://com.android.providers.downloads.documents/tree/downloads";
      expect(formatStoragePathForDisplay(genericUri)).toBe(
        "/internal/downloads"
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
      expect(updated.displayPath).toBe("/sdcard/OfflineMusic");
    });

    it("supports custom display name overrides when provided by native picker", async () => {
      const store = useSettingsStore.getState();
      const rawUri =
        "content://com.android.externalstorage.documents/tree/9876-5432%3AMyFolder";

      await store.setDownloadDirectory(rawUri, "/sdcard/MyFolder");

      const updated = useSettingsStore.getState();
      expect(updated.settings.download_directory).toBe(rawUri);
      expect(updated.displayPath).toBe("/sdcard/MyFolder");
    });

    it("clears destination directory and resets displayPath", async () => {
      const store = useSettingsStore.getState();
      await store.setDownloadDirectory("/storage/emulated/0/Music");

      let updated = useSettingsStore.getState();
      expect(updated.settings.download_directory).toBe("/storage/emulated/0/Music");
      expect(updated.displayPath).toBe("/internal/Music");

      await store.clearDownloadDirectory();
      updated = useSettingsStore.getState();
      expect(updated.settings.download_directory).toBe("");
      expect(updated.displayPath).toBe("No folder selected");
      expect(updated.storageStatus).toBeNull();
    });
  });
});
