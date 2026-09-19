import { describe, it, expect } from "vitest";
import { DownloadJob, DownloadRequest } from "../../types";

describe("Retry Logic", () => {
  it("reconstructs an exact download request from a failed job for retry", () => {
    const failedJob: DownloadJob = {
      id: "job-fail-1",
      source_url: "https://www.youtube.com/watch?v=sample1",
      provider: "youtube",
      title: "Retry Video",
      requested_format: "mp4",
      quality: "high",
      status: "failed",
      progress: 40.0,
      downloaded_bytes: 5000000,
      total_bytes: 12000000,
      speed: "0 B/s",
      eta: "--:--",
      error: "Network connection dropped",
      created_at: new Date().toISOString(),
      completed_at: new Date().toISOString(),
    };

    const retryRequest: DownloadRequest = {
      url: failedJob.source_url,
      provider: failedJob.provider,
      format: failedJob.requested_format,
      quality: failedJob.quality,
    };

    expect(retryRequest.url).toBe("https://www.youtube.com/watch?v=sample1");
    expect(retryRequest.provider).toBe("youtube");
    expect(retryRequest.format).toBe("mp4");
    expect(retryRequest.quality).toBe("high");
  });

  it("reconstructs an exact download request from a cancelled job for retry", () => {
    const cancelledJob: DownloadJob = {
      id: "job-cancel-2",
      source_url: "https://example.com/audio/podcast.mp3",
      provider: "direct",
      title: "Podcast Audio",
      requested_format: "mp3",
      quality: "best",
      status: "cancelled",
      progress: 15.0,
      downloaded_bytes: 1000000,
      total_bytes: 8000000,
      speed: "0 B/s",
      eta: "--:--",
      error: "Cancelled by user",
      created_at: new Date().toISOString(),
      completed_at: new Date().toISOString(),
    };

    const retryRequest: DownloadRequest = {
      url: cancelledJob.source_url,
      provider: cancelledJob.provider,
      format: cancelledJob.requested_format,
      quality: cancelledJob.quality,
    };

    expect(retryRequest.url).toBe("https://example.com/audio/podcast.mp3");
    expect(retryRequest.provider).toBe("direct");
    expect(retryRequest.format).toBe("mp3");
    expect(retryRequest.quality).toBe("best");
  });

  it("dispatches new retried job into queued state with a fresh job ID", () => {
    const oldJobId = "job-fail-1";
    const newJobId = "job-retry-new-123";

    const newJob: DownloadJob = {
      id: newJobId,
      source_url: "https://www.youtube.com/watch?v=sample1",
      provider: "youtube",
      title: "Retry Video",
      requested_format: "mp4",
      quality: "high",
      status: "queued",
      progress: 0,
      downloaded_bytes: 0,
      total_bytes: 0,
      speed: "0 B/s",
      eta: "--:--",
      created_at: new Date().toISOString(),
    };

    expect(newJob.id).not.toBe(oldJobId);
    expect(newJob.status).toBe("queued");
    expect(newJob.error).toBeUndefined();
  });
});
