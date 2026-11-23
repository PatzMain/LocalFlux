import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import fs from "fs";
import path from "path";
import { registry } from "../../providers/registry";
import { extractMediaUrlFromText, extractMediaUrlsFromText, readClipboardText } from "../../utils/clipboard";
import { isAndroidDownloaderAvailable, safeInvoke, emitMockEvent, updateAndroidEngine } from "../../utils/ipc";
import { useDownloadStore } from "../../stores/downloadStore";
import { useSettingsStore, formatStoragePathForDisplay } from "../../stores/settingsStore";
import {
  isNewerVersion,
  isSnoozed,
  snoozeFor24Hours,
  clearSnooze,
  getStoredGitHubToken,
  setStoredGitHubToken,
  installApk,
} from "../../features/updater/updateService";
import { pageSlice } from "../../components/ui/Pagination";

const rootDir = path.resolve(__dirname, "../../..");

describe("Android Startup Packaging & Plugin Integrity", () => {
  it("wires every Tauri plugin initialized in src-tauri/src/lib.rs into Android Gradle config and build-apk.ps1", () => {
    const libRs = fs.readFileSync(path.join(rootDir, "src-tauri/src/lib.rs"), "utf-8");
    const pluginMatches = Array.from(libRs.matchAll(/tauri_plugin_([a-z0-9_]+)::init\(/g));
    const plugins = pluginMatches.map((m) => `tauri-plugin-${m[1].replace(/_/g, "-")}`);

    expect(plugins).toContain("tauri-plugin-shell");
    expect(plugins).toContain("tauri-plugin-fs");
    expect(plugins).toContain("tauri-plugin-dialog");

    const buildScript = fs.readFileSync(path.join(rootDir, "build-apk.ps1"), "utf-8");
    expect(buildScript).toContain("tauri.settings.gradle");
    expect(buildScript).toContain("tauri.build.gradle.kts");
    expect(buildScript).toContain("tauri_plugin_([a-z0-9_]+)::init");

    const settingsGradlePath = path.join(rootDir, "src-tauri/gen/android/tauri.settings.gradle");
    const tauriBuildGradlePath = path.join(rootDir, "src-tauri/gen/android/app/tauri.build.gradle.kts");
    if (fs.existsSync(settingsGradlePath) && fs.existsSync(tauriBuildGradlePath)) {
      const settingsGradle = fs.readFileSync(settingsGradlePath, "utf-8");
      const tauriBuildGradle = fs.readFileSync(tauriBuildGradlePath, "utf-8");
      for (const plugin of plugins) {
        expect(settingsGradle).toContain(`include ':${plugin}'`);
        expect(tauriBuildGradle).toContain(`implementation(project(":${plugin}"))`);
      }
    }
  });

  it("preserves all Tauri Android plugin packages and JS bridges in proguard-rules.pro", () => {
    const proguard = fs.readFileSync(
      path.join(rootDir, "src-tauri/gen/android/app/proguard-rules.pro"),
      "utf-8"
    );
    expect(proguard).toContain("-keep class com.localflux.app.**");
    expect(proguard).toContain("-keep class app.tauri.**");
    expect(proguard).toContain("-keep class com.plugin.fs.**");
    expect(proguard).toContain("-keep class com.yausername.youtubedl_android.**");
    expect(proguard).toContain("-keep class com.yausername.ffmpeg.**");
  });

  it("declares launcher MainActivity, dataSync DownloadService, FileProvider, and native lib extraction in AndroidManifest.xml", () => {
    const manifest = fs.readFileSync(
      path.join(rootDir, "src-tauri/gen/android/app/src/main/AndroidManifest.xml"),
      "utf-8"
    );
    expect(manifest).toContain('android:name=".MainActivity"');
    expect(manifest).toContain('android:name=".DownloadService"');
    expect(manifest).toContain('android:foregroundServiceType="dataSync"');
    expect(manifest).toContain('android:name=".MediaCleanupSentinelService"');
    expect(manifest).toContain('android:extractNativeLibs="true"');
    expect(manifest).toContain("androidx.core.content.FileProvider");
  });

  it("initializes writable Tauri app_data_dir and app_cache_dir during Rust startup", () => {
    const libRs = fs.readFileSync(path.join(rootDir, "src-tauri/src/lib.rs"), "utf-8");
    expect(libRs).toContain("app.path().app_data_dir()");
    expect(libRs).toContain("app.path().app_cache_dir()");
    expect(libRs).toContain("StateStore::init_global");
    expect(libRs).toContain("SettingsStore::init_global");
  });
});

describe("End-to-End Functional Verification (Every App Function)", () => {
  beforeEach(() => {
    const evtTarget = new EventTarget();
    (globalThis as any).window = globalThis;
    (globalThis as any).addEventListener = evtTarget.addEventListener.bind(evtTarget);
    (globalThis as any).removeEventListener = evtTarget.removeEventListener.bind(evtTarget);
    (globalThis as any).dispatchEvent = evtTarget.dispatchEvent.bind(evtTarget);
    const storageMap = new Map<string, string>();
    (globalThis as any).localStorage = {
      getItem: (k: string) => storageMap.get(k) ?? null,
      setItem: (k: string, v: string) => storageMap.set(k, v),
      removeItem: (k: string) => storageMap.delete(k),
      clear: () => storageMap.clear(),
    };
    delete (window as any).DownloaderBridge;
    delete (window as any).SafBridge;
    delete (window as any).AndroidSaf;
    useDownloadStore.setState({
      activeJobs: [],
      history: [],
      loading: false,
      error: null,
      initialized: false,
    });
    useSettingsStore.setState({
      settings: {
        download_directory: "",
        max_concurrent_downloads: 1,
        auto_cleanup_temp: true,
        keep_partial_on_cancel: true,
      },
      systemInfo: null,
      displayPath: "No folder selected",
      storageStatus: null,
      storageCheckLoading: false,
      loading: false,
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    delete (window as any).DownloaderBridge;
    delete (window as any).SafBridge;
    delete (window as any).AndroidSaf;
  });

  it("detects every supported provider URL shape and rejects unsupported links", () => {
    const cases: Array<[string, string | undefined]> = [
      ["https://www.youtube.com/watch?v=dQw4w9WgXcQ", "youtube"],
      ["https://youtu.be/dQw4w9WgXcQ", "youtube"],
      ["https://www.youtube.com/shorts/dQw4w9WgXcQ", "youtube"],
      ["https://music.youtube.com/watch?v=dQw4w9WgXcQ", "youtube"],
      ["https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT", "spotify"],
      ["https://open.spotify.com/intl-es/album/1234567890abcdef", "spotify"],
      ["spotify:playlist:37i9dQZF1DXcBWIGoYBM5M", "spotify"],
      ["https://www.twitch.tv/videos/2882888067", "twitch"],
      ["https://m.twitch.tv/streamer/v/2882124660?sr=a", "twitch"],
      ["https://clips.twitch.tv/TangentialBillowingJalapenoYee-ccA2oB1pEYh4CHWJ", "twitch"],
      ["https://x.com/user/status/1789123456789012345", "twitter_x"],
      ["https://fxtwitter.com/user/status/1789123456789012345", "twitter_x"],
      ["https://t.co/abc123XYZ", "twitter_x"],
      ["https://www.tiktok.com/@creator/video/7301234567890123456", "tiktok"],
      ["https://vm.tiktok.com/ZM8abc123/", "tiktok"],
      ["https://cdn.example.com/media/track.flac?sig=1", "direct"],
      ["https://cdn.example.com/video/sample.mp4", "direct"],
      ["https://example.com/not-a-media-page", undefined],
    ];

    for (const [url, expectedId] of cases) {
      expect(registry.findProviderForUrl(url)?.id).toBe(expectedId);
    }
  });

  it("handles clipboard reading via Android bridge and share-snippet URL extraction", async () => {
    (window as any).DownloaderBridge = {
      readClipboard: vi.fn(() =>
        JSON.stringify({
          ok: true,
          text: "Check out this song https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT!",
        })
      ),
    };

    const pasted = await readClipboardText();
    expect(pasted).toBe("https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT");

    expect(extractMediaUrlFromText("Watch: https://youtu.be/dQw4w9WgXcQ.")).toBe(
      "https://youtu.be/dQw4w9WgXcQ"
    );
    expect(
      extractMediaUrlsFromText(
        "https://youtu.be/dQw4w9WgXcQ\nhttps://youtu.be/dQw4w9WgXcQ\nspotify:track:abc123"
      )
    ).toEqual(["https://youtu.be/dQw4w9WgXcQ", "spotify:track:abc123"]);
  });

  it("wires Android settings concurrency sync, emergency cleanup, SAF formatting, and updater actions", async () => {
    const setMaxConcurrentJobs = vi.fn((n: number) => Math.max(1, Math.min(3, n)));
    const emergencyCleanup = vi.fn(() => true);
    const updateEngine = vi.fn(() => JSON.stringify({ success: true, version: "2026.11.01" }));
    const installApkMock = vi.fn(() => true);

    (window as any).DownloaderBridge = {
      startDownloadWithMeta: vi.fn(() => JSON.stringify({ id: "job-1", status: "queued" })),
      cancelDownload: vi.fn(() => true),
      cancelAllDownloads: vi.fn(() => true),
      getActiveJobIds: vi.fn(() => "[]"),
      checkEngineStatus: vi.fn(() =>
        JSON.stringify({
          platform: "Android (LocalFlux Native + Bundled Engine)",
          ytdlp_available: true,
          ffmpeg_available: true,
        })
      ),
      setMaxConcurrentJobs,
      emergencyCleanup,
      updateEngine,
    };
    (window as any).SafBridge = {
      installApk: installApkMock,
      verifyStorageLocation: vi.fn((p: string) =>
        JSON.stringify({
          accessible: true,
          writable: true,
          path: p,
          display_name: formatStoragePathForDisplay(p),
          is_saf: p.startsWith("content://"),
          error: null,
        })
      ),
      clearPersistedDirectoryUri: vi.fn(() => true),
    };

    expect(isAndroidDownloaderAvailable()).toBe(true);

    // Settings concurrency sync -> DownloaderBridge.setMaxConcurrentJobs
    await useSettingsStore.getState().updateSettings({
      download_directory: "content://com.android.externalstorage.documents/tree/primary%3ADownload%2FLocalFlux",
      max_concurrent_downloads: 3,
      auto_cleanup_temp: true,
      keep_partial_on_cancel: true,
    });
    expect(setMaxConcurrentJobs).toHaveBeenCalledWith(3);

    // SAF display formatting for internal and SD card
    expect(
      formatStoragePathForDisplay(
        "content://com.android.externalstorage.documents/tree/primary%3AMusic%2FFavorites"
      )
    ).toBe("/internal/Favorites");
    expect(
      formatStoragePathForDisplay(
        "content://com.android.externalstorage.documents/tree/9A1B-2C3D%3AVideos"
      )
    ).toBe("/sdcard/Videos");

    // Start a download then trigger emergencyCleanup
    await useDownloadStore.getState().startDownload({
      url: "https://youtu.be/dQw4w9WgXcQ",
      provider: "youtube",
      title: "Test Clip",
      format: "mp4",
      quality: "best",
    });
    expect(useDownloadStore.getState().activeJobs).toHaveLength(1);

    await useDownloadStore.getState().emergencyCleanup();
    expect(emergencyCleanup).toHaveBeenCalledTimes(1);
    expect(useDownloadStore.getState().activeJobs).toHaveLength(0);
    expect(useDownloadStore.getState().history[0]?.status).toBe("cancelled");

    // Engine update + Updater helpers
    const engRes = await updateAndroidEngine();
    expect(engRes.success).toBe(true);
    expect(engRes.version).toBe("2026.11.01");

    expect(isNewerVersion("v0.7.0", "0.6.3")).toBe(true);
    expect(isNewerVersion("0.6.3", "0.6.3")).toBe(false);
    clearSnooze();
    expect(isSnoozed()).toBe(false);
    snoozeFor24Hours();
    expect(isSnoozed()).toBe(true);
    clearSnooze();
    setStoredGitHubToken("ghp_exampletoken123");
    expect(getStoredGitHubToken()).toBe("ghp_exampletoken123");
    setStoredGitHubToken("");
    expect(getStoredGitHubToken()).toBe("");
    expect(await installApk("/cache/updates/LocalFlux.apk")).toBe(true);
    expect(installApkMock).toHaveBeenCalledWith("/cache/updates/LocalFlux.apk");
  });

  it("resolves pickDirectory timeout cleanly instead of leaking an unsettled Promise", async () => {
    vi.useFakeTimers();
    const pickMock = vi.fn();
    (window as any).SafBridge = {
      pickDirectory: pickMock,
    };

    const pickPromise = useSettingsStore.getState().pickDirectory();
    expect(pickMock).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(60_000);
    await expect(pickPromise).resolves.toBeNull();

    // Even if Android SAF completes after the 60s timeout (e.g. user spent >1 min creating a folder),
    // persistent SAF listeners must still capture the selected URI and update settings.
    vi.useRealTimers();
    const lateUri = "content://com.android.externalstorage.documents/tree/primary%3ALocalFluxLate";
    window.dispatchEvent(
      new CustomEvent("localflux-directory-selected", {
        detail: { uri: lateUri, displayPath: "/internal/LocalFluxLate", cancelled: false },
      })
    );
    await new Promise((r) => setTimeout(r, 15));
    expect(useSettingsStore.getState().settings.download_directory).toBe(lateUri);
    expect(useSettingsStore.getState().displayPath).toBe("/internal/LocalFluxLate");
  });

  it("syncs persisted Android SAF folder when app resumes into foreground", async () => {
    const resumedUri = "content://com.android.externalstorage.documents/tree/primary%3ALocalFluxResume";
    (window as any).SafBridge = {
      pickDirectory: vi.fn(),
      getPersistedDirectoryUri: vi.fn(() =>
        JSON.stringify({ uri: resumedUri, displayPath: "/internal/LocalFluxResume", isValid: true })
      ),
      verifyStorageLocation: vi.fn(() =>
        JSON.stringify({ accessible: true, writable: true, is_saf: true, display_name: "/internal/LocalFluxResume" })
      ),
    };

    useSettingsStore.setState({
      settings: {
        download_directory: "",
        max_concurrent_downloads: 1,
        auto_cleanup_temp: true,
        keep_partial_on_cancel: true,
      },
      displayPath: "No folder selected",
    });
    await useSettingsStore.getState().fetchSettings();
    expect(useSettingsStore.getState().settings.download_directory).toBe(resumedUri);

    // Simulate returning to foreground after native SAF persisted a different folder
    const nextUri = "content://com.android.externalstorage.documents/tree/primary%3ALocalFluxNext";
    (window as any).SafBridge.getPersistedDirectoryUri = vi.fn(() =>
      JSON.stringify({ uri: nextUri, displayPath: "/internal/LocalFluxNext", isValid: true })
    );
    window.dispatchEvent(new Event("focus"));
    await new Promise((r) => setTimeout(r, 15));

    expect(useSettingsStore.getState().settings.download_directory).toBe(nextUri);
    expect(useSettingsStore.getState().displayPath).toBe("/internal/LocalFluxNext");
  });

  it("clamps pageSlice automatically when list size shrinks below the current page", () => {
    const items = Array.from({ length: 12 }, (_, i) => i + 1);
    // Asking for page 4 when only 1 page exists clamps to page 0 instead of returning []
    expect(pageSlice(items, 4, 20)).toEqual(items);
    expect(pageSlice([], 2, 20)).toEqual([]);
  });

  it("preserves live progress and terminal state when download-update events arrive during enqueueBatch", async () => {
    await useDownloadStore.getState().init();

    let seq = 0;
    (window as any).DownloaderBridge = {
      startDownloadWithMeta: vi.fn((...args: any[]) => {
        const jobId = args[4] as string;
        seq++;
        // Simulate first job finishing immediately before the rest of the batch finishes enqueuing
        if (seq === 1) {
          emitMockEvent("download-update", {
            id: jobId,
            status: "completed",
            progress: 100,
            output_path: "/internal/LocalFlux/first.mp3",
          });
        } else if (seq === 2) {
          emitMockEvent("download-update", {
            id: jobId,
            status: "downloading",
            progress: 64.5,
            speed: "4.2 MB/s",
          });
        }
        return JSON.stringify({ id: jobId, status: "queued" });
      }),
      getActiveJobIds: vi.fn(() => "[]"),
    };

    await useDownloadStore.getState().enqueueBatch([
      {
        url: "https://open.spotify.com/track/t1",
        provider: "spotify",
        title: "Fast Track",
        author: "Artist 1",
        format: "mp3",
        quality: "best",
      },
      {
        url: "https://open.spotify.com/track/t2",
        provider: "spotify",
        title: "In-Flight Track",
        author: "Artist 2",
        format: "mp3",
        quality: "best",
      },
      {
        url: "https://open.spotify.com/track/t3",
        provider: "spotify",
        title: "Queued Track",
        author: "Artist 3",
        format: "mp3",
        quality: "best",
      },
    ]);

    const { activeJobs, history } = useDownloadStore.getState();
    // Completed job #1 must NOT be resurrected into activeJobs!
    expect(activeJobs.find((j) => j.title === "Fast Track")).toBeUndefined();
    expect(history.find((j) => j.title === "Fast Track")?.status).toBe("completed");
    expect(history.find((j) => j.title === "Fast Track")?.progress).toBe(100);

    // In-flight job #2 must preserve its live 64.5% downloading state!
    const inFlight = activeJobs.find((j) => j.title === "In-Flight Track");
    expect(inFlight?.status).toBe("downloading");
    expect(inFlight?.progress).toBe(64.5);

    // Queued job #3 stays queued in activeJobs
    expect(activeJobs.find((j) => j.title === "Queued Track")?.status).toBe("queued");

    // Verify safeInvoke fallback still works cleanly
    const sys = await safeInvoke<{ ytdlp_available: boolean }>("get_system_info");
    expect(sys).toBeDefined();
  });
});
