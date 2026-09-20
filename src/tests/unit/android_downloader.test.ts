import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { isAndroidDownloaderAvailable, safeInvoke, updateAndroidEngine } from "../../utils/ipc";

describe("Android DownloaderBridge IPC Integration", () => {
  beforeEach(() => {
    (globalThis as any).window = globalThis;
    delete (globalThis as any).DownloaderBridge;
    delete (globalThis as any).__onAndroidDownloadUpdate;
  });

  afterEach(() => {
    delete (globalThis as any).DownloaderBridge;
    delete (globalThis as any).__onAndroidDownloadUpdate;
  });

  it("detects when DownloaderBridge is absent", () => {
    expect(isAndroidDownloaderAvailable()).toBe(false);
  });

  it("detects when DownloaderBridge is present", () => {
    (window as any).DownloaderBridge = {
      startDownload: vi.fn(),
      cancelDownload: vi.fn(),
      checkEngineStatus: vi.fn(),
      updateEngine: vi.fn(),
    };
    expect(isAndroidDownloaderAvailable()).toBe(true);
  });

  it("delegates start_download to DownloaderBridge on Android", async () => {
    const startDownloadMock = vi.fn().mockReturnValue(JSON.stringify({ status: "downloading" }));
    (window as any).DownloaderBridge = {
      startDownload: startDownloadMock,
      cancelDownload: vi.fn(),
      checkEngineStatus: vi.fn(),
      updateEngine: vi.fn(),
    };

    const res: any = await safeInvoke("start_download", {
      request: {
        url: "https://youtu.be/testvideo123",
        provider: "youtube",
        format: "mp4",
        quality: "best",
        output_dir: "/storage/emulated/0/Download",
      },
    });

    expect(startDownloadMock).toHaveBeenCalledWith(
      "https://youtu.be/testvideo123",
      "mp4",
      "best",
      "/storage/emulated/0/Download",
      expect.stringMatching(/^job-/)
    );
    expect(res.status).toBe("downloading");
    expect(res.source_url).toBe("https://youtu.be/testvideo123");
  });

  it("delegates cancel_download to DownloaderBridge on Android", async () => {
    const cancelMock = vi.fn().mockReturnValue(true);
    (window as any).DownloaderBridge = {
      startDownload: vi.fn(),
      cancelDownload: cancelMock,
      checkEngineStatus: vi.fn(),
      updateEngine: vi.fn(),
    };

    const ok = await safeInvoke("cancel_download", { jobId: "job-12345" });
    expect(cancelMock).toHaveBeenCalledWith("job-12345");
    expect(ok).toBe(true);
  });

  it("delegates get_system_info to DownloaderBridge on Android", async () => {
    const checkStatusMock = vi.fn().mockReturnValue(
      JSON.stringify({
        platform: "Android (Bundled youtubedl-android)",
        ytdlp_available: true,
        ffmpeg_available: true,
        version: "2026.08.19",
      })
    );
    (window as any).DownloaderBridge = {
      startDownload: vi.fn(),
      cancelDownload: vi.fn(),
      checkEngineStatus: checkStatusMock,
      updateEngine: vi.fn(),
    };

    const info: any = await safeInvoke("get_system_info");
    expect(checkStatusMock).toHaveBeenCalled();
    expect(info.platform).toBe("Android (Bundled youtubedl-android)");
    expect(info.ytdlp_available).toBe(true);
    expect(info.ffmpeg_available).toBe(true);
  });

  it("triggers updateAndroidEngine through DownloaderBridge", async () => {
    const updateMock = vi.fn().mockReturnValue(
      JSON.stringify({
        success: true,
        version: "2026.09.20",
      })
    );
    (window as any).DownloaderBridge = {
      startDownload: vi.fn(),
      cancelDownload: vi.fn(),
      checkEngineStatus: vi.fn(),
      updateEngine: updateMock,
    };

    const res = await updateAndroidEngine();
    expect(updateMock).toHaveBeenCalled();
    expect(res.success).toBe(true);
    expect(res.version).toBe("2026.09.20");
  });
});
