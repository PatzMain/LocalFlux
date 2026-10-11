import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  isNewerVersion,
  isSnoozed,
  snoozeFor24Hours,
  clearSnooze,
  checkForUpdate,
  canInstallPackages,
  openInstallPermissionSettings,
  downloadApk,
  cancelDownloadApk,
  installApk,
  validateGitHubToken,
  getStoredGitHubToken,
  setStoredGitHubToken,
  isTrustedUpdateUrl,
} from '../../features/updater/updateService';

const storageMock = (() => {
  let store: Record<string, string> = {};
  return {
    getItem: (key: string) => store[key] ?? null,
    setItem: (key: string, value: string) => { store[key] = value; },
    removeItem: (key: string) => { delete store[key]; },
    clear: () => { store = {}; },
  };
})();
(globalThis as any).localStorage = storageMock;
(globalThis as any).window = globalThis;
(globalThis as any).addEventListener = vi.fn();
(globalThis as any).removeEventListener = vi.fn();

describe('Update Service', () => {
  beforeEach(() => {
    storageMock.clear();
    setStoredGitHubToken('');
    vi.restoreAllMocks();
    delete (window as any).SafBridge;
    delete (window as any).AndroidSaf;
  });

  afterEach(() => {
    storageMock.clear();
  });

  describe('isNewerVersion', () => {
    it('detects higher patch versions', () => {
      expect(isNewerVersion('0.1.1', '0.1.0')).toBe(true);
      expect(isNewerVersion('v0.1.1', '0.1.0')).toBe(true);
    });

    it('detects higher minor and major versions', () => {
      expect(isNewerVersion('0.2.0', '0.1.9')).toBe(true);
      expect(isNewerVersion('1.0.0', '0.9.9')).toBe(true);
      expect(isNewerVersion('v2.0.0', '1.9.9')).toBe(true);
    });

    it('handles equal or lower versions correctly', () => {
      expect(isNewerVersion('0.1.0', '0.1.0')).toBe(false);
      expect(isNewerVersion('v0.1.0', '0.1.0')).toBe(false);
      expect(isNewerVersion('0.0.9', '0.1.0')).toBe(false);
      expect(isNewerVersion('0.1.0', '0.2.0')).toBe(false);
    });
  });

  describe('Snooze Cooldown (24 hours)', () => {
    it('manages snooze state in localStorage', () => {
      expect(isSnoozed()).toBe(false);

      snoozeFor24Hours();
      expect(isSnoozed()).toBe(true);

      // Advance time by 25 hours
      const futureTime = Date.now() + 25 * 60 * 60 * 1000;
      vi.spyOn(Date, 'now').mockReturnValue(futureTime);
      expect(isSnoozed()).toBe(false);

      clearSnooze();
      expect(isSnoozed()).toBe(false);
    });
  });

  describe('Session Token', () => {
    it('keeps the GitHub PAT in memory and removes legacy plaintext storage', () => {
      localStorage.setItem('localflux_github_pat', 'legacy-token');
      expect(getStoredGitHubToken()).toBe('');
      expect(localStorage.getItem('localflux_github_pat')).toBeNull();
      setStoredGitHubToken('ghp_test_token_123');
      expect(getStoredGitHubToken()).toBe('ghp_test_token_123');
      expect(localStorage.getItem('localflux_github_pat')).toBeNull();
      setStoredGitHubToken('');
      expect(getStoredGitHubToken()).toBe('');
    });
  });

  describe('checkForUpdate', () => {
    it('finds and maps newer release with APK asset', async () => {
      const mockReleases = [
        {
          tag_name: 'v0.2.0',
          name: 'LocalFlux v0.2.0',
          body: '- In-app updater support\n- Performance enhancements',
          published_at: '2026-09-20T10:00:00Z',
          draft: false,
          prerelease: false,
          assets: [
            {
              name: 'LocalFlux-v0.2.0.apk',
              size: 19450000,
              browser_download_url: 'https://github.com/PatzMain/LocalFlux/releases/download/v0.2.0/LocalFlux-v0.2.0.apk',
              url: 'https://api.github.com/repos/PatzMain/LocalFlux/releases/assets/999',
            },
          ],
        },
      ];

      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => mockReleases,
      } as any);

      const update = await checkForUpdate(undefined, '0.1.0');
      expect(update).not.toBeNull();
      expect(update?.version).toBe('0.2.0');
      expect(update?.tagName).toBe('v0.2.0');
      expect(update?.assetName).toBe('LocalFlux-v0.2.0.apk');
      expect(update?.assetSize).toBe(19450000);
      expect(update?.downloadUrl).toBe(
        'https://github.com/PatzMain/LocalFlux/releases/download/v0.2.0/LocalFlux-v0.2.0.apk'
      );
    });

    it('uses API asset URL when token is provided for private repo', async () => {
      const mockReleases = [
        {
          tag_name: 'v0.2.0',
          draft: false,
          prerelease: false,
          assets: [
            {
              name: 'LocalFlux-v0.2.0.apk',
              size: 19450000,
              browser_download_url: 'https://public.url',
              url: 'https://api.github.com/repos/PatzMain/LocalFlux/releases/assets/999',
            },
          ],
        },
      ];

      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => mockReleases,
      } as any);

      const update = await checkForUpdate('ghp_private_token', '0.1.0');
      expect(update).not.toBeNull();
      expect(update?.downloadUrl).toBe('https://api.github.com/repos/PatzMain/LocalFlux/releases/assets/999');
    });

    it('returns null if installed version is already latest', async () => {
      const mockReleases = [
        {
          tag_name: 'v0.1.0',
          draft: false,
          prerelease: false,
          assets: [{ name: 'LocalFlux-v0.1.0.apk', size: 100 }],
        },
      ];

      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => mockReleases,
      } as any);

      const update = await checkForUpdate(undefined, '0.1.0');
      expect(update).toBeNull();
    });

    it('skips drafts and prereleases', async () => {
      const mockReleases = [
        {
          tag_name: 'v0.3.0',
          draft: true,
          prerelease: false,
          assets: [{ name: 'LocalFlux-v0.3.0.apk', size: 100 }],
        },
        {
          tag_name: 'v0.2.5',
          draft: false,
          prerelease: true,
          assets: [{ name: 'LocalFlux-v0.2.5.apk', size: 100 }],
        },
      ];

      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => mockReleases,
      } as any);

      const update = await checkForUpdate(undefined, '0.1.0');
      expect(update).toBeNull();
    });
  });

  describe('SafBridge integration', () => {
    it('uses window.SafBridge for package permissions and installation when available', async () => {
      const mockInstall = vi.fn().mockReturnValue(true);
      const mockCanInstall = vi.fn().mockReturnValue(false);
      const mockOpenSettings = vi.fn();

      window.SafBridge = {
        installApk: mockInstall,
        canInstallPackages: mockCanInstall,
        openInstallPermissionSettings: mockOpenSettings,
        downloadApk: vi.fn(),
      };

      expect(canInstallPackages()).toBe(false);
      expect(mockCanInstall).toHaveBeenCalled();

      openInstallPermissionSettings();
      expect(mockOpenSettings).toHaveBeenCalled();

      const result = await installApk('/path/to/apk.apk');
      expect(result).toBe(true);
      expect(mockInstall).toHaveBeenCalledWith('/path/to/apk.apk');
    });

    it('delegates cancelDownload to window.SafBridge.cancelDownload', () => {
      const mockCancel = vi.fn();
      window.SafBridge = {
        installApk: vi.fn(),
        canInstallPackages: vi.fn(),
        openInstallPermissionSettings: vi.fn(),
        downloadApk: vi.fn(),
        cancelDownload: mockCancel,
      };

      const cancelFn = downloadApk('https://github.com/PatzMain/LocalFlux/releases/download/v0.2.0/app.apk', 'app.apk');
      cancelFn();
      expect(mockCancel).toHaveBeenCalled();
    });

    it('prefers version-tagged APK asset when multiple APK assets are attached', async () => {
      const mockReleases = [
        {
          tag_name: 'v0.5.0',
          draft: false,
          prerelease: false,
          assets: [
            { name: 'LocalFlux-release.apk', size: 100, browser_download_url: 'https://github.com/PatzMain/LocalFlux/releases/download/v0.5.0/LocalFlux-release.apk' },
            { name: 'LocalFlux-v0.5.0.apk', size: 100, browser_download_url: 'https://github.com/PatzMain/LocalFlux/releases/download/v0.5.0/LocalFlux-v0.5.0.apk' },
          ],
        },
      ];

      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => mockReleases,
      } as any);

      const update = await checkForUpdate(undefined, '0.1.0');
      expect(update).not.toBeNull();
      expect(update?.assetName).toBe('LocalFlux-v0.5.0.apk');
      expect(update?.downloadUrl).toBe('https://github.com/PatzMain/LocalFlux/releases/download/v0.5.0/LocalFlux-v0.5.0.apk');
    });

    it('uses window.AndroidSaf as fallback when window.SafBridge is not defined', async () => {
      const mockInstall = vi.fn().mockReturnValue(true);
      const mockCanInstall = vi.fn().mockReturnValue(true);
      const mockOpenSettings = vi.fn();
      const mockCancelApk = vi.fn();

      window.AndroidSaf = {
        installApk: mockInstall,
        canInstallPackages: mockCanInstall,
        openInstallPermissionSettings: mockOpenSettings,
        downloadApk: vi.fn(),
        cancelApkDownload: mockCancelApk,
      };

      expect(canInstallPackages()).toBe(true);
      expect(mockCanInstall).toHaveBeenCalled();

      openInstallPermissionSettings();
      expect(mockOpenSettings).toHaveBeenCalled();

      const result = await installApk('/path/to/apk.apk');
      expect(result).toBe(true);
      expect(mockInstall).toHaveBeenCalledWith('/path/to/apk.apk');

      cancelDownloadApk();
      expect(mockCancelApk).toHaveBeenCalled();
    });
  });

  describe('Update download trust', () => {
    it('rejects non-GitHub hosts, credentials, cleartext and unexpected ports', () => {
      for (const value of ['https://evil.example/app.apk', 'https://github.com.evil.example/app.apk', 'https://user:password@github.com/app.apk', 'http://github.com/app.apk', 'https://github.com:8443/app.apk']) {
        expect(isTrustedUpdateUrl(value)).toBe(false);
        expect(() => downloadApk(value, 'app.apk')).toThrow(/trusted/);
      }
      expect(isTrustedUpdateUrl('https://release-assets.githubusercontent.com/app.apk')).toBe(true);
    });
    it('rejects unsafe names before invoking the native bridge', () => {
      const bridgeDownload = vi.fn();
      window.SafBridge = { downloadApk: bridgeDownload } as any;
      const url = 'https://github.com/PatzMain/LocalFlux/releases/download/v0.2.0/app.apk';
      for (const fileName of ['../app.apk', 'folder\\app.apk', 'C:app.apk', 'app.txt']) {
        expect(() => downloadApk(url, fileName)).toThrow(/file name/);
      }
      expect(bridgeDownload).not.toHaveBeenCalled();
    });
    it('ignores release assets with untrusted download URLs', async () => {
      global.fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => [{ tag_name: 'v9.0.0', assets: [{ name: 'LocalFlux-v9.0.0.apk', browser_download_url: 'https://evil.example/app.apk' }] }] });
      expect(await checkForUpdate(undefined, '0.1.0')).toBeNull();
    });
    it('sends the session token only to the GitHub API asset endpoint', () => {
      const bridgeDownload = vi.fn();
      window.SafBridge = { downloadApk: bridgeDownload } as any;
      const cancelPublic = downloadApk('https://github.com/PatzMain/LocalFlux/releases/download/v0.2.0/app.apk', 'app.apk', 'test-session-token');
      expect(bridgeDownload).toHaveBeenLastCalledWith(expect.any(String), null, 'app.apk');
      cancelPublic();
      const cancelPrivate = downloadApk('https://api.github.com/repos/PatzMain/LocalFlux/releases/assets/1', 'app.apk', 'test-session-token');
      expect(bridgeDownload).toHaveBeenLastCalledWith(expect.any(String), 'Bearer test-session-token', 'app.apk');
      cancelPrivate();
    });
  });

  describe('validateGitHubToken', () => {
    it('returns error if token is empty or whitespace', async () => {
      const resEmpty = await validateGitHubToken('');
      expect(resEmpty.valid).toBe(false);
      expect(resEmpty.error).toMatch(/empty/i);

      const resWhitespace = await validateGitHubToken('   ');
      expect(resWhitespace.valid).toBe(false);
      expect(resWhitespace.error).toMatch(/empty/i);
    });

    it('sends correct GitHub REST API headers and succeeds with fine-grained PAT', async () => {
      let capturedUrl = '';
      let capturedHeaders: Record<string, string> = {};

      global.fetch = vi.fn().mockImplementation(async (url: string, options: any) => {
        capturedUrl = url;
        capturedHeaders = options.headers;
        return {
          ok: true,
          status: 200,
          json: async () => ({ full_name: 'PatzMain/LocalFlux' }),
        };
      });

      const res = await validateGitHubToken('github_pat_11TESTTOKEN999', 'PatzMain', 'LocalFlux');
      expect(res.valid).toBe(true);
      expect(res.repoName).toBe('PatzMain/LocalFlux');
      expect(capturedUrl).toBe('https://api.github.com/repos/PatzMain/LocalFlux');
      expect(capturedHeaders['Accept']).toBe('application/vnd.github+json');
      expect(capturedHeaders['X-GitHub-Api-Version']).toBe('2022-11-28');
      expect(capturedHeaders['Authorization']).toBe('Bearer github_pat_11TESTTOKEN999');
    });

    it('handles 401 Unauthorized with credential error', async () => {
      global.fetch = vi.fn().mockResolvedValue({
        ok: false,
        status: 401,
        statusText: 'Unauthorized',
      } as any);

      const res = await validateGitHubToken('github_pat_invalid');
      expect(res.valid).toBe(false);
      expect(res.error).toMatch(/bad credentials/i);
    });

    it('handles 404 or 403 with permission guidance', async () => {
      global.fetch = vi.fn().mockResolvedValue({
        ok: false,
        status: 404,
        statusText: 'Not Found',
      } as any);

      const res = await validateGitHubToken('github_pat_scoped_wrong');
      expect(res.valid).toBe(false);
      expect(res.error).toMatch(/read access/i);
    });

    it('handles fetch exceptions cleanly', async () => {
      global.fetch = vi.fn().mockRejectedValue(new Error('Network offline'));

      const res = await validateGitHubToken('github_pat_valid');
      expect(res.valid).toBe(false);
      expect(res.error).toBe('Network offline');
    });
  });
});
