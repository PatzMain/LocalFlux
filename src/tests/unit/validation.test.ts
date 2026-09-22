import { describe, it, expect } from "vitest";
import { isValidUrl, detectProvider } from "../../utils/validation";

describe("URL Validation & Provider Detection", () => {
  it("validates standard and mobile URLs correctly", () => {
    expect(isValidUrl("https://www.youtube.com/watch?v=dQw4w9WgXcQ")).toBe(true);
    expect(isValidUrl("https://youtu.be/dQw4w9WgXcQ")).toBe(true);
    expect(isValidUrl("https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT")).toBe(true);
    expect(isValidUrl("https://x.com/LocalFluxApp/status/1789123456789012345")).toBe(true);
    expect(isValidUrl("https://www.tiktok.com/@user/video/7301234567890123456")).toBe(true);
    expect(isValidUrl("https://example.com/media/sample.mp4")).toBe(true);
    expect(isValidUrl("not-a-url")).toBe(false);
    expect(isValidUrl("ftp://invalid-proto.com/file.mp4")).toBe(false);
  });

  it("detects YouTube provider correctly across all URL formats", () => {
    const p1 = detectProvider("https://www.youtube.com/watch?v=dQw4w9WgXcQ");
    expect(p1?.id).toBe("youtube");

    const p2 = detectProvider("https://youtu.be/dQw4w9WgXcQ");
    expect(p2?.id).toBe("youtube");

    const p3 = detectProvider("https://m.youtube.com/watch?v=dQw4w9WgXcQ");
    expect(p3?.id).toBe("youtube");

    const p4 = detectProvider("https://music.youtube.com/watch?v=dQw4w9WgXcQ");
    expect(p4?.id).toBe("youtube");
  });

  it("detects Spotify provider correctly", () => {
    const p = detectProvider("https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT");
    expect(p?.id).toBe("spotify");
    expect(p?.name).toBe("Spotify");
  });

  it("detects Twitter/X provider across x.com, twitter.com, and t.co URLs", () => {
    const pX = detectProvider("https://x.com/LocalFluxApp/status/1789123456789012345");
    expect(pX?.id).toBe("twitter_x");
    expect(pX?.name).toBe("Twitter/X");

    const pTwitter = detectProvider("https://twitter.com/LocalFluxApp/status/1789123456789012345");
    expect(pTwitter?.id).toBe("twitter_x");

    const pTco = detectProvider("https://t.co/abC123xyz");
    expect(pTco?.id).toBe("twitter_x");
  });

  it("detects TikTok provider across standard, mobile, and short URLs", () => {
    const pDesktop = detectProvider("https://www.tiktok.com/@user/video/7301234567890123456");
    expect(pDesktop?.id).toBe("tiktok");
    expect(pDesktop?.name).toBe("TikTok");

    const pShortVm = detectProvider("https://vm.tiktok.com/ZMabcdefg/");
    expect(pShortVm?.id).toBe("tiktok");

    const pShortVt = detectProvider("https://vt.tiktok.com/ZMabcdefg/");
    expect(pShortVt?.id).toBe("tiktok");

    const pMobile = detectProvider("https://m.tiktok.com/v/7301234567890123456.html");
    expect(pMobile?.id).toBe("tiktok");
  });

  it("detects Direct Media provider for direct video and audio links", () => {
    const pVideo = detectProvider("https://example.com/assets/trailer.mp4");
    expect(pVideo?.id).toBe("direct");

    const pAudio = detectProvider("https://example.com/music/song.mp3");
    expect(pAudio?.id).toBe("direct");
  });

  it("returns null for unrecognized URLs", () => {
    expect(detectProvider("https://unknown-site.org/index.html")).toBeNull();
  });
});
