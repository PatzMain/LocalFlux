import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import {
  computeAssetChecksums,
  extractChangelogSection,
  formatReleaseBody,
  checkCommitPushed,
  getOrCreateRelease,
  uploadAssetWithTelemetry,
} from '../../../scripts/publish-release.mjs';

describe('GitHub Release Publisher', () => {
  let tempDir: string;

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'localflux-publisher-test-'));
  });

  afterEach(() => {
    if (fs.existsSync(tempDir)) {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
    vi.restoreAllMocks();
  });

  describe('computeAssetChecksums', () => {
    it('computes sha256 checksums for all APK files in directory', () => {
      const apk1 = path.join(tempDir, 'LocalFlux-v0.1.0.apk');
      const apk2 = path.join(tempDir, 'LocalFlux-release.apk');
      const dummyTxt = path.join(tempDir, 'ignore.txt');

      fs.writeFileSync(apk1, 'APK-BINARY-DATA-1');
      fs.writeFileSync(apk2, 'APK-BINARY-DATA-2');
      fs.writeFileSync(dummyTxt, 'TEXT-DATA');

      const checksums = computeAssetChecksums(tempDir);
      expect(checksums).toHaveLength(2);

      const item1 = checksums.find((c: { fileName: string }) => c.fileName === 'LocalFlux-v0.1.0.apk');
      expect(item1).toBeDefined();
      const expectedHash1 = crypto.createHash('sha256').update('APK-BINARY-DATA-1').digest('hex');
      expect(item1?.hash).toBe(expectedHash1);

      const item2 = checksums.find((c: { fileName: string }) => c.fileName === 'LocalFlux-release.apk');
      expect(item2).toBeDefined();
      const expectedHash2 = crypto.createHash('sha256').update('APK-BINARY-DATA-2').digest('hex');
      expect(item2?.hash).toBe(expectedHash2);
    });

    it('returns empty array if directory does not exist or has no APKs', () => {
      expect(computeAssetChecksums(path.join(tempDir, 'nonexistent'))).toEqual([]);
      expect(computeAssetChecksums(tempDir)).toEqual([]);
    });
  });

  describe('extractChangelogSection', () => {
    it('extracts release notes for specific version', () => {
      const changelogPath = path.join(tempDir, 'CHANGELOG.md');
      fs.writeFileSync(
        changelogPath,
        `# Changelog\n\n## [0.2.0] - 2026-09-20\n### Added\n- In-app update support\n- Faster builds\n\n## [0.1.0] - 2026-09-19\n- Initial release\n`
      );

      const notes = extractChangelogSection(changelogPath, '0.2.0');
      expect(notes).toContain('In-app update support');
      expect(notes).toContain('Faster builds');
      expect(notes).not.toContain('Initial release');
    });

    it('returns empty string if version not found in changelog', () => {
      const changelogPath = path.join(tempDir, 'CHANGELOG.md');
      fs.writeFileSync(changelogPath, `# Changelog\n\n## [0.1.0] - 2026-09-19\n- Initial release\n`);
      expect(extractChangelogSection(changelogPath, '0.9.9')).toBe('');
    });
  });

  describe('formatReleaseBody', () => {
    it('constructs verified markdown table with checksums and notes', () => {
      const checksums = [
        {
          fileName: 'LocalFlux-v0.1.0.apk',
          fullPath: '/path/1',
          hash: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
          sizeBytes: 10485760,
          sizeMb: '10.00'
        }
      ];

      const body = formatReleaseBody('0.1.0', '- Added local release pipeline', checksums);
      expect(body).toContain('## LocalFlux v0.1.0');
      expect(body).toContain('- Added local release pipeline');
      expect(body).toContain('### Verified Checksums (SHA-256)');
      expect(body).toContain('| `LocalFlux-v0.1.0.apk` | 10.00 MB | `e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855` |');
      expect(body).toContain('100% locally built and signed release artifact.');
    });
  });

  describe('checkCommitPushed', () => {
    it('returns true when commit exists on GitHub', async () => {
      const mockFetch = vi.fn().mockResolvedValue({
        status: 200,
        ok: true
      });
      global.fetch = mockFetch;

      const result = await checkCommitPushed('PatzMain', 'LocalFlux', 'abc1234', 'mock-token');
      expect(result).toBe(true);
      expect(mockFetch).toHaveBeenCalledWith(
        'https://api.github.com/repos/PatzMain/LocalFlux/commits/abc1234',
        expect.objectContaining({
          headers: expect.objectContaining({
            Authorization: 'Bearer mock-token'
          })
        })
      );
    });

    it('returns false when commit is not found (unpushed)', async () => {
      global.fetch = vi.fn().mockResolvedValue({
        status: 404,
        ok: false
      });

      const result = await checkCommitPushed('PatzMain', 'LocalFlux', 'unpushed-sha', 'mock-token');
      expect(result).toBe(false);
    });
  });

  describe('getOrCreateRelease', () => {
    it('creates new release if tag does not exist', async () => {
      const mockRelease = { id: 101, tag_name: 'v0.1.0', upload_url: 'https://uploads.github.com/assets{?name,label}' };
      global.fetch = vi.fn()
        .mockResolvedValueOnce({ status: 404 }) // GET tag -> not found
        .mockResolvedValueOnce({ status: 201, ok: true, json: async () => mockRelease }); // POST release

      const release = await getOrCreateRelease('PatzMain', 'LocalFlux', '0.1.0', 'body text', 'token-xyz');
      expect(release.id).toBe(101);
    });
  });

  describe('uploadAssetWithTelemetry', () => {
    it('successfully uploads an asset using streaming fetch and authorization header', async () => {
      const dummyApk = path.join(tempDir, 'LocalFlux-v0.1.0.apk');
      fs.writeFileSync(dummyApk, 'APK-STREAM-PAYLOAD-BYTES');
      const stat = fs.statSync(dummyApk);

      const mockAsset = {
        fileName: 'LocalFlux-v0.1.0.apk',
        fullPath: dummyApk,
        hash: 'dummyhash',
        sizeBytes: stat.size,
        sizeMb: '0.01',
      };

      global.fetch = vi.fn().mockImplementation(async (_url: string, init: any) => {
        if (init?.body) {
          for await (const _chunk of init.body) {
            // Drain stream so underlying file handle closes cleanly
          }
        }
        return {
          ok: true,
          status: 201,
          json: async () => ({ id: 555, name: 'LocalFlux-v0.1.0.apk', state: 'uploaded' }),
        };
      });

      const res = await uploadAssetWithTelemetry(
        'https://uploads.github.com/repos/PatzMain/LocalFlux/releases/1/assets{?name,label}',
        1,
        mockAsset,
        'ghp_mock_token'
      );

      expect(res.id).toBe(555);
      expect(global.fetch).toHaveBeenCalledWith(
        'https://uploads.github.com/repos/PatzMain/LocalFlux/releases/1/assets?name=LocalFlux-v0.1.0.apk',
        expect.objectContaining({
          method: 'POST',
          headers: expect.objectContaining({
            Authorization: 'Bearer ghp_mock_token',
            'Content-Type': 'application/vnd.android.package-archive',
          }),
        })
      );
    });
  });
});
