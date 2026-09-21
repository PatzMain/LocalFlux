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
      cancelApkDownload?: () => boolean;
      installApk: (filePath: string) => boolean;
      canInstallPackages: () => boolean;
      openInstallPermissionSettings: () => void;
      pickDirectory?: () => void;
      getPersistedDirectoryUri?: () => string;
      clearPersistedDirectoryUri?: () => boolean;
      isPermissionValid?: (uri: string) => boolean;
      exportToSaf?: (
        sourceFilePath: string,
        destinationUriOrPath: string,
        fileName: string,
        mimeType: string
      ) => string;
    };
    AndroidSaf?: {
      downloadApk: (downloadUrl: string, authHeader: string | null, fileName: string) => void;
      cancelDownload?: () => void;
      cancelApkDownload?: () => boolean;
      installApk: (filePath: string) => boolean;
      canInstallPackages: () => boolean;
      openInstallPermissionSettings: () => void;
      pickDirectory?: () => void;
      getPersistedDirectoryUri?: () => string;
      clearPersistedDirectoryUri?: () => boolean;
      isPermissionValid?: (uri: string) => boolean;
    };
    onApkDownloadProgress?: (
      bytes: number,
      totalBytes: number,
      percent: number,
      finished: boolean,
      error: string | null,
      path: string | null
    ) => void;
    onDirectorySelected?: (displayPath: string, treeUri: string) => void;
    onDirectorySelectionCancelled?: (error: string | null) => void;
  }
}
