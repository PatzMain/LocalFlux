export type JobStatus =
  | "queued"
  | "resolving"
  | "downloading"
  | "converting"
  | "completed"
  | "cancelled"
  | "failed";

export type MediaFormatType = "mp3" | "mp4";
export type MediaQuality = "best" | "high" | "medium" | "low";

export interface MediaFormat {
  format_id: string;
  ext: string;
  resolution?: string;
  vcodec?: string;
  acodec?: string;
  filesize?: number;
}

export interface TrackItem {
  id: string;
  position: number;
  title: string;
  artist: string;
  album?: string;
  duration_ms?: number;
  thumbnail?: string;
  preview_url?: string;
  selected?: boolean;
}

export interface MediaInfo {
  url: string;
  provider: string;
  title: string;
  author?: string;
  thumbnail?: string;
  duration?: number;
  formats: MediaFormat[];
  description?: string;
  is_collection?: boolean;
  collection_type?: "album" | "playlist";
  tracks?: TrackItem[];
}

export interface DownloadRequest {
  /** Stable admission ID, reused when retrying a batch submission. */
  id?: string;
  url: string;
  provider: string;
  title?: string;
  author?: string;
  thumbnail?: string;
  album?: string;
  track_number?: number;
  format: MediaFormatType;
  quality: MediaQuality;
  output_dir?: string;
  keep_partial?: boolean;
}

export interface DownloadJob {
  /** Native ordering guard for racing admission, snapshots and progress events. */
  _revision?: number;
  id: string;
  source_url: string;
  provider: string;
  title: string;
  author?: string;
  album?: string;
  output_dir?: string;
  keep_partial?: boolean;
  thumbnail?: string;
  requested_format: MediaFormatType;
  quality: MediaQuality;
  status: JobStatus;
  progress: number;
  downloaded_bytes: number;
  total_bytes: number;
  speed: string;
  eta: string;
  output_path?: string;
  error?: string;
  created_at: string;
  completed_at?: string;
}

export interface AppSettings {
  download_directory: string;
  max_concurrent_downloads: number;
  auto_cleanup_temp: boolean;
  keep_partial_on_cancel?: boolean;
}

export interface SystemInfo {
  platform: string;
  ytdlp_available: boolean;
  ffmpeg_available: boolean;
}

export interface StorageStatus {
  accessible: boolean;
  writable: boolean;
  path: string;
  display_name: string;
  is_saf: boolean;
  error?: string | null;
}
