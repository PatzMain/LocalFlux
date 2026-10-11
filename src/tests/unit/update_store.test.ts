import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { useUpdateStore } from '../../features/updater/useUpdateStore';
import * as updateService from '../../features/updater/updateService';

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

describe('Update Store (Zustand)', () => {
  beforeEach(() => {
    storageMock.clear();
    updateService.setStoredGitHubToken('');
    useUpdateStore.setState({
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
      githubToken: '',
      canInstall: true,
      statusMessage: null,
    });
    vi.restoreAllMocks();
  });

  afterEach(() => {
    storageMock.clear();
  });

  it('uses a github token without persisting it', () => {
    const store = useUpdateStore.getState();
    store.setGithubToken('ghp_test_token');
    expect(useUpdateStore.getState().githubToken).toBe('ghp_test_token');
    expect(localStorage.getItem('localflux_github_pat')).toBeNull();
  });

  it('validates and saves valid fine-grained token', async () => {
    vi.spyOn(updateService, 'validateGitHubToken').mockResolvedValue({
      valid: true,
      repoName: 'PatzMain/LocalFlux',
    });

    const success = await useUpdateStore.getState().saveAndValidateToken('github_pat_valid123');
    expect(success).toBe(true);

    const state = useUpdateStore.getState();
    expect(state.githubToken).toBe('github_pat_valid123');
    expect(state.tokenValidationStatus).toBe('valid');
    expect(state.tokenValidationError).toBeNull();
    expect(localStorage.getItem('localflux_github_pat')).toBeNull();
  });

  it('handles invalid token in saveAndValidateToken without saving', async () => {
    vi.spyOn(updateService, 'validateGitHubToken').mockResolvedValue({
      valid: false,
      error: 'Token does not have read access.',
    });

    const success = await useUpdateStore.getState().saveAndValidateToken('github_pat_invalid');
    expect(success).toBe(false);

    const state = useUpdateStore.getState();
    expect(state.tokenValidationStatus).toBe('invalid');
    expect(state.tokenValidationError).toBe('Token does not have read access.');
  });

  it('clears token on clearToken()', () => {
    useUpdateStore.setState({
      githubToken: 'github_pat_test',
      tokenValidationStatus: 'valid',
    });
    localStorage.setItem('localflux_github_pat', 'github_pat_test');

    useUpdateStore.getState().clearToken();

    const state = useUpdateStore.getState();
    expect(state.githubToken).toBe('');
    expect(state.tokenValidationStatus).toBe('idle');
    expect(localStorage.getItem('localflux_github_pat')).toBeNull();
  });

  it('checks for update and opens dialog when newer version is found', async () => {
    const mockUpdate = {
      version: '0.2.0',
      tagName: 'v0.2.0',
      releaseNotes: 'Changelog notes',
      downloadUrl: 'https://download.apk',
      assetName: 'LocalFlux-v0.2.0.apk',
      assetSize: 15000000,
      publishedAt: '2026-09-20T00:00:00Z',
    };

    vi.spyOn(updateService, 'checkForUpdate').mockResolvedValue(mockUpdate);
    vi.spyOn(updateService, 'canInstallPackages').mockReturnValue(true);

    await useUpdateStore.getState().check(true);

    const state = useUpdateStore.getState();
    expect(state.hasUpdate).toBe(true);
    expect(state.updateInfo).toEqual(mockUpdate);
    expect(state.isDialogOpen).toBe(true);
    expect(state.statusMessage).toContain('Update v0.2.0 available');
  });

  it('respects snooze during silent startup check', async () => {
    vi.spyOn(updateService, 'isSnoozed').mockReturnValue(true);
    const checkSpy = vi.spyOn(updateService, 'checkForUpdate');

    await useUpdateStore.getState().check(false);

    expect(checkSpy).not.toHaveBeenCalled();
    expect(useUpdateStore.getState().hasUpdate).toBe(false);
  });

  it('manual check bypasses snooze and shows latest version message when no update exists', async () => {
    vi.spyOn(updateService, 'isSnoozed').mockReturnValue(true);
    vi.spyOn(updateService, 'checkForUpdate').mockResolvedValue(null);

    await useUpdateStore.getState().check(true);

    const state = useUpdateStore.getState();
    expect(state.hasUpdate).toBe(false);
    expect(state.statusMessage).toBe('You are running the latest version.');
  });

  it('snooze closes dialog and activates 24h snooze', () => {
    const snoozeSpy = vi.spyOn(updateService, 'snoozeFor24Hours');
    useUpdateStore.setState({ isDialogOpen: true });

    useUpdateStore.getState().snooze();

    expect(snoozeSpy).toHaveBeenCalled();
    expect(useUpdateStore.getState().isDialogOpen).toBe(false);
  });

  it('cancelDownload resets downloading state', () => {
    useUpdateStore.setState({
      isDownloading: true,
      downloadProgress: 50,
      downloadSpeed: '2.5 MB/s',
    });

    useUpdateStore.getState().cancelDownload();

    const state = useUpdateStore.getState();
    expect(state.isDownloading).toBe(false);
    expect(state.downloadProgress).toBe(0);
  });
});
