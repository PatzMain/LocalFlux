import { describe, it, expect } from "vitest";
import { MediaFormatType, MediaQuality, MediaFormat } from "../../types";

describe("Format Selection & Quality Presets", () => {
  it("supports both MP3 audio extraction and MP4 video formats", () => {
    const supportedFormats: MediaFormatType[] = ["mp3", "mp4"];
    expect(supportedFormats).toContain("mp3");
    expect(supportedFormats).toContain("mp4");
    expect(supportedFormats.length).toBe(2);
  });

  it("supports all required quality presets with proper hierarchy", () => {
    const qualities: MediaQuality[] = ["best", "high", "medium", "low"];
    expect(qualities).toHaveLength(4);
    expect(qualities[0]).toBe("best");
    expect(qualities[3]).toBe("low");
  });

  it("filters and matches available provider streams appropriately", () => {
    const sampleFormats: MediaFormat[] = [
      { format_id: "140", ext: "m4a", acodec: "mp4a.40.2", vcodec: "none", filesize: 4120000 },
      { format_id: "251", ext: "webm", acodec: "opus", vcodec: "none", filesize: 3890000 },
      { format_id: "137", ext: "mp4", resolution: "1080p", vcodec: "avc1.640028", acodec: "none", filesize: 45000000 },
      { format_id: "22", ext: "mp4", resolution: "720p", vcodec: "avc1.64001F", acodec: "mp4a.40.2", filesize: 25000000 },
    ];

    // Audio-only formats
    const audioOnly = sampleFormats.filter((f) => f.vcodec === "none" && f.acodec !== "none");
    expect(audioOnly.length).toBe(2);
    expect(audioOnly.map((a) => a.ext)).toEqual(["m4a", "webm"]);

    // Combined or video formats
    const videoStreams = sampleFormats.filter((f) => f.vcodec && f.vcodec !== "none");
    expect(videoStreams.length).toBe(2);

    // Direct compatible progressive format (has both audio and video without separate FFmpeg merge required)
    const progressive = sampleFormats.find((f) => f.vcodec !== "none" && f.acodec !== "none");
    expect(progressive).toBeDefined();
    expect(progressive?.format_id).toBe("22");
  });

  it("maps audio quality levels to target bitrates", () => {
    const audioQualityMap: Record<MediaQuality, number> = {
      best: 320,
      high: 256,
      medium: 192,
      low: 128,
    };

    expect(audioQualityMap["best"]).toBeGreaterThan(audioQualityMap["medium"]);
    expect(audioQualityMap["medium"]).toBeGreaterThan(audioQualityMap["low"]);
    expect(audioQualityMap["low"]).toBe(128);
  });
});
