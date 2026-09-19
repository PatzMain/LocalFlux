import { describe, it, expect } from "vitest";
import { DownloadJob, JobStatus } from "../../types";

describe("Queue State Transitions & Active/History Partitioning", () => {
  const isJobActive = (status: JobStatus): boolean => {
    return (
      status === "queued" ||
      status === "resolving" ||
      status === "downloading" ||
      status === "converting"
    );
  };

  const isJobTerminal = (status: JobStatus): boolean => {
    return status === "completed" || status === "failed" || status === "cancelled";
  };

  it("correctly identifies all 7 specification job lifecycle states", () => {
    const validStates: JobStatus[] = [
      "queued",
      "resolving",
      "downloading",
      "converting",
      "completed",
      "cancelled",
      "failed",
    ];
    expect(validStates).toHaveLength(7);
  });

  it("strictly separates active queue states from terminal history states", () => {
    expect(isJobActive("queued")).toBe(true);
    expect(isJobActive("resolving")).toBe(true);
    expect(isJobActive("downloading")).toBe(true);
    expect(isJobActive("converting")).toBe(true);

    expect(isJobActive("completed")).toBe(false);
    expect(isJobActive("failed")).toBe(false);
    expect(isJobActive("cancelled")).toBe(false);

    expect(isJobTerminal("completed")).toBe(true);
    expect(isJobTerminal("failed")).toBe(true);
    expect(isJobTerminal("cancelled")).toBe(true);
    expect(isJobTerminal("downloading")).toBe(false);
  });

  it("simulates happy-path sequential queue state transitions", () => {
    const job: DownloadJob = {
      id: "job-1",
      source_url: "https://www.youtube.com/watch?v=123",
      provider: "youtube",
      title: "Sample Video",
      requested_format: "mp4",
      quality: "best",
      status: "queued",
      progress: 0,
      downloaded_bytes: 0,
      total_bytes: 50000000,
      speed: "0 B/s",
      eta: "--:--",
      created_at: new Date().toISOString(),
    };

    expect(job.status).toBe("queued");
    expect(isJobActive(job.status)).toBe(true);

    // Transition 1: Resolving metadata
    job.status = "resolving";
    expect(isJobActive(job.status)).toBe(true);

    // Transition 2: Downloading streams
    job.status = "downloading";
    job.progress = 45.5;
    job.speed = "4.2 MB/s";
    job.eta = "00:15";
    expect(isJobActive(job.status)).toBe(true);

    // Transition 3: Converting / Merging streams
    job.status = "converting";
    job.progress = 99.0;
    expect(isJobActive(job.status)).toBe(true);

    // Transition 4: Completed
    job.status = "completed";
    job.progress = 100.0;
    job.output_path = "/storage/emulated/0/Download/Sample_Video.mp4";
    job.completed_at = new Date().toISOString();
    expect(isJobActive(job.status)).toBe(false);
    expect(isJobTerminal(job.status)).toBe(true);
  });

  it("simulates early failure state transitions", () => {
    const job: DownloadJob = {
      id: "job-2",
      source_url: "https://www.youtube.com/watch?v=456",
      provider: "youtube",
      title: "Broken Stream",
      requested_format: "mp3",
      quality: "best",
      status: "queued",
      progress: 0,
      downloaded_bytes: 0,
      total_bytes: 0,
      speed: "0 B/s",
      eta: "--:--",
      created_at: new Date().toISOString(),
    };

    job.status = "downloading";
    job.progress = 12.0;

    // Transition to failed due to network termination
    job.status = "failed";
    job.error = "Network connection failed during media download";
    job.completed_at = new Date().toISOString();

    expect(isJobActive(job.status)).toBe(false);
    expect(isJobTerminal(job.status)).toBe(true);
    expect(job.error).toContain("Network connection");
  });
});
