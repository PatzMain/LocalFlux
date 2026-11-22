import { describe, it, expect, beforeEach, vi } from "vitest";
import { parseSpotifyUrl } from "../../providers/spotify/parser";
import { extractYouTubeVideoId } from "../../providers/youtube";
import { isTikTokVideoUrl, extractTikTokVideoId } from "../../providers/tiktok";
import { TwitterXProvider } from "../../providers/twitter";
import { DirectMediaProvider } from "../../providers/direct";
import { extractMediaUrlFromText, extractMediaUrlsFromText } from "../../utils/clipboard";
import { safeInvoke } from "../../utils/ipc";
import { useDownloadStore, MAX_HISTORY_ITEMS } from "../../stores/downloadStore";

describe("v0.5.0 Upgrade: Converters, Cover Art IPC, Multi-Link Batch & RAM Caps", () => {
  beforeEach(() => {
    (globalThis as any).window = globalThis;
    delete (window as any).DownloaderBridge;
    useDownloadStore.setState({ activeJobs: [], history: [], loading: false, error: null });
  });

  it("parses internationalized Spotify URLs (intl-xx)", () => {
    expect(parseSpotifyUrl("https://open.spotify.com/intl-en/track/4cOdK2wGLETKBW3PvgPWqT")).toEqual({
      type: "track",
      id: "4cOdK2wGLETKBW3PvgPWqT",
    });
    expect(parseSpotifyUrl("https://open.spotify.com/intl-es/playlist/37i9dQZF1DXcBWIGoYBM5M")).toEqual({
      type: "playlist",
      id: "37i9dQZF1DXcBWIGoYBM5M",
    });
  });

  it("extracts YouTube video IDs from /live/ and /v/ URLs", () => {
    expect(extractYouTubeVideoId("https://www.youtube.com/live/dQw4w9WgXcQ?si=abc")).toBe("dQw4w9WgXcQ");
    expect(extractYouTubeVideoId("https://www.youtube.com/v/dQw4w9WgXcQ")).toBe("dQw4w9WgXcQ");
  });

  it("handles TikTok /photo/ and /t/ links", () => {
    expect(isTikTokVideoUrl("https://www.tiktok.com/@creator/photo/7301234567890123456")).toBe(true);
    expect(extractTikTokVideoId("https://www.tiktok.com/@creator/photo/7301234567890123456")).toBe("7301234567890123456");
    expect(isTikTokVideoUrl("https://www.tiktok.com/t/ZT8abc123/")).toBe(true);
  });

  it("handles Twitter/X mobile.x.com, fxtwitter.com, and vxtwitter.com", () => {
    const provider = new TwitterXProvider();
    expect(provider.canHandle(new URL("https://mobile.x.com/user/status/1234567890"))).toBe(true);
    expect(provider.canHandle(new URL("https://fxtwitter.com/user/status/1234567890"))).toBe(true);
    expect(provider.canHandle(new URL("https://vxtwitter.com/user/status/1234567890"))).toBe(true);
  });

  it("handles expanded Direct Media formats", () => {
    const provider = new DirectMediaProvider();
    expect(provider.canHandle(new URL("https://cdn.example.com/audio/song.aac?token=1"))).toBe(true);
    expect(provider.canHandle(new URL("https://cdn.example.com/audio/song.opus"))).toBe(true);
    expect(provider.canHandle(new URL("https://cdn.example.com/video/movie.mkv"))).toBe(true);
    expect(provider.canHandle(new URL("https://cdn.example.com/video/clip.mov"))).toBe(true);
  });

  it("extracts single and deduplicated multi-link batches from share text", () => {
    expect(extractMediaUrlFromText("Listen to this: https://open.spotify.com/track/abc123.")).toBe(
      "https://open.spotify.com/track/abc123"
    );

    const multi = extractMediaUrlsFromText(`
      Track 1: https://open.spotify.com/track/111111
      Track 2: https://youtu.be/dQw4w9WgXcQ!
      Duplicate: https://youtu.be/dQw4w9WgXcQ
      TikTok: https://www.tiktok.com/@u/video/7301234567890123456
    `);
    expect(multi).toEqual([
      "https://open.spotify.com/track/111111",
      "https://youtu.be/dQw4w9WgXcQ",
      "https://www.tiktok.com/@u/video/7301234567890123456",
    ]);
  });

  it("passes cover artwork thumbnail in Android DownloaderBridge meta JSON and supports cancel_all_downloads", async () => {
    const startSpy = vi.fn((..._args: any[]) => JSON.stringify({ id: "job-test", status: "queued" }));
    const cancelAllSpy = vi.fn(() => true);
    const clipSpy = vi.fn(() => JSON.stringify({ ok: true, text: "https://youtu.be/dQw4w9WgXcQ" }));

    (window as any).DownloaderBridge = {
      startDownloadWithMeta: startSpy,
      cancelAllDownloads: cancelAllSpy,
      readClipboard: clipSpy,
      getActiveJobIds: () => "[]",
    };

    await safeInvoke("start_download", {
      request: {
        url: "https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT",
        provider: "spotify",
        title: "Never Gonna Give You Up",
        author: "Rick Astley",
        album: "Whenever You Need Somebody",
        thumbnail: "https://i.scdn.co/image/ab67616d0000b273cover",
        format: "mp3",
        quality: "best",
        output_dir: "content://tree/music",
      },
    });

    expect(startSpy).toHaveBeenCalledTimes(1);
    const metaJson = startSpy.mock.calls[0][5];
    const parsedMeta = JSON.parse(metaJson);
    expect(parsedMeta.thumbnail).toBe("https://i.scdn.co/image/ab67616d0000b273cover");
    expect(parsedMeta.title).toBe("Never Gonna Give You Up");
    expect(parsedMeta.author).toBe("Rick Astley");
    expect(parsedMeta.album).toBe("Whenever You Need Somebody");

    expect(await safeInvoke("cancel_all_downloads")).toBe(true);
    expect(cancelAllSpy).toHaveBeenCalledTimes(1);

    expect(await safeInvoke("read_clipboard")).toBe("https://youtu.be/dQw4w9WgXcQ");
    expect(clipSpy).toHaveBeenCalledTimes(1);
  });

  it("syncs batch enqueue, cancelAllDownloads, retryFailed, and caps history for low RAM", async () => {
    let counter = 0;
    (window as any).DownloaderBridge = {
      startDownloadWithMeta: vi.fn(() => JSON.stringify({ id: `j-${++counter}`, status: "queued" })),
      cancelAllDownloads: vi.fn(() => true),
      getActiveJobIds: () => "[]",
    };

    const store = useDownloadStore.getState();
    await store.enqueueBatch([
      {
        url: "https://open.spotify.com/track/1",
        provider: "spotify",
        title: "Song 1",
        author: "Artist 1",
        thumbnail: "https://i.scdn.co/image/1",
        format: "mp3",
        quality: "best",
      },
      {
        url: "https://youtu.be/dQw4w9WgXcQ",
        provider: "youtube",
        title: "Video 2",
        author: "Channel 2",
        thumbnail: "https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg",
        format: "mp4",
        quality: "high",
      },
    ]);

    expect(useDownloadStore.getState().activeJobs.length).toBe(2);
    expect(useDownloadStore.getState().activeJobs.every((j) => Boolean(j.thumbnail))).toBe(true);

    await useDownloadStore.getState().cancelAllDownloads();
    expect(useDownloadStore.getState().activeJobs.length).toBe(0);

    // Simulate failed job and verify retryFailed re-enqueues it with thumbnail preserved
    useDownloadStore.setState({
      history: Array.from({ length: MAX_HISTORY_ITEMS + 25 }, (_, i) => ({
        id: `hist-${i}`,
        source_url: `https://open.spotify.com/track/${i}`,
        provider: "spotify",
        title: `Track ${i}`,
        author: "Artist",
        thumbnail: `https://i.scdn.co/image/${i}`,
        requested_format: "mp3" as const,
        quality: "best" as const,
        status: i === 0 ? ("failed" as const) : ("completed" as const),
        progress: i === 0 ? 0 : 100,
        downloaded_bytes: 0,
        total_bytes: 0,
        speed: "0 B/s",
        eta: "--:--",
        created_at: new Date().toISOString(),
      })),
    });

    const retried = await useDownloadStore.getState().retryFailed();
    expect(retried).toBe(1);
    expect(useDownloadStore.getState().history.length).toBeLessThanOrEqual(MAX_HISTORY_ITEMS);
    expect(useDownloadStore.getState().activeJobs[0]?.thumbnail).toBe("https://i.scdn.co/image/0");
  });
});
