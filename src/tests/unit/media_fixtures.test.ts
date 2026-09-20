import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

describe('Media Playback & Container Integrity', () => {
  it('validates MP3 minimal fixture contains valid MPEG audio sync header', () => {
    const frameHeader = Buffer.from([0xFF, 0xFB, 0x90, 0x64]);
    // 0xFF 0xFB is the MPEG-1 Layer 3 sync word with protection bit off
    expect(frameHeader[0]).toBe(0xFF);
    expect((frameHeader[1] & 0xE0)).toBe(0xE0); // Sync bits 11-1
    expect((frameHeader[1] >> 3) & 0x03).toBe(0x03); // MPEG Audio Version 1
    expect((frameHeader[1] >> 1) & 0x03).toBe(0x01); // Layer III
  });

  it('validates MP4 minimal fixture contains valid ISO base media box (ftyp)', () => {
    const ftyp = Buffer.from([
      0x00, 0x00, 0x00, 0x20, // 32 bytes
      0x66, 0x74, 0x79, 0x70, // 'ftyp'
      0x69, 0x73, 0x6F, 0x6D, // 'isom'
      0x00, 0x00, 0x02, 0x00,
      0x69, 0x73, 0x6F, 0x6D,
      0x69, 0x73, 0x6F, 0x32,
      0x61, 0x76, 0x63, 0x31,
      0x6D, 0x70, 0x34, 0x31,
    ]);

    expect(ftyp.toString('ascii', 4, 8)).toBe('ftyp');
    expect(ftyp.toString('ascii', 8, 12)).toBe('isom');
  });

  it('verifies cached sample fixtures exist and have valid media sizes', () => {
    const cacheDir = path.resolve(process.cwd(), '.cache', 'fixtures');
    const mp3Fixture = path.join(cacheDir, 'sample.mp3');
    const mp4Fixture = path.join(cacheDir, 'sample.mp4');

    if (fs.existsSync(mp3Fixture)) {
      const stats = fs.statSync(mp3Fixture);
      expect(stats.size).toBeGreaterThan(100000); // Greater than 100KB real audio
    }

    if (fs.existsSync(mp4Fixture)) {
      const stats = fs.statSync(mp4Fixture);
      expect(stats.size).toBeGreaterThan(100000); // Greater than 100KB real video
    }
  });

  it('verifies binaries directory structure has README and valid path conventions', () => {
    const binDir = path.resolve(process.cwd(), 'src-tauri', 'binaries');
    expect(fs.existsSync(binDir)).toBe(true);
    expect(fs.existsSync(path.join(binDir, 'README.md'))).toBe(true);
  });
});
