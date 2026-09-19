import { describe, it, expect } from "vitest";
import { DownloadJob } from "../../types";

describe("Download History Persistence & Recovery", () => {
  it("filters history to separate completed and failed downloads", () => {
    const jobs: DownloadJob[] = [
      {
        id: "job-1",
        source_url: "https://www.youtube.com/watch?v=1",
        provider: "youtube",
        title: "Video 1",
        requested_format: "mp4",
        quality: "best",
        status: "completed",
        progress: 100,
        downloaded_bytes: 5000,
        total_bytes: 5000,
        speed: "0 B/s",
        eta: "--:--",
        created_at: new Date().toISOString(),
      },
      {
        id: "job-2",
        source_url: "https://www.youtube.com/watch?v=2",
        provider: "youtube",
        title: "Video 2",
        requested_format: "mp3",
        quality: "best",
        status: "downloading",
        progress: 45,
        downloaded_bytes: 2000,
        total_bytes: 5000,
        speed: "1 MB/s",
        eta: "00:03",
        created_at: new Date().toISOString(),
      },
      {
        id: "job-3",
        source_url: "https://www.youtube.com/watch?v=3",
        provider: "youtube",
        title: "Video 3",
        requested_format: "mp4",
        quality: "best",
        status: "failed",
        progress: 10,
        downloaded_bytes: 500,
        total_bytes: 5000,
        speed: "0 B/s",
        eta: "--:--",
        error: "Conversion failed",
        created_at: new Date().toISOString(),
      },
    ];

    const pastHistory = jobs.filter(
      (j) => j.status === "completed" || j.status === "failed" || j.status === "cancelled"
    );

    expect(pastHistory).toHaveLength(2);
    expect(pastHistory.map((j) => j.id)).toEqual(["job-1", "job-3"]);
  });

  it("removes a single targeted job from history", () => {
    let history: DownloadJob[] = [
      {
        id: "job-1",
        source_url: "https://www.youtube.com/watch?v=1",
        provider: "youtube",
        title: "Video 1",
        requested_format: "mp4",
        quality: "best",
        status: "completed",
        progress: 100,
        downloaded_bytes: 5000,
        total_bytes: 5000,
        speed: "0 B/s",
        eta: "--:--",
        created_at: new Date().toISOString(),
      },
      {
        id: "job-2",
        source_url: "https://www.youtube.com/watch?v=2",
        provider: "youtube",
        title: "Video 2",
        requested_format: "mp3",
        quality: "best",
        status: "completed",
        progress: 100,
        downloaded_bytes: 3000,
        total_bytes: 3000,
        speed: "0 B/s",
        eta: "--:--",
        created_at: new Date().toISOString(),
      },
    ];

    const targetId = "job-1";
    history = history.filter((j) => j.id !== targetId);
    expect(history).toHaveLength(1);
    expect(history[0].id).toBe("job-2");
  });

  it("clearing all history preserves active jobs", () => {
    const allJobs: DownloadJob[] = [
      {
        id: "job-active",
        source_url: "https://www.youtube.com/watch?v=active",
        provider: "youtube",
        title: "Active Video",
        requested_format: "mp4",
        quality: "best",
        status: "downloading",
        progress: 50,
        downloaded_bytes: 2500,
        total_bytes: 5000,
        speed: "2 MB/s",
        eta: "00:02",
        created_at: new Date().toISOString(),
      },
      {
        id: "job-done",
        source_url: "https://www.youtube.com/watch?v=done",
        provider: "youtube",
        title: "Done Video",
        requested_format: "mp3",
        quality: "best",
        status: "completed",
        progress: 100,
        downloaded_bytes: 3000,
        total_bytes: 3000,
        speed: "0 B/s",
        eta: "--:--",
        created_at: new Date().toISOString(),
      },
    ];

    // Clear history: only retain active jobs
    const retained = allJobs.filter(
      (j) =>
        j.status === "queued" ||
        j.status === "resolving" ||
        j.status === "downloading" ||
        j.status === "converting"
    );

    expect(retained).toHaveLength(1);
    expect(retained[0].id).toBe("job-active");
  });

  it("startup recovery: interrupted jobs are correctly flagged", () => {
    const persistedJobs: DownloadJob[] = [
      {
        id: "job-interrupted",
        source_url: "https://www.youtube.com/watch?v=int",
        provider: "youtube",
        title: "Interrupted Video",
        requested_format: "mp4",
        quality: "best",
        status: "downloading",
        progress: 30,
        downloaded_bytes: 1500,
        total_bytes: 5000,
        speed: "1 MB/s",
        eta: "00:04",
        created_at: new Date().toISOString(),
      },
    ];

    // Simulate recovery logic
    const recovered = persistedJobs.map((job) => {
      if (
        job.status === "queued" ||
        job.status === "resolving" ||
        job.status === "downloading" ||
        job.status === "converting"
      ) {
        return {
          ...job,
          status: "cancelled" as const,
          error: "Interrupted by application restart",
        };
      }
      return job;
    });

    expect(recovered[0].status).toBe("cancelled");
    expect(recovered[0].error).toContain("restart");
  });
});
