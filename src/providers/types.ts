import { DownloadJob, DownloadRequest, MediaInfo } from "../types";

export interface DownloadResult {
  job: DownloadJob;
}

export interface MediaProvider {
  id: string;
  name: string;
  canHandle(url: URL): boolean;
  resolve(url: string): Promise<MediaInfo>;
  download(request: DownloadRequest): Promise<DownloadResult>;
}
