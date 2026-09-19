export interface UpdateInfo {
  version: string;
  tagName: string;
  releaseNotes: string;
  downloadUrl: string;
  assetName: string;
  assetSize: number;
  publishedAt: string;
}

export interface ApkDownloadProgress {
  bytes: number;
  totalBytes: number;
  percent: number;
  finished: boolean;
  error: string | null;
  path: string | null;
}

declare global {
  interface Window {
    SafBridge?: {
      downloadApk: (downloadUrl: string, authHeader: string | null, fileName: string) => void;
      cancelDownload?: () => void;
      installApk: (filePath: string) => boolean;
      canInstallPackages: () => boolean;
      openInstallPermissionSettings: () => void;
    };
    onApkDownloadProgress?: (
      bytes: number,
      totalBytes: number,
      percent: number,
      finished: boolean,
      error: string | null,
      path: string | null
    ) => void;
  }
}
