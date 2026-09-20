import { describe, it, expect } from "vitest";
import {
  parseSpotifyUrl,
  parseSpotifyEmbedHtml,
  entityToMediaInfo,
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
});
