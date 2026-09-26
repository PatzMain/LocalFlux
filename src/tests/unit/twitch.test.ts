import { describe, it, expect, vi } from "vitest";
import { registry } from "../../providers/registry";
import {
  TwitchProvider,
  extractTwitchMedia,
  isTwitchUrl,
  normalizeTwitchUrl,
  parseTwitchMasterPlaylist,
} from "../../providers/twitch";

describe("Twitch Provider & Parser", () => {
  it("registers Twitch in the ProviderRegistry", () => {
    const provider = registry.get("twitch");
    expect(provider).toBeDefined();
    expect(provider).toBeInstanceOf(TwitchProvider);
    expect(provider?.name).toBe("Twitch");
  });

  describe("URL Recognition and Extraction", () => {
    it("extracts VOD IDs correctly from all Twitch URL variations", () => {
      // Canonical desktop VOD
      expect(isTwitchUrl("https://www.twitch.tv/videos/2882888067")).toBe(true);
      expect(extractTwitchMedia("https://www.twitch.tv/videos/2882888067")).toEqual({
        type: "vod",
        id: "2882888067",
      });

      // Mobile app share link with query parameter (?sr=a)
      expect(isTwitchUrl("https://www.twitch.tv/crelly/v/2882124660?sr=a")).toBe(true);
      expect(extractTwitchMedia("https://www.twitch.tv/crelly/v/2882124660?sr=a")).toEqual({
        type: "vod",
        id: "2882124660",
      });

      // Channel video path
      expect(extractTwitchMedia("https://www.twitch.tv/crelly/video/2882124660")).toEqual({
        type: "vod",
        id: "2882124660",
      });

      // Mobile subdomain (m.twitch.tv)
      expect(extractTwitchMedia("https://m.twitch.tv/crelly/v/2882124660")).toEqual({
        type: "vod",
        id: "2882124660",
      });
      expect(extractTwitchMedia("https://m.twitch.tv/videos/2882124660")).toEqual({
        type: "vod",
        id: "2882124660",
      });

      // Embedded player
      expect(extractTwitchMedia("https://player.twitch.tv/?video=2882124660")).toEqual({
        type: "vod",
        id: "2882124660",
      });
      expect(extractTwitchMedia("https://player.twitch.tv/?video=v2882124660&autoplay=false")).toEqual({
        type: "vod",
        id: "2882124660",
      });

      // Schedule VOD link
      expect(extractTwitchMedia("https://www.twitch.tv/crelly/schedule?vodID=2882124660")).toEqual({
        type: "vod",
        id: "2882124660",
      });

      expect(isTwitchUrl("https://twitch.tv/videos/123456789?filter=archives")).toBe(true);
      expect(extractTwitchMedia("https://twitch.tv/videos/123456789?filter=archives")).toEqual({
        type: "vod",
        id: "123456789",
      });
    });

    it("extracts Clip slugs correctly from clips domain and channel URLs", () => {
      expect(
        extractTwitchMedia("https://clips.twitch.tv/TangentialBillowingJalapenoYee-ccA2oB1pEYh4CHWJ")
      ).toEqual({
        type: "clip",
        slug: "TangentialBillowingJalapenoYee-ccA2oB1pEYh4CHWJ",
      });

      expect(
        extractTwitchMedia(
          "https://www.twitch.tv/shroud/clip/TangentialBillowingJalapenoYee-ccA2oB1pEYh4CHWJ"
        )
      ).toEqual({
        type: "clip",
        slug: "TangentialBillowingJalapenoYee-ccA2oB1pEYh4CHWJ",
      });

      expect(
        extractTwitchMedia(
          "https://m.twitch.tv/shroud/clip/TangentialBillowingJalapenoYee-ccA2oB1pEYh4CHWJ?filter=clips"
        )
      ).toEqual({
        type: "clip",
        slug: "TangentialBillowingJalapenoYee-ccA2oB1pEYh4CHWJ",
      });
    });

    it("rejects non-video Twitch URLs and other platforms", () => {
      expect(extractTwitchMedia("https://www.twitch.tv/shroud")).toBeNull();
      expect(extractTwitchMedia("https://www.twitch.tv/crelly")).toBeNull();
      expect(extractTwitchMedia("https://www.twitch.tv/directory")).toBeNull();
      expect(extractTwitchMedia("https://www.youtube.com/watch?v=123")).toBeNull();
    });

    it("canHandle method properly validates supported URLs", () => {
      const provider = new TwitchProvider();
      expect(provider.canHandle(new URL("https://www.twitch.tv/videos/2882888067"))).toBe(true);
      expect(provider.canHandle(new URL("https://www.twitch.tv/crelly/v/2882124660?sr=a"))).toBe(true);
      expect(
        provider.canHandle(new URL("https://clips.twitch.tv/TangentialBillowingJalapenoYee-ccA2oB1pEYh4CHWJ"))
      ).toBe(true);
      expect(provider.canHandle(new URL("https://www.twitch.tv/shroud"))).toBe(false);
      expect(provider.canHandle(new URL("https://open.spotify.com/track/123"))).toBe(false);
    });

    it("normalizes URLs into canonical form", () => {
      expect(normalizeTwitchUrl("https://www.twitch.tv/crelly/v/2882124660?sr=a")).toBe(
        "https://www.twitch.tv/videos/2882124660"
      );
      expect(normalizeTwitchUrl("https://twitch.tv/videos/2882888067?filter=archives")).toBe(
        "https://www.twitch.tv/videos/2882888067"
      );
      expect(
        normalizeTwitchUrl(
          "https://www.twitch.tv/shroud/clip/TangentialBillowingJalapenoYee-ccA2oB1pEYh4CHWJ"
        )
      ).toBe("https://clips.twitch.tv/TangentialBillowingJalapenoYee-ccA2oB1pEYh4CHWJ");
    });
  });

  describe("HLS Master Playlist Parser", () => {
    it("parses resolutions, framerates, and audio-only streams from m3u8", () => {
      const sampleM3u8 = `#EXTM3U
#EXT-X-STREAM-INF:BANDWIDTH=7697117,CODECS="avc1.4D402A,mp4a.40.2",RESOLUTION=1920x1080,FRAME-RATE=60.000,STABLE-VARIANT-ID="1080p60",IVS-NAME="1080p60"
https://d2nvs31859zcd8.cloudfront.net/test/1080p60/index-dvr.m3u8
#EXT-X-STREAM-INF:BANDWIDTH=3244196,CODECS="avc1.4D4020,mp4a.40.2",RESOLUTION=1280x720,FRAME-RATE=60.000,STABLE-VARIANT-ID="720p60",IVS-NAME="720p60"
https://d2nvs31859zcd8.cloudfront.net/test/720p60/index-dvr.m3u8
#EXT-X-STREAM-INF:BANDWIDTH=1344679,CODECS="avc1.4D401F,mp4a.40.2",RESOLUTION=852x480,FRAME-RATE=30.000,STABLE-VARIANT-ID="480p30",IVS-NAME="480p"
https://d2nvs31859zcd8.cloudfront.net/test/480p30/index-dvr.m3u8
#EXT-X-STREAM-INF:BANDWIDTH=203879,CODECS="mp4a.40.2",STABLE-VARIANT-ID="audio_only",IVS-NAME="Audio Only"
https://d2nvs31859zcd8.cloudfront.net/test/audio_only/index-dvr.m3u8`;

      const formats = parseTwitchMasterPlaylist(sampleM3u8);
      expect(formats.length).toBe(4);

      const f1080 = formats.find((f) => f.format_id === "1080p60");
      expect(f1080).toBeDefined();
      expect(f1080?.ext).toBe("mp4");
      expect(f1080?.resolution).toBe("1920x1080 @ 60fps");

      const f720 = formats.find((f) => f.format_id === "720p60");
      expect(f720).toBeDefined();
      expect(f720?.ext).toBe("mp4");
      expect(f720?.resolution).toBe("1280x720 @ 60fps");

      const audio = formats.find((f) => f.format_id === "audio_only");
      expect(audio).toBeDefined();
      expect(audio?.ext).toBe("mp3");
      expect(audio?.resolution).toBe("Audio Only");
    });
  });

  describe("Resolve and Error Handling", () => {
    it("throws error for non-video Twitch URLs", async () => {
      const provider = new TwitchProvider();
      await expect(provider.resolve("https://www.twitch.tv/directory")).rejects.toThrow(
        /does not point to a supported Twitch VOD or Clip/
      );
    });

    it("falls back gracefully when GQL fails", async () => {
      const provider = new TwitchProvider();
      // Stub global fetch to fail
      const originalFetch = global.fetch;
      global.fetch = vi.fn().mockRejectedValue(new Error("Network Error"));

      try {
        const info = await provider.resolve("https://www.twitch.tv/videos/999999999");
        expect(info.provider).toBe("twitch");
        expect(info.title).toContain("Twitch VOD");
        expect(info.formats.length).toBeGreaterThan(0);
      } finally {
        global.fetch = originalFetch;
      }
    });
  });
});
