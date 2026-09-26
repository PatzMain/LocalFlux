import { describe, it, expect } from "vitest";
import { registry } from "../../providers/registry";
import { SpotifyProvider } from "../../providers/spotify";
import { YouTubeProvider } from "../../providers/youtube";
import { DirectMediaProvider } from "../../providers/direct";
import { TwitterXProvider, extractTwitterStatusId, isTwitterStatusUrl } from "../../providers/twitter";
import { TikTokProvider, extractTikTokVideoId, isTikTokVideoUrl, normalizeTikTokUrl } from "../../providers/tiktok";
import { TwitchProvider } from "../../providers/twitch";

describe("Provider Engine & Registry", () => {
  it("registers all default providers including Twitter/X, TikTok, and Twitch", () => {
    const all = registry.getAll();
    expect(all.length).toBeGreaterThanOrEqual(6);
    expect(registry.get("youtube")).toBeInstanceOf(YouTubeProvider);
    expect(registry.get("spotify")).toBeInstanceOf(SpotifyProvider);
    expect(registry.get("twitter_x")).toBeInstanceOf(TwitterXProvider);
    expect(registry.get("tiktok")).toBeInstanceOf(TikTokProvider);
    expect(registry.get("twitch")).toBeInstanceOf(TwitchProvider);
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

    const tx = new TwitterXProvider();
    expect(tx.canHandle(new URL("https://x.com/LocalFluxApp/status/1234567890123456789"))).toBe(true);
    expect(tx.canHandle(new URL("https://twitter.com/LocalFluxApp/status/1234567890123456789"))).toBe(true);
    expect(tx.canHandle(new URL("https://mobile.twitter.com/user/status/1234567890123456789"))).toBe(true);
    expect(tx.canHandle(new URL("https://t.co/abcXYZ123"))).toBe(true);
    expect(tx.canHandle(new URL("https://youtube.com/watch?v=12345"))).toBe(false);

    const tt = new TikTokProvider();
    expect(tt.canHandle(new URL("https://www.tiktok.com/@user/video/7301234567890123456"))).toBe(true);
    expect(tt.canHandle(new URL("https://vm.tiktok.com/ZMabcdefg/"))).toBe(true);
    expect(tt.canHandle(new URL("https://vt.tiktok.com/ZMabcdefg/"))).toBe(true);
    expect(tt.canHandle(new URL("https://m.tiktok.com/v/7301234567890123456.html"))).toBe(true);
    expect(tt.canHandle(new URL("https://x.com/user/status/12345"))).toBe(false);

    const direct = new DirectMediaProvider();
    expect(direct.canHandle(new URL("https://cdn.site.com/video.mp4"))).toBe(true);
    expect(direct.canHandle(new URL("https://cdn.site.com/audio.mp3"))).toBe(true);
    expect(direct.canHandle(new URL("https://cdn.site.com/index.html"))).toBe(false);
  });

  describe("Twitter/X Provider Details", () => {
    it("extracts status IDs from various URL formats", () => {
      expect(extractTwitterStatusId("https://x.com/user/status/1789123456789012345")).toBe("1789123456789012345");
      expect(extractTwitterStatusId("https://twitter.com/user/status/1789123456789012345?s=20")).toBe("1789123456789012345");
      expect(extractTwitterStatusId("https://twitter.com/user/status/1789123456789012345/video/1")).toBe("1789123456789012345");
      expect(extractTwitterStatusId("https://x.com/user")).toBeNull();
    });

    it("identifies valid tweet status URLs vs profiles", () => {
      expect(isTwitterStatusUrl("https://x.com/user/status/1789123456789012345")).toBe(true);
      expect(isTwitterStatusUrl("https://t.co/abC123xyz")).toBe(true);
      expect(isTwitterStatusUrl("https://x.com/user")).toBe(false);
      expect(isTwitterStatusUrl("https://twitter.com/home")).toBe(false);
    });

    it("rejects non-status URLs when resolving", async () => {
      const tx = new TwitterXProvider();
      await expect(tx.resolve("https://x.com/someuser")).rejects.toThrow(/does not point to a specific Twitter\/X post/);
    });

    it("resolves valid status URL returning both MP3 and MP4 formats with native resolution info", async () => {
      const tx = new TwitterXProvider();
      const info = await tx.resolve("https://x.com/user/status/1789123456789012345");
      expect(info.provider).toBe("twitter_x");
      expect(info.title).toContain("1789123456789012345");
      const mp4Format = info.formats.find((f) => f.ext === "mp4");
      const mp3Format = info.formats.find((f) => f.ext === "mp3");
      expect(mp4Format).toBeDefined();
      expect(mp3Format).toBeDefined();
      // Should preserve native aspect ratio / original resolution without hardcoded 1080p-only degradation
      expect(mp4Format?.resolution).toBeDefined();
      expect(mp4Format?.resolution?.toLowerCase()).toMatch(/native|original|\d+x\d+/);
    });
  });

  describe("TikTok Provider Details", () => {
    it("extracts video IDs from desktop and mobile URLs", () => {
      expect(extractTikTokVideoId("https://www.tiktok.com/@user/video/7301234567890123456")).toBe("7301234567890123456");
      expect(extractTikTokVideoId("https://www.tiktok.com/@user/t/7301234567890123456")).toBe("7301234567890123456");
      expect(extractTikTokVideoId("https://m.tiktok.com/v/7301234567890123456.html")).toBe("7301234567890123456");
      expect(extractTikTokVideoId("https://www.tiktok.com/@user")).toBeNull();
    });

    it("identifies valid TikTok video URLs vs profile pages", () => {
      expect(isTikTokVideoUrl("https://www.tiktok.com/@user/video/7301234567890123456")).toBe(true);
      expect(isTikTokVideoUrl("https://vm.tiktok.com/ZMabcdefg/")).toBe(true);
      expect(isTikTokVideoUrl("https://vt.tiktok.com/ZMabcdefg/")).toBe(true);
      expect(isTikTokVideoUrl("https://www.tiktok.com/t/ZT8abc123/")).toBe(true);
      expect(isTikTokVideoUrl("https://www.tiktok.com/@user")).toBe(false);
      expect(isTikTokVideoUrl("https://www.tiktok.com/explore")).toBe(false);
    });

    it("normalizes video URLs to canonical web form", () => {
      expect(normalizeTikTokUrl("https://www.tiktok.com/@user/video/7301234567890123456")).toBe(
        "https://www.tiktok.com/video/7301234567890123456"
      );
      expect(normalizeTikTokUrl("https://vm.tiktok.com/ZMabcdefg/")).toBe("https://vm.tiktok.com/ZMabcdefg/");
      expect(normalizeTikTokUrl("https://www.tiktok.com/t/ZT8abc123/")).toBe("https://www.tiktok.com/t/ZT8abc123/");
    });

    it("rejects non-video URLs when resolving", async () => {
      const tt = new TikTokProvider();
      await expect(tt.resolve("https://www.tiktok.com/@someuser")).rejects.toThrow(/does not point to a specific TikTok video/);
    });

    it("resolves valid video URL returning both MP3 and MP4 formats with native resolution info", async () => {
      const tt = new TikTokProvider();
      const info = await tt.resolve("https://www.tiktok.com/@user/video/7301234567890123456");
      expect(info.provider).toBe("tiktok");
      expect(info.title).toContain("7301234567890123456");
      const mp4Format = info.formats.find((f) => f.ext === "mp4");
      const mp3Format = info.formats.find((f) => f.ext === "mp3");
      expect(mp4Format).toBeDefined();
      expect(mp3Format).toBeDefined();
      // Should preserve native resolution without hardcoded 1080p restriction
      expect(mp4Format?.resolution).toBeDefined();
      expect(mp4Format?.resolution?.toLowerCase()).toMatch(/native|original|\d+x\d+/);
    });
  });

  it("allows download initiation via IPC bridge", async () => {
    const tx = new TwitterXProvider();
    const res = await tx.download({
      url: "https://x.com/user/status/1789123456789012345",
      provider: "twitter_x",
      title: "Twitter Video",
      format: "mp4",
      quality: "best",
    });
    expect(res.job).toBeDefined();
    expect(res.job.provider).toBe("twitter_x");
  });
});
