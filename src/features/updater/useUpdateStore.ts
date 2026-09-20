import { create } from 'zustand';
import {
  checkForUpdate,
  downloadApk,
  installApk,
  isSnoozed,
  snoozeFor24Hours,
  clearSnooze,
  getStoredGitHubToken,
  setStoredGitHubToken,
  canInstallPackages,
  openInstallPermissionSettings,
  validateGitHubToken,
  CURRENT_APP_VERSION,
} from './updateService';
import { UpdateInfo, ApkDownloadProgress } from './types';

export type TokenValidationStatus = 'idle' | 'validating' | 'valid' | 'invalid';

interface UpdateState {
  hasUpdate: boolean;
  updateInfo: UpdateInfo | null;
  isChecking: boolean;
  isDownloading: boolean;
  downloadProgress: number;
  downloadedBytes: number;
  totalBytes: number;
  downloadSpeed: string;
  isInstalling: boolean;
  downloadedFilePath: string | null;
  error: string | null;
  isDialogOpen: boolean;
  githubToken: string;
  tokenValidationStatus: TokenValidationStatus;
  tokenValidationError: string | null;
  canInstall: boolean;
  statusMessage: string | null;

  check: (manual?: boolean) => Promise<void>;
  startDownload: () => void;
  cancelDownload: () => void;
  install: () => Promise<void>;
  snooze: () => void;
  dismiss: () => void;
  openDialog: () => void;
  closeDialog: () => void;
  setGithubToken: (token: string) => void;
  saveAndValidateToken: (token: string) => Promise<boolean>;
  clearToken: () => void;
  requestInstallPermission: () => void;
}

let cancelDownloadFn: (() => void) | null = null;
let lastBytes = 0;
let lastTime = 0;

export const useUpdateStore = create<UpdateState>((set, get) => ({
  hasUpdate: false,
  updateInfo: null,
  isChecking: false,
  isDownloading: false,
  downloadProgress: 0,
  downloadedBytes: 0,
  totalBytes: 0,
  downloadSpeed: '0.0 MB/s',
  isInstalling: false,
  downloadedFilePath: null,
  error: null,
  isDialogOpen: false,
  githubToken: getStoredGitHubToken(),
  tokenValidationStatus: 'idle',
  tokenValidationError: null,
  canInstall: true,
  statusMessage: null,

  setGithubToken: (token: string) => {
    setStoredGitHubToken(token);
    set({
      githubToken: token,
      tokenValidationStatus: 'idle',
      tokenValidationError: null,
    });
  },

  saveAndValidateToken: async (token: string) => {
    const trimmed = token.trim();
    if (!trimmed) {
      setStoredGitHubToken('');
      set({
        githubToken: '',
        tokenValidationStatus: 'idle',
        tokenValidationError: null,
      });
      return true;
    }

    set({ tokenValidationStatus: 'validating', tokenValidationError: null });
    try {
      const result = await validateGitHubToken(trimmed);
      if (result.valid) {
        setStoredGitHubToken(trimmed);
        set({
          githubToken: trimmed,
          tokenValidationStatus: 'valid',
          tokenValidationError: null,
        });
        return true;
      } else {
        set({
          tokenValidationStatus: 'invalid',
          tokenValidationError: result.error || 'Token validation failed.',
        });
        return false;
      }
    } catch (e: any) {
      set({
        tokenValidationStatus: 'invalid',
        tokenValidationError: e?.message || 'Failed to validate token.',
      });
      return false;
    }
  },

  clearToken: () => {
    setStoredGitHubToken('');
    set({
      githubToken: '',
      tokenValidationStatus: 'idle',
      tokenValidationError: null,
    });
  },

  check: async (manual = false) => {
    if (get().isChecking) return;
    if (!manual && isSnoozed()) {
      return;
    }

    set({ isChecking: true, error: null, statusMessage: null });
    try {
      const update = await checkForUpdate(get().githubToken, CURRENT_APP_VERSION);
      if (update) {
        const canInst = canInstallPackages();
        set({
          hasUpdate: true,
          updateInfo: update,
          canInstall: canInst,
          isDialogOpen: true,
          statusMessage: `Update v${update.version} available!`,
        });
      } else {
        set({
          hasUpdate: false,
          updateInfo: null,
          statusMessage: manual ? 'You are running the latest version.' : null,
        });
      }
    } catch (err: any) {
      console.error('Update check failed:', err);
      set({
        error: err?.message || 'Failed to check for updates',
        statusMessage: manual ? 'Failed to connect to update server.' : null,
      });
    } finally {
      set({ isChecking: false });
    }
  },

  startDownload: () => {
    const { updateInfo, isDownloading, githubToken } = get();
    if (!updateInfo || isDownloading) return;

    if (cancelDownloadFn) {
      cancelDownloadFn();
      cancelDownloadFn = null;
    }

    lastBytes = 0;
    lastTime = Date.now();

    set({
      isDownloading: true,
      downloadProgress: 0,
      downloadedBytes: 0,
      totalBytes: updateInfo.assetSize,
      downloadSpeed: '0.0 MB/s',
      error: null,
    });

    const onProgress = (progress: ApkDownloadProgress) => {
      const now = Date.now();
      const elapsed = Math.max(0.1, (now - lastTime) / 1000);
      const deltaBytes = progress.bytes - lastBytes;
      const speedMb = ((deltaBytes / (1024 * 1024)) / elapsed).toFixed(1);

      lastBytes = progress.bytes;
      lastTime = now;

      if (progress.error) {
        set({
          isDownloading: false,
          error: progress.error,
        });
        return;
      }

      if (progress.finished) {
        set({
          isDownloading: false,
          downloadProgress: 100,
          downloadedBytes: progress.totalBytes,
          downloadedFilePath: progress.path,
        });
      } else {
        set({
          downloadProgress: progress.percent,
          downloadedBytes: progress.bytes,
          totalBytes: progress.totalBytes || updateInfo.assetSize,
          downloadSpeed: `${speedMb} MB/s`,
        });
      }
    };

    cancelDownloadFn = downloadApk(
      updateInfo.downloadUrl,
      updateInfo.assetName,
      githubToken,
      onProgress
    );
  },

  cancelDownload: () => {
    if (cancelDownloadFn) {
      cancelDownloadFn();
      cancelDownloadFn = null;
    }
    set({
      isDownloading: false,
      downloadProgress: 0,
      downloadedBytes: 0,
      downloadSpeed: '0.0 MB/s',
    });
  },

  install: async () => {
    const { downloadedFilePath } = get();
    if (!downloadedFilePath) return;

    set({ isInstalling: true, error: null });
    try {
      const success = await installApk(downloadedFilePath);
      if (!success) {
        set({ error: 'Package installer could not be launched.' });
      }
    } catch (err: any) {
      set({ error: err?.message || 'Installation failed.' });
    } finally {
      set({ isInstalling: false });
    }
  },

  snooze: () => {
    snoozeFor24Hours();
    set({ isDialogOpen: false });
  },

  dismiss: () => {
    clearSnooze();
    set({ isDialogOpen: false });
  },

  openDialog: () => set({ isDialogOpen: true }),
  closeDialog: () => set({ isDialogOpen: false }),

  requestInstallPermission: () => {
    openInstallPermissionSettings();
    setTimeout(() => {
      set({ canInstall: canInstallPackages() });
    }, 1000);
  },
}));

if (typeof window !== 'undefined') {
  const refreshInstallStatus = () => {
    try {
      const currentCanInstall = canInstallPackages();
      if (useUpdateStore.getState().canInstall !== currentCanInstall) {
        useUpdateStore.setState({ canInstall: currentCanInstall });
      }
    } catch {}
  };
  window.addEventListener('focus', refreshInstallStatus);
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) refreshInstallStatus();
    });
  }
}
