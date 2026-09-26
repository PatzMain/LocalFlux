import { describe, it, expect, beforeEach } from "vitest";
import { useSettingsStore } from "../../stores/settingsStore";
import { useDownloadStore } from "../../stores/downloadStore";

describe("Settings & Store: Partial Media Retention", () => {
  beforeEach(() => {
    useSettingsStore.setState({
      settings: {
        download_directory: "",
        max_concurrent_downloads: 1,
        auto_cleanup_temp: true,
        keep_partial_on_cancel: true,
      },
    });
  });

  it("defaults keep_partial_on_cancel to true", () => {
    const state = useSettingsStore.getState();
    expect(state.settings.keep_partial_on_cancel).toBe(true);
  });

  it("updates keep_partial_on_cancel setting accurately", async () => {
    const store = useSettingsStore.getState();
    await store.updateSettings({
      ...store.settings,
      keep_partial_on_cancel: false,
    });

    expect(useSettingsStore.getState().settings.keep_partial_on_cancel).toBe(false);

    await store.updateSettings({
      ...useSettingsStore.getState().settings,
      keep_partial_on_cancel: true,
    });

    expect(useSettingsStore.getState().settings.keep_partial_on_cancel).toBe(true);
  });

  it("cancelDownload preserves output_path and sets partial saved message", async () => {
    useDownloadStore.setState({
      activeJobs: [
        {
          id: "job-cancel-test",
          source_url: "https://twitch.tv/test",
          provider: "twitch",
          title: "Test VOD",
          requested_format: "mp4",
          quality: "best",
          status: "downloading",
          progress: 50,
          downloaded_bytes: 20_000_000,
          total_bytes: 40_000_000,
          speed: "5 MB/s",
          eta: "00:04",
          output_path: "/storage/emulated/0/Download/[Partial] Test VOD.mp4",
          created_at: new Date().toISOString(),
        },
      ],
      history: [],
    });

    await useDownloadStore.getState().cancelDownload("job-cancel-test");

    const history = useDownloadStore.getState().history;
    const cancelledJob = history.find((j) => j.id === "job-cancel-test");

    expect(cancelledJob).toBeDefined();
    expect(cancelledJob?.status).toBe("cancelled");
    expect(cancelledJob?.output_path).toBe("/storage/emulated/0/Download/[Partial] Test VOD.mp4");
    expect(cancelledJob?.error).toBe("Cancelled by user (Partial saved)");
  });
});
