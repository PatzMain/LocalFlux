import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { downloadFile, readBinaryChecksum } from '../../../scripts/setup-binaries.mjs';

describe('Verified binary setup', () => {
  let directory: string;
  beforeEach(() => { directory = fs.mkdtempSync(path.join(os.tmpdir(), 'localflux-binary-test-')); });
  afterEach(() => {
    fs.rmSync(directory, { recursive: true, force: true });
    vi.restoreAllMocks();
  });
  it('selects the exact binary checksum from an official sums file', () => {
    const hash = 'a'.repeat(64);
    const checksums = `${'b'.repeat(64)}  yt-dlp_linux\n${hash}  yt-dlp.exe\n`;
    expect(readBinaryChecksum(checksums, 'yt-dlp.exe')).toBe(hash);
    expect(() => readBinaryChecksum(checksums, 'missing')).toThrow(/not found/);
  });
  it('promotes a streamed binary only after its SHA-256 matches', async () => {
    const bytes = Buffer.from('verified-binary-payload');
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(bytes));
    const destination = path.join(directory, 'yt-dlp.exe');
    const hash = createHash('sha256').update(bytes).digest('hex');
    await downloadFile('https://github.com/yt-dlp/yt-dlp/releases/download/test/yt-dlp.exe', destination, hash);
    expect(fs.readFileSync(destination)).toEqual(bytes);
    expect(fs.readdirSync(directory)).toEqual(['yt-dlp.exe']);
  });
  it('discards a corrupt or substituted download and preserves an existing binary', async () => {
    const destination = path.join(directory, 'yt-dlp.exe');
    fs.writeFileSync(destination, 'existing-binary');
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('substituted-payload'));
    await expect(downloadFile('https://github.com/yt-dlp/yt-dlp/releases/download/test/yt-dlp.exe', destination, 'a'.repeat(64))).rejects.toThrow(/does not match/);
    expect(fs.readFileSync(destination, 'utf8')).toBe('existing-binary');
    expect(fs.readdirSync(directory)).toEqual(['yt-dlp.exe']);
  });
});
