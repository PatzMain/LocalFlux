import { describe, it, expect } from "vitest";
import { registry } from "../../providers/registry";
import { sanitizeFilename } from "../../utils/sanitize";
import { formatDuration, formatBytes } from "../../utils/formatters";

describe("End-to-End Media Pipeline Integration", () => {
  it("resolves supported YouTube URL formats cleanly", async () => {
    const provider = registry.findProviderForUrl("https://www.youtube.com/watch?v=dQw4w9WgXcQ");
    expect(provider).toBeDefined();
    expect(provider?.id).toBe("youtube");
  });

  it("handles Spotify URL by parsing metadata and rejecting catalog ripping", async () => {
    const provider = registry.findProviderForUrl("https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT");
    expect(provider).toBeDefined();
    expect(provider?.id).toBe("spotify");

    const result = await provider?.download({
      url: "https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT",
      provider: "spotify",
      title: "Never Gonna Give You Up",
      author: "Rick Astley",
      format: "mp3",
      quality: "best",
    });

    expect(result?.job).toBeDefined();
    expect(result?.job.provider).toBe("spotify");
    expect(result?.job.requested_format).toBe("mp3");
  });

  it("handles Twitter/X URL with format selection for MP3 and MP4 downloads", async () => {
    const provider = registry.findProviderForUrl("https://x.com/LocalFluxApp/status/1789123456789012345");
    expect(provider).toBeDefined();
    expect(provider?.id).toBe("twitter_x");

    const info = await provider?.resolve("https://x.com/LocalFluxApp/status/1789123456789012345");
    expect(info?.provider).toBe("twitter_x");
    expect(info?.formats.length).toBeGreaterThan(0);

    const mp4Result = await provider?.download({
      url: "https://x.com/LocalFluxApp/status/1789123456789012345",
      provider: "twitter_x",
      title: "Social Clip",
      format: "mp4",
      quality: "best",
    });
    expect(mp4Result?.job.requested_format).toBe("mp4");

    const mp3Result = await provider?.download({
      url: "https://x.com/LocalFluxApp/status/1789123456789012345",
      provider: "twitter_x",
      title: "Social Clip Audio",
      format: "mp3",
      quality: "best",
    });
    expect(mp3Result?.job.requested_format).toBe("mp3");
  });

  it("handles TikTok URL with format selection for MP3 and MP4 downloads", async () => {
    const provider = registry.findProviderForUrl("https://www.tiktok.com/@user/video/7301234567890123456");
    expect(provider).toBeDefined();
    expect(provider?.id).toBe("tiktok");

    const info = await provider?.resolve("https://www.tiktok.com/@user/video/7301234567890123456");
    expect(info?.provider).toBe("tiktok");
    expect(info?.formats.length).toBeGreaterThan(0);

    const mp4Result = await provider?.download({
      url: "https://www.tiktok.com/@user/video/7301234567890123456",
      provider: "tiktok",
      title: "Dance Clip",
      format: "mp4",
      quality: "best",
    });
    expect(mp4Result?.job.requested_format).toBe("mp4");

    const mp3Result = await provider?.download({
      url: "https://www.tiktok.com/@user/video/7301234567890123456",
      provider: "tiktok",
      title: "Dance Audio",
      format: "mp3",
      quality: "best",
    });
    expect(mp3Result?.job.requested_format).toBe("mp3");
  });

  it("ensures sanitized file output names avoid dangerous path traversals", () => {
    const dirty = "../../sensitive/system/secret.mp4";
    const cleaned = sanitizeFilename(dirty);
    expect(cleaned).not.toContain("/");
    expect(cleaned).not.toContain("\\");
    expect(cleaned).not.toContain("..");
  });

  it("formats large media streams with bounded precision", () => {
    const duration = 7325; // 2h 2m 5s
    expect(formatDuration(duration)).toBe("2:02:05");

    const size = 154829312; // ~147.6 MB
    expect(formatBytes(size)).toBe("147.7 MB");
  });
});
