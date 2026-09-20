import { describe, it, expect } from "vitest";
import { registry } from "../../providers/registry";
import { SpotifyProvider } from "../../providers/spotify";
import { YouTubeProvider } from "../../providers/youtube";
import { DirectMediaProvider } from "../../providers/direct";

describe("Provider Engine & Registry", () => {
  it("registers default providers", () => {
    const all = registry.getAll();
    expect(all.length).toBeGreaterThanOrEqual(3);
    expect(registry.get("youtube")).toBeInstanceOf(YouTubeProvider);
    expect(registry.get("spotify")).toBeInstanceOf(SpotifyProvider);
    expect(registry.get("direct")).toBeInstanceOf(DirectMediaProvider);
  });

  it("canHandle method properly discriminates provider URLs", () => {
    const yt = new YouTubeProvider();
    expect(yt.canHandle(new URL("https://www.youtube.com/watch?v=12345"))).toBe(true);
    expect(yt.canHandle(new URL("https://youtu.be/12345"))).toBe(true);
    expect(yt.canHandle(new URL("https://open.spotify.com/track/12345"))).toBe(false);

    const sp = new SpotifyProvider();
    expect(sp.canHandle(new URL("https://open.spotify.com/track/12345"))).toBe(true);
    expect(sp.canHandle(new URL("https://open.spotify.com/album/12345"))).toBe(true);
    expect(sp.canHandle(new URL("https://youtube.com/watch?v=12345"))).toBe(false);

    const direct = new DirectMediaProvider();
    expect(direct.canHandle(new URL("https://cdn.site.com/video.mp4"))).toBe(true);
    expect(direct.canHandle(new URL("https://cdn.site.com/audio.mp3"))).toBe(true);
    expect(direct.canHandle(new URL("https://cdn.site.com/index.html"))).toBe(false);
  });

  it("spotify provider allows download initiation via IPC bridge", async () => {
    const sp = new SpotifyProvider();
    const res = await sp.download({
      url: "https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT",
      provider: "spotify",
      title: "Never Gonna Give You Up",
      author: "Rick Astley",
      format: "mp3",
      quality: "best",
    });
    expect(res.job).toBeDefined();
    expect(res.job.provider).toBe("spotify");
    expect(res.job.requested_format).toBe("mp3");
  });
});
