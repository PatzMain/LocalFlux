import { safeInvoke } from '../../utils/ipc';
import tauriConfig from '../../../src-tauri/tauri.conf.json';
import packageInfo from '../../../package.json';
import { UpdateInfo, ApkDownloadProgress } from './types';

const SNOOZE_STORAGE_KEY = 'localflux_update_snooze_until';
const GITHUB_TOKEN_STORAGE_KEY = 'localflux_github_pat';
const DEFAULT_OWNER = 'PatzMain';
const DEFAULT_REPO = 'LocalFlux';
export const CURRENT_APP_VERSION: string = tauriConfig.version || packageInfo.version;

export function isTrustedUpdateUrl(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password || (url.port && url.port !== '443')) return false;
    return ['github.com', 'api.github.com', 'release-assets.githubusercontent.com', 'objects.githubusercontent.com', 'github-releases.githubusercontent.com'].includes(url.hostname) ||
      /^github-production-release-asset-[a-zA-Z0-9-]+\.amazonaws\.com$/.test(url.hostname);
  } catch { return false; }
}

function isSafeApkFileName(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 200 && /^[^/\\:\u0000-\u001f\u007f]+\.apk$/i.test(value);
}

export function isNewerVersion(remoteTagOrVersion: string, currentVersion: string): boolean {
  const clean = (v: string) => v.trim().replace(/^[vV]/, '').split('-')[0];
  const rParts = clean(remoteTagOrVersion).split('.').map(p => parseInt(p, 10) || 0);
  const cParts = clean(currentVersion).split('.').map(p => parseInt(p, 10) || 0);

  const maxLen = Math.max(rParts.length, cParts.length);
  for (let i = 0; i < maxLen; i++) {
    const r = rParts[i] ?? 0;
    const c = cParts[i] ?? 0;
    if (r > c) return true;
    if (r < c) return false;
  }
  return false;
}

const memoryStore: Record<string, string> = {};
const safeStorage = {
  getItem: (key: string): string | null => {
    try {
      if (typeof localStorage !== 'undefined') {
        return localStorage.getItem(key);
      }
    } catch {}
    return memoryStore[key] ?? null;
  },
  setItem: (key: string, value: string): void => {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(key, value);
        return;
      }
    } catch {}
    memoryStore[key] = value;
  },
  removeItem: (key: string): void => {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.removeItem(key);
        return;
      }
    } catch {}
    delete memoryStore[key];
  },
};

export function isSnoozed(): boolean {
  try {
    const stored = safeStorage.getItem(SNOOZE_STORAGE_KEY);
    if (!stored) return false;
    const snoozeUntil = parseInt(stored, 10);
    return Date.now() < snoozeUntil;
  } catch {
    return false;
  }
}

export function snoozeFor24Hours(): void {
  try {
    const until = Date.now() + 24 * 60 * 60 * 1000;
    safeStorage.setItem(SNOOZE_STORAGE_KEY, until.toString());
  } catch (e) {
    console.error('Failed to store snooze timestamp:', e);
  }
}

export function clearSnooze(): void {
  try {
    safeStorage.removeItem(SNOOZE_STORAGE_KEY);
  } catch (e) {
    console.error('Failed to clear snooze:', e);
  }
}

// Optional credentials live only in memory; remove old plaintext persistence.
let sessionGitHubToken = '';
export function getStoredGitHubToken(): string {
  safeStorage.removeItem(GITHUB_TOKEN_STORAGE_KEY);
  return sessionGitHubToken;
}

export function setStoredGitHubToken(token: string): void {
  try {
    safeStorage.removeItem(GITHUB_TOKEN_STORAGE_KEY);
    sessionGitHubToken = token.trim();
  } catch (e) {
    console.error('Failed to store GitHub token:', e);
  }
}

export interface TokenValidationResult {
  valid: boolean;
  repoName?: string;
  error?: string;
}

export async function validateGitHubToken(
  token: string,
  owner: string = DEFAULT_OWNER,
  repo: string = DEFAULT_REPO
): Promise<TokenValidationResult> {
  const clean = token.trim();
  if (!clean) {
    return { valid: false, error: 'Token is empty.' };
  }

  try {
    const response = await fetch(`https://api.github.com/repos/${owner}/${repo}`, {
      headers: {
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        Authorization: `Bearer ${clean}`,
      },
    });

    if (response.ok) {
      const data = await response.json();
      return { valid: true, repoName: data.full_name || `${owner}/${repo}` };
    }

    if (response.status === 401) {
      return { valid: false, error: 'Bad credentials or expired token.' };
    }
    if (response.status === 404 || response.status === 403) {
      return {
        valid: false,
        error: `Token does not have read access to ${owner}/${repo}. Ensure repository permissions include 'Contents: Read'.`,
      };
    }
    return { valid: false, error: `GitHub API error: ${response.status} ${response.statusText}` };
  } catch (err: any) {
    return { valid: false, error: err?.message || 'Network connection failed.' };
  }
}

export async function checkForUpdate(
  token?: string,
  currentVersion: string = CURRENT_APP_VERSION,
  owner: string = DEFAULT_OWNER,
  repo: string = DEFAULT_REPO
): Promise<UpdateInfo | null> {
  const url = `https://api.github.com/repos/${owner}/${repo}/releases`;
  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
  };

  const effectiveToken = token?.trim() || getStoredGitHubToken();
  if (effectiveToken) {
    headers['Authorization'] = `Bearer ${effectiveToken}`;
  }

  const response = await fetch(url, { headers, redirect: 'error' });
  if (!response.ok) {
    throw new Error(`GitHub API check failed with status: ${response.status} ${response.statusText}`);
  }

  const releases: any[] = await response.json();
  if (!Array.isArray(releases)) {
    return null;
  }

  for (const rel of releases) {
    if (rel.draft || rel.prerelease) continue;

    const remoteTag = rel.tag_name || '';
    if (isNewerVersion(remoteTag, currentVersion)) {
      const assets = Array.isArray(rel.assets) ? rel.assets.filter((asset: any) =>
        asset && isSafeApkFileName(asset.name) && isTrustedUpdateUrl(effectiveToken ? asset.url : asset.browser_download_url)
      ) : [];
      const cleanVer = remoteTag.replace(/^[vV]/, '');
      const apkAsset =
        assets.find(
          (a: any) =>
            typeof a.name === 'string' &&
            a.name.endsWith('.apk') &&
            (a.name.includes(remoteTag) || a.name.includes(cleanVer))
        ) ||
        assets.find((a: any) => typeof a.name === 'string' && a.name.endsWith('.apk'));

      if (apkAsset) {
        // For private repos using a token, use the asset API endpoint
        const downloadUrl = effectiveToken ? apkAsset.url : apkAsset.browser_download_url;

        return {
          version: cleanVer,
          tagName: remoteTag,
          releaseNotes: rel.body || '',
          downloadUrl,
          assetName: apkAsset.name,
          assetSize: apkAsset.size || 0,
          publishedAt: rel.published_at || new Date().toISOString(),
        };
      }
    }
  }

  return null;
}

const getNativeBridge = () => {
  if (typeof window === 'undefined') return null;
  return window.SafBridge || window.AndroidSaf || null;
};

export function canInstallPackages(): boolean {
  const bridge = getNativeBridge();
  if (bridge && typeof bridge.canInstallPackages === 'function') {
    return bridge.canInstallPackages();
  }
  return true;
}

export function openInstallPermissionSettings(): void {
  const bridge = getNativeBridge();
  if (bridge && typeof bridge.openInstallPermissionSettings === 'function') {
    bridge.openInstallPermissionSettings();
  }
}

export function cancelDownloadApk(): void {
  const bridge = getNativeBridge();
  if (bridge) {
    try {
      if (typeof bridge.cancelApkDownload === 'function') {
        bridge.cancelApkDownload();
      } else if (typeof bridge.cancelDownload === 'function') {
        bridge.cancelDownload();
      }
    } catch (e) {
      console.error('Failed to cancel download via native bridge:', e);
    }
  }
}

let activeSimTimer: any = null;

export function downloadApk(
  downloadUrl: string,
  fileName: string,
  token?: string,
  onProgress?: (progress: ApkDownloadProgress) => void
): () => void {
  const effectiveToken = token?.trim() || getStoredGitHubToken();
  if (!isTrustedUpdateUrl(downloadUrl)) throw new Error('Update downloads require a trusted GitHub HTTPS URL.');
  if (!isSafeApkFileName(fileName)) throw new Error('Update downloads require a safe APK file name.');
  const updateUrl = new URL(downloadUrl);
  const authHeader = effectiveToken && updateUrl.hostname === 'api.github.com'
    ? `Bearer ${effectiveToken}` : null;

  let active = true;

  const handleCustomEvent = (event: Event) => {
    if (!active) return;
    const customEvt = event as CustomEvent<ApkDownloadProgress>;
    if (customEvt.detail && onProgress) {
      onProgress(customEvt.detail);
    }
  };

  window.addEventListener('localflux-apk-download-progress', handleCustomEvent);

  // Expose fallback direct JS callback
  window.onApkDownloadProgress = (bytes, totalBytes, percent, finished, error, path) => {
    if (!active) return;
    if (onProgress) {
      onProgress({ bytes, totalBytes, percent, finished, error, path });
    }
  };

  const bridge = getNativeBridge();
  if (bridge && typeof bridge.downloadApk === 'function') {
    bridge.downloadApk(downloadUrl, authHeader, fileName);
  } else {
    // Desktop or test environment fallback: simulate download or use Tauri invoke
    console.log('[UpdateService] Native bridge unavailable, using desktop fallback simulation.');
    simulateDesktopDownload(fileName, onProgress);
  }

  return () => {
    active = false;
    cancelDownloadApk();
    if (activeSimTimer) {
      clearInterval(activeSimTimer);
      activeSimTimer = null;
    }
    window.removeEventListener('localflux-apk-download-progress', handleCustomEvent);
    if (window.onApkDownloadProgress) {
      window.onApkDownloadProgress = undefined;
    }
  };
}

export async function installApk(filePath: string): Promise<boolean> {
  const bridge = getNativeBridge();
  if (bridge && typeof bridge.installApk === 'function') {
    return bridge.installApk(filePath);
  }

  try {
    return await safeInvoke<boolean>('install_update', { filePath });
  } catch (e) {
    console.error('Failed to trigger update installer:', e);
    return false;
  }
}

function simulateDesktopDownload(
  fileName: string,
  onProgress?: (progress: ApkDownloadProgress) => void
) {
  if (activeSimTimer) {
    clearInterval(activeSimTimer);
    activeSimTimer = null;
  }

  const total = 18 * 1024 * 1024;
  let current = 0;
  const step = 2 * 1024 * 1024;

  activeSimTimer = setInterval(() => {
    current = Math.min(total, current + step);
    const percent = Math.round((current / total) * 100);
    const finished = current >= total;

    if (onProgress) {
      onProgress({
        bytes: current,
        totalBytes: total,
        percent,
        finished,
        error: null,
        path: finished ? `C:\\Users\\Mock\\Downloads\\${fileName}` : null,
      });
    }

    if (finished) {
      clearInterval(activeSimTimer);
      activeSimTimer = null;
    }
  }, 200);
}
