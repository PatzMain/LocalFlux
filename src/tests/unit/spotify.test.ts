import { describe, it, expect } from "vitest";
import {
  parseSpotifyUrl,
  parseSpotifyEmbedHtml,
  entityToMediaInfo,
  spotSaverToMediaInfo,
} from "../../providers/spotify/parser";

describe("Spotify Parser & URL Identification", () => {
  it("correctly parses Spotify track, album, and playlist URLs", () => {
    const track = parseSpotifyUrl("https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT?si=abc1234");
    expect(track).toEqual({
      type: "track",
      id: "4cOdK2wGLETKBW3PvgPWqT",
    });

    const album = parseSpotifyUrl("https://open.spotify.com/album/0sNOF9WDwhWunNAHPD3Baj");
    expect(album).toEqual({
      type: "album",
      id: "0sNOF9WDwhWunNAHPD3Baj",
    });

    const playlist = parseSpotifyUrl("https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M");
    expect(playlist).toEqual({
      type: "playlist",
      id: "37i9dQZF1DXcBWIGoYBM5M",
    });

    const uri = parseSpotifyUrl("spotify:track:4cOdK2wGLETKBW3PvgPWqT");
    expect(uri).toEqual({
      type: "track",
      id: "4cOdK2wGLETKBW3PvgPWqT",
    });

    expect(parseSpotifyUrl("https://youtube.com/watch?v=123")).toBeNull();
    expect(parseSpotifyUrl("")).toBeNull();
  });

  it("extracts entity JSON from Spotify embed HTML", () => {
    const mockHtml = `
      <!DOCTYPE html>
      <html>
        <head></head>
        <body>
          <div id="__next"></div>
          <script id="__NEXT_DATA__" type="application/json">
            {
              "props": {
                "pageProps": {
                  "state": {
                    "data": {
                      "entity": {
                        "name": "Never Gonna Give You Up",
                        "subtitle": "Rick Astley",
                        "duration": 213000,
                        "visualIdentity": {
                          "image": [
                            { "url": "https://image.spotify.com/small.jpg", "maxWidth": 64 },
                            { "url": "https://image.spotify.com/large.jpg", "maxWidth": 640 }
                          ]
                        }
                      }
                    }
                  }
                }
              }
            }
          </script>
        </body>
      </html>
    `;

    const entity = parseSpotifyEmbedHtml(mockHtml);
    expect(entity).not.toBeNull();
    expect(entity.name).toBe("Never Gonna Give You Up");
    expect(entity.subtitle).toBe("Rick Astley");
  });

  it("transforms album entity with trackList into collection MediaInfo", () => {
    const mockAlbumEntity = {
      title: "Test Album",
      subtitle: "Test Artist",
      visualIdentity: {
        image: [{ url: "https://image.spotify.com/cover.jpg", maxWidth: 640 }],
      },
      trackList: [
        {
          uri: "spotify:track:trk1",
          title: "Song 1",
          subtitle: "Test Artist",
          duration: 180000,
          audioPreview: { url: "https://p.scdn.co/preview1.mp3" },
        },
        {
          uri: "spotify:track:trk2",
          title: "Song 2",
          subtitle: "Featured Artist",
          duration: 210000,
          audioPreview: null,
        },
      ],
    };

    const mediaInfo = entityToMediaInfo(
      mockAlbumEntity,
      "https://open.spotify.com/album/123",
      { type: "album", id: "123" }
    );

    expect(mediaInfo.provider).toBe("spotify");
    expect(mediaInfo.title).toBe("Test Album");
    expect(mediaInfo.author).toBe("Test Artist");
    expect(mediaInfo.is_collection).toBe(true);
    expect(mediaInfo.collection_type).toBe("album");
    expect(mediaInfo.tracks).toHaveLength(2);
    expect(mediaInfo.tracks![0]).toEqual({
      id: "trk1",
      position: 1,
      title: "Song 1",
      artist: "Test Artist",
      album: "Test Album",
      duration_ms: 180000,
      thumbnail: "https://image.spotify.com/cover.jpg",
      preview_url: "https://p.scdn.co/preview1.mp3",
      selected: true,
    });
  });

  it("transforms SpotSaver API response into MediaInfo", () => {
    const singleTrackData = {
      items: [
        {
          id: "track1",
          title: "Blinding Lights",
          artist: "The Weeknd",
          album: "After Hours",
          duration: 200,
          thumbnail: "https://cdn.example.com/cover.jpg",
        },
      ],
    };

    const trackInfo = spotSaverToMediaInfo(
      singleTrackData,
      "https://open.spotify.com/track/track1",
      { type: "track", id: "track1" }
    );

    expect(trackInfo.provider).toBe("spotify");
    expect(trackInfo.title).toBe("Blinding Lights");
    expect(trackInfo.author).toBe("The Weeknd");
    expect(trackInfo.duration).toBe(200);
    expect(trackInfo.is_collection).toBe(false);

    const collectionData = {
      items: [
        {
          id: "t1",
          title: "Track 1",
          artist: "Artist A",
          album: "Greatest Hits",
          duration: 180,
          thumbnail: "https://cdn.example.com/album.jpg",
        },
        {
          id: "t2",
          title: "Track 2",
          artist: "Artist A",
          album: "Greatest Hits",
          duration: 120,
          thumbnail: "https://cdn.example.com/album.jpg",
        },
      ],
    };

    const albumInfo = spotSaverToMediaInfo(
      collectionData,
      "https://open.spotify.com/album/alb1",
      { type: "album", id: "alb1" }
    );

    expect(albumInfo.provider).toBe("spotify");
    expect(albumInfo.title).toBe("Greatest Hits");
    expect(albumInfo.is_collection).toBe(true);
    expect(albumInfo.tracks).toHaveLength(2);
    expect(albumInfo.duration).toBe(300);
  });
});

describe("Spotify URI & Registry Normalization (Issues #1 & #2)", () => {
  it("normalizes spotify: URIs to canonical https URLs", async () => {
    const { normalizeMediaUrl, registry } = await import("../../providers/registry");

    expect(normalizeMediaUrl("spotify:track:4cOdK2wGLETKBW3PvgPWqT")).toBe(
      "https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT"
    );
    expect(normalizeMediaUrl("spotify:album:0sNOF9WDwhWunNAHPD3Baj")).toBe(
      "https://open.spotify.com/album/0sNOF9WDwhWunNAHPD3Baj"
    );
    expect(normalizeMediaUrl("spotify:playlist:37i9dQZF1DXcBWIGoYBM5M")).toBe(
      "https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M"
    );
    expect(normalizeMediaUrl("  spotify:episode:abc123  ")).toBe(
      "https://open.spotify.com/episode/abc123"
    );
    expect(normalizeMediaUrl("https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT")).toBe(
      "https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT"
    );

    const provider = registry.findProviderForUrl("spotify:track:4cOdK2wGLETKBW3PvgPWqT");
    expect(provider).toBeDefined();
    expect(provider?.id).toBe("spotify");
    expect(provider?.name).toBe("Spotify");
  });
});

describe("Spotify Metadata Filtering & Unicode Preservation", () => {
  it("never stamps author as 'Spotify' and parses author from embed HTML title", () => {
    const htmlWithTitle = `
      <!DOCTYPE html>
      <html>
        <head>
          <title>夜に駆ける - song and lyrics by YOASOBI | Spotify</title>
          <meta property="og:description" content="YOASOBI · Song · 2019" />
        </head>
        <body></body>
      </html>
    `;

    const parsed = parseSpotifyEmbedHtml(htmlWithTitle);
    expect(parsed).not.toBeNull();
    expect(parsed.name).toBe("夜に駆ける");
    expect(parsed.subtitle).toBe("YOASOBI");
  });

  it("filters out 'Spotify' as author in entity and spotSaver conversions", () => {
    const rawEntity = {
      name: "Stay",
      subtitle: "Spotify", // Faulty provider name
    };
    const media = entityToMediaInfo(rawEntity, "https://open.spotify.com/track/123", {
      type: "track",
      id: "123",
    });
    expect(media.author).toBeUndefined();

    const spotSaverData = {
      title: "Stay",
      artist: "spotify",
      duration: 150,
    };
    const spotSaverMedia = spotSaverToMediaInfo(spotSaverData, "https://open.spotify.com/track/123", {
      type: "track",
      id: "123",
    });
    expect(spotSaverMedia.author).toBeUndefined();
  });
});

