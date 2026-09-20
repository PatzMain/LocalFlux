import { describe, it, expect, beforeEach } from "vitest";
import { useDownloadStore } from "../../stores/downloadStore";
import { DownloadRequest } from "../../types";

describe("Spotify Batch Queue Pipeline Integration", () => {
  beforeEach(async () => {
    if (typeof localStorage !== "undefined") {
      localStorage.clear();
    }
    await useDownloadStore.getState().clearHistory();
  });

  it("enqueues multiple Spotify tracks sequentially into activeJobs queue", async () => {
    const store = useDownloadStore.getState();

    const requests: DownloadRequest[] = [
      {
        url: "https://open.spotify.com/track/track1",
        provider: "spotify",
        title: "Song 1",
        author: "Artist A",
        format: "mp3",
        quality: "best",
      },
      {
        url: "https://open.spotify.com/track/track2",
        provider: "spotify",
        title: "Song 2",
        author: "Artist B",
        format: "mp3",
        quality: "best",
      },
    ];

    await store.enqueueBatch(requests);

    const active = useDownloadStore.getState().activeJobs;
    expect(active.length).toBe(2);
    expect(active[0].provider).toBe("spotify");
    expect(active[1].provider).toBe("spotify");
    expect(active[0].requested_format).toBe("mp3");
    expect(active[1].requested_format).toBe("mp3");
  });
});
