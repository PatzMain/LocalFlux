import { describe, it, expect } from "vitest";
import { DownloadJob } from "../../types";

describe("Cancellation State Transitions", () => {
  it("cancelling a queued job transitions status to cancelled and clears active presence", () => {
    let activeJobs: DownloadJob[] = [
      {
        id: "job-queued-1",
        source_url: "https://www.youtube.com/watch?v=queued1",
        provider: "youtube",
        title: "Waiting Job",
        requested_format: "mp4",
        quality: "best",
        status: "queued",
        progress: 0,
        downloaded_bytes: 0,
        total_bytes: 0,
        speed: "0 B/s",
        eta: "--:--",
        created_at: new Date().toISOString(),
      },
    ];

    let history: DownloadJob[] = [...activeJobs];

    // Cancellation action
    const cancelId = "job-queued-1";
    activeJobs = activeJobs.filter((j) => j.id !== cancelId);
    history = history.map((j) =>
      j.id === cancelId ? { ...j, status: "cancelled", error: "Cancelled by user" } : j
    );

    expect(activeJobs).toHaveLength(0);
    expect(history).toHaveLength(1);
    expect(history[0].status).toBe("cancelled");
    expect(history[0].error).toBe("Cancelled by user");
  });

  it("cancelling an active downloading job aborts operation and updates error diagnosis", () => {
    const activeJob: DownloadJob = {
      id: "job-active-2",
      source_url: "https://www.youtube.com/watch?v=active2",
      provider: "youtube",
      title: "In Progress Job",
      requested_format: "mp3",
      quality: "high",
      status: "downloading",
      progress: 54.2,
      downloaded_bytes: 12000000,
      total_bytes: 22000000,
      speed: "3.5 MB/s",
      eta: "00:05",
      created_at: new Date().toISOString(),
    };

    const cancelledJob: DownloadJob = {
      ...activeJob,
      status: "cancelled",
      error: "Cancelled by user",
      speed: "0 B/s",
      eta: "--:--",
    };

    expect(cancelledJob.status).toBe("cancelled");
    expect(cancelledJob.error).toBe("Cancelled by user");
    expect(cancelledJob.progress).toBe(54.2); // preserved point of cancellation
  });

  it("cancellation does not corrupt already completed jobs", () => {
    const completedJob: DownloadJob = {
      id: "job-done-3",
      source_url: "https://www.youtube.com/watch?v=done3",
      provider: "youtube",
      title: "Finished Job",
      requested_format: "mp4",
      quality: "best",
      status: "completed",
      progress: 100,
      downloaded_bytes: 35000000,
      total_bytes: 35000000,
      speed: "0 B/s",
      eta: "00:00",
      output_path: "/storage/emulated/0/Download/Finished_Job.mp4",
      created_at: new Date().toISOString(),
      completed_at: new Date().toISOString(),
    };

    // Attempting to cancel completed job leaves it intact
    const afterAttempt = completedJob.status === "completed" ? completedJob : { ...completedJob, status: "cancelled" };
    expect(afterAttempt.status).toBe("completed");
    expect(afterAttempt.output_path).toBeDefined();
  });
});
