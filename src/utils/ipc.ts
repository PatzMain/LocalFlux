import { AppSettings, DownloadJob, DownloadRequest, MediaInfo, SystemInfo } from "../types";

/**
 * Checks if the Tauri native IPC runtime is accessible.
 */
export function isTauriAvailable(): boolean {
  if (typeof window === "undefined") return false;
  const w = window as any;
  return Boolean(
    w.__TAURI_INTERNALS__?.invoke ||
    w.__TAURI__?.core?.invoke ||
    (w.isTauri && w.__TAURI_INTERNALS__)
  );
}

// In-memory mock state for dev browser mode
const MOCK_STORAGE_KEY_JOBS = "localflux_mock_jobs";
const MOCK_STORAGE_KEY_SETTINGS = "localflux_mock_settings";

function getStoredMockJobs(): DownloadJob[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(MOCK_STORAGE_KEY_JOBS);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function saveStoredMockJobs(jobs: DownloadJob[]) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(MOCK_STORAGE_KEY_JOBS, JSON.stringify(jobs));
  } catch (e) {
    console.warn("Failed to persist mock jobs:", e);
  }
}

const activeTimers = new Map<string, NodeJS.Timeout[]>();

/**
 * Dispatches simulated mock events to listeners in the browser.
 */
export function emitMockEvent<T>(event: string, payload: T) {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(`mock-event-${event}`, { detail: payload }));
  }
}

let devEventSource: EventSource | null = null;

function initDevSse() {
  if (typeof window === "undefined" || typeof EventSource === "undefined") return;
  if (devEventSource || isTauriAvailable()) return;

  try {
    devEventSource = new EventSource("/api/dev-events");
    devEventSource.onmessage = (e) => {
      try {
        const data = JSON.parse(e.data);
        if (data?.event) {
          emitMockEvent(data.event, data.payload);
        }
      } catch {}
    };
    devEventSource.addEventListener("download-update", (e: any) => {
      try {
        const data = JSON.parse(e.data);
        emitMockEvent("download-update", data?.payload || data);
      } catch {}
    });
  } catch (err) {
    console.warn("[IPC] Dev event stream connection failed:", err);
  }
}

/**
 * Safe event listener supporting both native Tauri event listeners and browser dev mock events.
 */
// Direct callback listeners for Android native updates
type AndroidDownloadListener = (payload: any) => void;
const androidDownloadListeners = new Set<AndroidDownloadListener>();

export function registerAndroidDownloadListener(listener: AndroidDownloadListener): () => void {
  androidDownloadListeners.add(listener);
  return () => {
    androidDownloadListeners.delete(listener);
  };
}

/**
 * Checks if the native Android DownloaderBridge is accessible in the WebView.
 */
export function isAndroidDownloaderAvailable(): boolean {
  if (typeof window === "undefined") return false;
  return Boolean((window as any).DownloaderBridge);
}

export function hasDurableAndroidQueue(): boolean {
  return typeof window !== "undefined" && typeof (window as any).DownloaderBridge?.request === "function";
}

const androidRequests = new Map<string, {
  resolve: (value: any) => void;
  reject: (reason: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}>();

export function newDownloadId(): string {
  return `job-${globalThis.crypto?.randomUUID?.() || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`}`;
}

/** Resolves only after Android has committed the operation to durable storage. */
export function androidQueueRequest<T>(operation: string, args: Record<string, unknown> = {}): Promise<T> {
  setupAndroidBridgeHook();
  const id = newDownloadId();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      androidRequests.delete(id);
      reject(new Error("Android queue did not respond. Reopen Downloads to check the saved batch before retrying."));
    }, 30_000);
    androidRequests.set(id, { resolve, reject, timer });
    try {
      (window as any).DownloaderBridge.request(id, operation, JSON.stringify(args));
    } catch (error) {
      clearTimeout(timer);
      androidRequests.delete(id);
      reject(error instanceof Error ? error : new Error("Unable to contact Android download queue"));
    }
  });
}

// Global hook to dispatch Android native progress updates into LocalFlux event bus
export function setupAndroidBridgeHook() {
  if (typeof window !== "undefined") {
    (window as any).__onAndroidQueueReply = (reply: { id: string; result?: unknown; error?: string }) => {
      const pending = androidRequests.get(reply.id);
      if (!pending) return;
      androidRequests.delete(reply.id);
      clearTimeout(pending.timer);
      if (reply.error) pending.reject(new Error(reply.error));
      else pending.resolve(reply.result);
    };
    (window as any).__onAndroidQueueState = (payload: { needs_resume: boolean }) => {
      emitMockEvent("download-queue-state", payload);
    };
    (window as any).__onAndroidDownloadUpdate = (payload: any) => {
      // 1. Direct synchronous callback dispatch to registered listeners
      androidDownloadListeners.forEach((listener) => {
        try {
          listener(payload);
        } catch (err) {
          console.error("[IPC] Error in androidDownloadListener:", err);
        }
      });

      // 2. Dispatch DOM custom event
      emitMockEvent("download-update", payload);
    };
  }
}

setupAndroidBridgeHook();

/**
 * Safe event listener supporting native Tauri events, Android bridge updates, and browser mock events.
 */
export async function safeListen<T>(
  event: string,
  callback: (event: { payload: T }) => void
): Promise<() => void> {
  const unlisteners: (() => void)[] = [];

  // 1. Window DOM custom event (covers Android __onAndroidDownloadUpdate, dev mock, and SSE)
  if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
    const handler = (e: Event) => {
      const ce = e as CustomEvent<T>;
      callback({ payload: ce.detail });
    };
    const eventName = `mock-event-${event}`;
    window.addEventListener(eventName, handler);
    unlisteners.push(() => {
      window.removeEventListener(eventName, handler);
    });
  }

  // 2. Native Tauri event bus (Rust app.emit)
  if (isTauriAvailable()) {
    try {
      const { listen } = await import("@tauri-apps/api/event");
      const unlistenTauri = await listen<T>(event, callback);
      unlisteners.push(unlistenTauri);
    } catch (e) {
      console.warn(`[IPC] Tauri listen failed for '${event}':`, e);
    }
  } else {
    initDevSse();
  }

  return () => {
    for (const unlisten of unlisteners) {
      try {
        unlisten();
      } catch (err) {
        console.warn("[IPC] Error during unlisten:", err);
      }
    }
  };
}

/**
 * Updates the bundled Android yt-dlp binary in-app.
 */
export async function updateAndroidEngine(): Promise<{ success: boolean; version?: string; error?: string }> {
  if (isAndroidDownloaderAvailable()) {
    try {
      const raw = (window as any).DownloaderBridge.updateEngine();
      return JSON.parse(raw);
    } catch (e: any) {
      return { success: false, error: e?.message || "Failed to update engine" };
    }
  }
  return { success: false, error: "Not running on Android" };
}

/**
 * Safe invoke function that wraps Tauri's native invoke and falls back to a realistic
 * browser mock when running under `npm run dev` outside Tauri webviews.
 */
export async function safeInvoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  if (hasDurableAndroidQueue()) {
    if (cmd === "start_download") {
      const request = args?.request as DownloadRequest;
      const jobs = await androidQueueRequest<DownloadJob[]>("enqueue_batch", {
        requests: [{ ...request, id: request.id || newDownloadId() }],
      });
      return jobs[0] as T;
    }
    if (["enqueue_batch", "get_queue_snapshot", "migrate_downloads", "resume_downloads",
      "get_active_jobs", "get_history", "clear_history", "cancel_download", "get_download_diagnostics", "emergency_cleanup"].includes(cmd)) {
      return androidQueueRequest<T>(cmd, args);
    }
  }
  // 1. Android Native Downloader Bridge for bundled yt-dlp & FFmpeg
  if (isAndroidDownloaderAvailable()) {
    const bridge = (window as any).DownloaderBridge;

    if (cmd === "start_download") {
      const req = args?.request as DownloadRequest;
      const jobId = "job-" + Math.random().toString(36).substring(2, 9);
      try {
        const meta = JSON.stringify({
          provider: req.provider,
          title: req.title,
          author: req.author,
          album: req.album,
          thumbnail: req.thumbnail,
          keep_partial: req.keep_partial ?? true,
        });
        const resStr = bridge.startDownloadWithMeta
          ? bridge.startDownloadWithMeta(
              req.url,
              req.format,
              req.quality,
              req.output_dir || "",
              jobId,
              meta
            )
          : bridge.startDownload(
              req.url,
              req.format,
              req.quality,
              req.output_dir || "",
              jobId
            );
        const parsed = JSON.parse(resStr);
        const displayTitle = (req.author && req.title)
          ? `${req.author} - ${req.title}`
          : (req.title || "LocalFlux Media");

        return {
          id: jobId,
          source_url: req.url,
          provider: req.provider,
          title: displayTitle,
          author: req.author,
          thumbnail: req.thumbnail,
          requested_format: req.format,
          quality: req.quality,
          status: parsed.status || "queued",
          progress: 0,
          downloaded_bytes: 0,
          total_bytes: 0,
          speed: "0 MB/s",
          eta: "--:--",
          created_at: new Date().toISOString(),
        } as T;
      } catch (e: any) {
        console.error("[IPC] Android DownloaderBridge startDownload failed:", e);
      }
    }

    if (cmd === "cancel_download") {
      const jobId = (args?.jobId as string) || (args?.job_id as string) || "";
      try {
        const ok = bridge.cancelDownload(jobId);
        return ok as T;
      } catch (e) {
        console.error("[IPC] Android DownloaderBridge cancelDownload failed:", e);
      }
    }

    if (cmd === "get_system_info") {
      try {
        const raw = bridge.checkEngineStatus();
        const data = JSON.parse(raw);
        return {
          platform: data.platform || "Android (Bundled youtubedl-android)",
          ytdlp_available: data.ytdlp_available ?? true,
          ffmpeg_available: data.ffmpeg_available ?? true,
        } as T;
      } catch {}
    }

    if (cmd === "get_active_job_ids") {
      try {
        if (typeof bridge.getActiveJobIds === "function") {
          const raw = bridge.getActiveJobIds();
          return JSON.parse(raw) as T;
        }
      } catch (e) {
        console.error("[IPC] Android DownloaderBridge getActiveJobIds failed:", e);
      }
      return [] as T;
    }
  }

  // 2. Android SafBridge verification check
  if (cmd === "verify_storage_location") {
    const safBridge = typeof window !== "undefined" ? ((window as any).SafBridge || (window as any).AndroidSaf) : null;
    if (safBridge?.verifyStorageLocation) {
      try {
        const raw = safBridge.verifyStorageLocation(args?.path as string);
        return JSON.parse(raw) as T;
      } catch (e) {
        console.error("[IPC] Android SafBridge verifyStorageLocation failed:", e);
      }
    }

    if (typeof window !== "undefined" && ((window as any).SafBridge || (window as any).AndroidSaf || isAndroidDownloaderAvailable())) {
      const p = (args?.path as string) || "";
      return {
        accessible: Boolean(p.trim()),
        writable: Boolean(p.trim()),
        path: p,
        display_name: p ? (p.startsWith("content://") ? "Android SAF Storage" : p) : "No folder selected",
        is_saf: p.startsWith("content://"),
        error: p ? null : "No storage path specified",
      } as T;
    }
  }

  // 3. Native Tauri Desktop IPC
  if (isTauriAvailable()) {
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      return await invoke<T>(cmd, args);
    } catch (err: any) {
      if (
        err?.message?.includes("invoke") ||
        err?.message?.includes("undefined") ||
        err?.toString()?.includes("reading 'invoke'")
      ) {
        console.warn(`[IPC] Native Tauri invoke unavailable for '${cmd}', falling back to dev mock.`, err);
        return mockInvoke<T>(cmd, args);
      }
      throw err;
    }
  }

  return mockInvoke<T>(cmd, args);
}

/**
 * Comprehensive dev mock implementation for pure browser development.
 */
async function mockInvoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  // 1. Try real execution via local Node dev server if available (dev browser only, not on Android)
  if (typeof window !== "undefined" && typeof fetch !== "undefined" && !isAndroidDownloaderAvailable()) {
    try {
      initDevSse();
      const res = await fetch("/api/dev-ipc", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cmd, args }),
      });
      if (res.ok) {
        const data = await res.json();
        return data.result as T;
      }
    } catch {
      // Fall through to in-memory simulation if dev server endpoint is unreachable
    }
  }

  console.info(`[Dev Mock IPC] Executing command: ${cmd}`, args);

  switch (cmd) {
    case "resolve_media": {
      const url = (args?.url as string) || "";
      if (url.includes("spotify")) {
        const isCollection = url.includes("/album/") || url.includes("/playlist/");
        const isAlbum = url.includes("/album/");
        if (isCollection) {
          return {
            url,
            title: isAlbum ? "Mock Spotify Album" : "Mock Spotify Playlist",
            author: "Mock Artist",
            thumbnail: "https://images.unsplash.com/photo-1614680376593-902f749f7ffc?w=480&q=80",
            duration: 540,
            provider: "spotify",
            is_collection: true,
            collection_type: isAlbum ? "album" : "playlist",
            formats: [
              { format_id: "best-mp3", ext: "mp3" },
              { format_id: "high-mp3", ext: "mp3" },
              { format_id: "medium-mp3", ext: "mp3" },
            ],
            description: `${isAlbum ? "Album" : "Playlist"} • 3 tracks`,
            tracks: [
              {
                id: "mock-track-1",
                position: 1,
                title: "Cybernetic Horizon",
                artist: "Mock Artist",
                album: "Mock Spotify Album",
                duration_ms: 180000,
                thumbnail: "https://images.unsplash.com/photo-1614680376593-902f749f7ffc?w=480&q=80",
                selected: true,
              },
              {
                id: "mock-track-2",
                position: 2,
                title: "Neon Velocity",
                artist: "Mock Artist",
                album: "Mock Spotify Album",
                duration_ms: 160000,
                thumbnail: "https://images.unsplash.com/photo-1614680376593-902f749f7ffc?w=480&q=80",
                selected: true,
              },
              {
                id: "mock-track-3",
                position: 3,
                title: "Pulse Resonance",
                artist: "Mock Artist",
                album: "Mock Spotify Album",
                duration_ms: 200000,
                thumbnail: "https://images.unsplash.com/photo-1614680376593-902f749f7ffc?w=480&q=80",
                selected: true,
              },
            ],
          } as T;
        }

        return {
          url,
          title: "Mock Spotify Track",
          author: "Mock Artist",
          thumbnail: "https://images.unsplash.com/photo-1614680376593-902f749f7ffc?w=480&q=80",
          duration: 180,
          provider: "spotify",
          is_collection: false,
          formats: [
            { format_id: "best-mp3", ext: "mp3" },
            { format_id: "high-mp3", ext: "mp3" },
            { format_id: "medium-mp3", ext: "mp3" },
          ],
          description: "Track • Mock Artist - Mock Spotify Track",
        } as T;
      }

      // Twitter / X mock
      if (url.includes("twitter.com") || url.includes("x.com") || url.includes("t.co")) {
        const sMatch = url.match(/\/status(?:es)?\/(\d{5,25})/i);
        const statusId = sMatch ? sMatch[1] : "media";
        return {
          url,
          title: `Twitter/X Post (${statusId})`,
          author: "Twitter Creator",
          thumbnail: "https://images.unsplash.com/photo-1611605698335-8b1569810432?w=480&q=80",
          duration: 45,
          provider: "twitter_x",
          formats: [
            { format_id: "best-mp4", ext: "mp4", resolution: "720x1280 (Native)", note: "Native Resolution (720x1280)", vcodec: "h264", acodec: "aac", filesize: 15000000 },
            { format_id: "best-mp3", ext: "mp3", resolution: "Audio", note: "Direct Audio", vcodec: "none", acodec: "mp3", filesize: 2000000 },
          ],
          description: "Twitter/X media post",
        } as T;
      }

      // TikTok mock
      if (url.includes("tiktok.com")) {
        const tMatch = url.match(/\/(?:video|t|v)\/(\d{5,25})/i);
        const videoId = tMatch ? tMatch[1] : "video";
        return {
          url,
          title: `TikTok Video (${videoId})`,
          author: "TikTok Creator",
          thumbnail: "https://images.unsplash.com/photo-1611162617474-5b21e879e113?w=480&q=80",
          duration: 30,
          provider: "tiktok",
          formats: [
            { format_id: "best-mp4", ext: "mp4", resolution: "1080x1920 (Native)", note: "Native Resolution (1080x1920)", vcodec: "h264", acodec: "aac", filesize: 20000000 },
            { format_id: "best-mp3", ext: "mp3", resolution: "Audio", note: "Direct Audio", vcodec: "none", acodec: "mp3", filesize: 1500000 },
          ],
          description: "TikTok video",
        } as T;
      }

      // Twitch mock
      if (url.includes("twitch.tv")) {
        const vMatch = url.match(/(?:videos\/)(\d+)/i);
        const cMatch = url.match(/(?:clips\.twitch\.tv\/|clip\/)([a-zA-Z0-9_-]+)/i);
        const id = vMatch ? vMatch[1] : (cMatch ? cMatch[1] : "media");
        const isVod = Boolean(vMatch);
        return {
          url,
          title: isVod ? `Twitch VOD (${id})` : `Twitch Clip (${id})`,
          author: "Twitch Streamer",
          thumbnail: "https://images.unsplash.com/photo-1542751371-adc38448a05e?w=480&q=80",
          duration: isVod ? 3600 : 30,
          provider: "twitch",
          formats: [
            { format_id: "best-mp4", ext: "mp4", resolution: "1080p60 (Source)", filesize: 50000000 },
            { format_id: "best-mp3", ext: "mp3", resolution: "Audio Only", filesize: 5000000 },
          ],
          description: "Twitch broadcast stream",
        } as T;
      }

      // YouTube or generic media mock
      const isYt = url.includes("youtu");
      const vMatch = url.match(/[?&]v=([a-zA-Z0-9_-]{11})/) || url.match(/youtu\.be\/([a-zA-Z0-9_-]{11})/) || url.match(/shorts\/([a-zA-Z0-9_-]{11})/);
      const videoId = vMatch ? vMatch[1] : (url.includes("v=") ? url.split("v=")[1].slice(0, 11) : url.split("/").pop() || "demo-video");

      const mediaInfo: MediaInfo = {
        url,
        title: isYt ? `YouTube Media (${videoId})` : `LocalFlux Demo Media (${videoId})`,
        thumbnail: isYt ? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg` : "https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?w=480&q=80",
        duration: 215,
        provider: isYt ? "youtube" : "direct",
        formats: [
          {
            format_id: "best-mp4",
            ext: "mp4",
            resolution: "1080p",
            vcodec: "h264",
            acodec: "aac",
            filesize: 45200000,
          },
          {
            format_id: "720-mp4",
            ext: "mp4",
            resolution: "720p",
            vcodec: "h264",
            acodec: "aac",
            filesize: 24100000,
          },
          {
            format_id: "best-mp3",
            ext: "mp3",
            vcodec: "none",
            acodec: "mp3",
            filesize: 6400000,
          },
        ],
      };

      return mediaInfo as T;
    }

    case "start_download": {
      const req = args?.request as DownloadRequest;
      const jobId = "job-" + Math.random().toString(36).substring(2, 9);
      const isAudio = req.format === "mp3";
      const totalBytes = isAudio ? 6400000 : 45200000;

      const job: DownloadJob = {
        id: jobId,
        source_url: req.url,
        provider: req.provider,
        title: req.title || `LocalFlux Download (${req.format.toUpperCase()})`,
        author: req.author,
        thumbnail: req.thumbnail,
        requested_format: req.format,
        quality: req.quality,
        status: "queued",
        progress: 0,
        downloaded_bytes: 0,
        total_bytes: totalBytes,
        speed: "0 MB/s",
        eta: "Calculating...",
        output_path: `/storage/emulated/0/Download/LocalFlux-${jobId}.${req.format}`,
        created_at: new Date().toISOString(),
      };

      const existing = getStoredMockJobs();
      saveStoredMockJobs([job, ...existing.filter((j) => j.id !== jobId)]);
      emitMockEvent("download-update", job);

      // Simulate download progress steps
      const timeouts: NodeJS.Timeout[] = [];

      // Step 1: Resolving
      timeouts.push(
        setTimeout(() => {
          job.status = "resolving";
          job.progress = 5;
          saveStoredMockJobs([job, ...getStoredMockJobs().filter((j) => j.id !== jobId)]);
          emitMockEvent("download-update", { ...job });
        }, 600)
      );

      // Step 2: Downloading
      for (let p = 10; p <= 85; p += 15) {
        timeouts.push(
          setTimeout(() => {
            job.status = "downloading";
            job.progress = p;
            job.downloaded_bytes = Math.round((totalBytes * p) / 100);
            job.speed = "3.8 MB/s";
            job.eta = `${Math.max(1, Math.round((100 - p) / 15))}s`;
            saveStoredMockJobs([job, ...getStoredMockJobs().filter((j) => j.id !== jobId)]);
            emitMockEvent("download-update", { ...job });
          }, 800 + p * 40)
        );
      }

      // Step 3: Converting / Merging
      timeouts.push(
        setTimeout(() => {
          job.status = "converting";
          job.progress = 95;
          job.speed = "Transcoding...";
          job.eta = "Finalizing";
          saveStoredMockJobs([job, ...getStoredMockJobs().filter((j) => j.id !== jobId)]);
          emitMockEvent("download-update", { ...job });
        }, 4600)
      );

      // Step 4: Completed
      timeouts.push(
        setTimeout(() => {
          job.status = "completed";
          job.progress = 100;
          job.downloaded_bytes = totalBytes;
          job.speed = "Done";
          job.eta = "0s";
          job.completed_at = new Date().toISOString();
          saveStoredMockJobs([job, ...getStoredMockJobs().filter((j) => j.id !== jobId)]);
          emitMockEvent("download-update", { ...job });
          activeTimers.delete(jobId);
        }, 5800)
      );

      activeTimers.set(jobId, timeouts);
      return job as T;
    }

    case "cancel_download": {
      const jobId = args?.jobId as string;
      const timers = activeTimers.get(jobId);
      if (timers) {
        timers.forEach(clearTimeout);
        activeTimers.delete(jobId);
      }

      const all = getStoredMockJobs();
      const target = all.find((j) => j.id === jobId);
      if (target) {
        target.status = "cancelled";
        if (target.downloaded_bytes >= 1_000_000) {
          const ext = target.requested_format || "mp4";
          target.output_path = `/storage/emulated/0/Download/[Partial] ${target.title.replace(/[\\/*?:"<>|]/g, "_")}.${ext}`;
          target.error = "Cancelled by user (Partial saved)";
        } else {
          target.output_path = undefined;
          target.error = "Cancelled by user";
        }
        saveStoredMockJobs(all);
        emitMockEvent("download-update", { ...target });
      }
      return undefined as T;
    }

    case "get_active_jobs": {
      const all = getStoredMockJobs();
      const active = all.filter((j) =>
        ["queued", "resolving", "downloading", "converting"].includes(j.status)
      );
      return active as T;
    }

    case "get_history": {
      const all = getStoredMockJobs();
      return all as T;
    }

    case "clear_history": {
      const jobId = args?.jobId as string | undefined;
      if (jobId) {
        const remaining = getStoredMockJobs().filter((j) => j.id !== jobId);
        saveStoredMockJobs(remaining);
      } else {
        const active = getStoredMockJobs().filter((j) =>
          ["queued", "resolving", "downloading", "converting"].includes(j.status)
        );
        saveStoredMockJobs(active);
      }
      return undefined as T;
    }

    case "get_settings": {
      try {
        const raw = localStorage.getItem(MOCK_STORAGE_KEY_SETTINGS);
        if (raw) return JSON.parse(raw) as T;
      } catch {}
      const defaultSettings: AppSettings = {
        download_directory: "",
        max_concurrent_downloads: 1,
        auto_cleanup_temp: true,
      };
      return defaultSettings as T;
    }

    case "save_settings": {
      const s = args?.settings as AppSettings;
      try {
        localStorage.setItem(MOCK_STORAGE_KEY_SETTINGS, JSON.stringify(s));
      } catch {}
      return undefined as T;
    }

    case "get_system_info": {
      const info: SystemInfo = {
        platform: "browser-dev (Simulation Mode)",
        ytdlp_available: true,
        ffmpeg_available: true,
      };
      return info as T;
    }

    case "get_directory_presets": {
      return [] as T;
    }

    case "select_download_directory": {
      return null as T;
    }

    case "verify_storage_location": {
      const targetPath = (args?.path as string) || "";
      if (!targetPath) {
        return {
          accessible: false,
          writable: false,
          path: "",
          display_name: "No folder selected",
          is_saf: false,
          error: null,
        } as T;
      }
      const isSaf = targetPath.startsWith("content://");
      let displayName = "No folder selected";
      if (isSaf) {
        const decoded = decodeURIComponent(targetPath);
        const treeIdx = decoded.indexOf("/tree/");
        const docIdx = decoded.indexOf("/document/");
        const targetSegment = treeIdx !== -1
          ? decoded.substring(treeIdx + 6)
          : (docIdx !== -1 ? decoded.substring(docIdx + 10) : decoded);

        if (targetSegment.includes(":")) {
          const colonIdx = targetSegment.indexOf(":");
          const volume = targetSegment.substring(0, colonIdx).replace(/^.*\//, "");
          const relative = targetSegment.substring(colonIdx + 1).replace(/^\/+|\/+$/g, "");
          const folderName = relative ? relative.substring(relative.lastIndexOf("/") + 1) : "";
          displayName = volume.toLowerCase() === "primary"
            ? (folderName ? `/internal/${folderName}` : "/internal")
            : (folderName ? `/sdcard/${folderName}` : "/sdcard");
        } else {
          const name = targetSegment.substring(targetSegment.lastIndexOf("/") + 1).replace(/^\/+|\/+$/g, "");
          displayName = name ? `/internal/${name}` : "/internal";
        }
      } else {
        const normalized = targetPath.replace(/\\/g, "/").replace(/\/+$/, "");
        const folderName = normalized.substring(normalized.lastIndexOf("/") + 1);
        displayName = folderName ? `/internal/${folderName}` : "/internal";
      }

      return {
        accessible: true,
        writable: true,
        path: targetPath,
        display_name: displayName,
        is_saf: isSaf,
        error: null,
      } as T;
    }

    case "emergency_cleanup": {
      activeTimers.forEach((timers) => timers.forEach(clearTimeout));
      activeTimers.clear();
      saveStoredMockJobs([]);
      return undefined as T;
    }

    case "install_update": {
      console.info("[Dev Mock] Simulated APK installer invocation for path:", args?.filePath);
      return true as T;
    }

    default: {
      console.warn(`[Dev Mock] Unhandled mock command: ${cmd}`);
      return null as T;
    }
  }
}
