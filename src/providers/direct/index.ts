import { safeInvoke } from "../../utils/ipc";
import { DownloadJob, DownloadRequest, MediaInfo } from "../../types";
import { DownloadResult, MediaProvider } from "../types";

export class DirectMediaProvider implements MediaProvider {
  readonly id = "direct";
  readonly name = "Direct Media";

  canHandle(url: URL): boolean {
    const pathname = url.pathname.toLowerCase();
    return (
      pathname.endsWith(".mp4") ||
      pathname.endsWith(".mp3") ||
      pathname.endsWith(".m4a") ||
      pathname.endsWith(".webm") ||
      pathname.endsWith(".wav") ||
      pathname.endsWith(".flac") ||
      pathname.endsWith(".ogg") ||
      pathname.endsWith(".aac") ||
      pathname.endsWith(".opus") ||
      pathname.endsWith(".mkv") ||
      pathname.endsWith(".mov")
    );
  }

  async resolve(url: string): Promise<MediaInfo> {
    return await safeInvoke<MediaInfo>("resolve_media", { url });
  }

  async download(request: DownloadRequest): Promise<DownloadResult> {
    const job = await safeInvoke<DownloadJob>("start_download", { request });
    return { job };
  }
}
