import { invoke } from "@tauri-apps/api/core";
import { DownloadJob, DownloadRequest, MediaInfo } from "../../types";
import { DownloadResult, MediaProvider } from "../types";

export class YouTubeProvider implements MediaProvider {
  readonly id = "youtube";
  readonly name = "YouTube";

  canHandle(url: URL): boolean {
    const host = url.hostname.toLowerCase();
    return (
      host === "youtube.com" ||
      host === "www.youtube.com" ||
      host === "m.youtube.com" ||
      host === "music.youtube.com" ||
      host === "youtu.be"
    );
  }

  async resolve(url: string): Promise<MediaInfo> {
    return await invoke<MediaInfo>("resolve_media", { url });
  }

  async download(request: DownloadRequest): Promise<DownloadResult> {
    const job = await invoke<DownloadJob>("start_download", { request });
    return { job };
  }
}
