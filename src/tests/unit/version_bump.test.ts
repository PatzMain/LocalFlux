import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {
  calculateNextVersion,
  bumpVersion,
} from '../../../scripts/bump-version.mjs';

describe('Version Bumper (Unified Versioning Sync)', () => {
  describe('calculateNextVersion', () => {
    it('bumps patch correctly', () => {
      expect(calculateNextVersion('0.1.0', 'patch')).toBe('0.1.1');
      expect(calculateNextVersion('1.2.9', 'patch')).toBe('1.2.10');
    });

    it('bumps minor correctly', () => {
      expect(calculateNextVersion('0.1.5', 'minor')).toBe('0.2.0');
      expect(calculateNextVersion('1.9.3', 'minor')).toBe('1.10.0');
    });

    it('bumps major correctly', () => {
      expect(calculateNextVersion('0.1.5', 'major')).toBe('1.0.0');
      expect(calculateNextVersion('1.9.3', 'major')).toBe('2.0.0');
    });

    it('accepts explicit valid semver', () => {
      expect(calculateNextVersion('0.1.0', '0.5.0')).toBe('0.5.0');
      expect(calculateNextVersion('0.1.0', '1.0.0-beta.1')).toBe('1.0.0-beta.1');
    });

    it('accepts flags with leading dashes', () => {
      expect(calculateNextVersion('0.1.0', '--patch')).toBe('0.1.1');
      expect(calculateNextVersion('0.1.0', '--minor')).toBe('0.2.0');
      expect(calculateNextVersion('0.1.0', '--major')).toBe('1.0.0');
    });

    it('throws on invalid version format', () => {
      expect(() => calculateNextVersion('invalid', 'patch')).toThrow();
      expect(() => calculateNextVersion('1.0.0', 'invalid-type')).toThrow();
    });
  });

  describe('Sync across project files', () => {
    let tempDir: string;

    beforeEach(() => {
      tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'localflux-bump-test-'));
      fs.mkdirSync(path.join(tempDir, 'src-tauri'), { recursive: true });

      // Create test package.json
      fs.writeFileSync(
        path.join(tempDir, 'package.json'),
        JSON.stringify({ name: 'localflux', version: '0.1.0' }, null, 2)
      );

      // Create test Cargo.toml
      fs.writeFileSync(
        path.join(tempDir, 'src-tauri', 'Cargo.toml'),
        `[package]\nname = "localflux"\nversion = "0.1.0"\n\n[dependencies]\ntauri = "2.0"\n`
      );
      fs.writeFileSync(path.join(tempDir, 'src-tauri', 'Cargo.lock'),
        'version = 4\n\n[[package]]\nname = "another-crate"\nversion = "0.1.0"\n\n[[package]]\nname = "localflux"\nversion = "0.1.0"\ndependencies = ["another-crate"]\n');

      // Create test tauri.conf.json
      fs.writeFileSync(
        path.join(tempDir, 'src-tauri', 'tauri.conf.json'),
        JSON.stringify({ productName: 'LocalFlux', version: '0.1.0' }, null, 2)
      );

      // Create test CHANGELOG.md
      fs.writeFileSync(
        path.join(tempDir, 'CHANGELOG.md'),
        `# Changelog\n\n## [0.1.0] - 2026-09-19\n- Initial release\n`
      );
    });

    afterEach(() => {
      if (fs.existsSync(tempDir)) {
        fs.rmSync(tempDir, { recursive: true, force: true });
      }
    });

    it('synchronizes version across all files atomically on patch bump', () => {
      const result = bumpVersion(tempDir, 'patch');
      expect(result.previousVersion).toBe('0.1.0');
      expect(result.newVersion).toBe('0.1.1');

      // Verify package.json
      const pkg = JSON.parse(fs.readFileSync(path.join(tempDir, 'package.json'), 'utf8'));
      expect(pkg.version).toBe('0.1.1');

      // Verify Cargo.toml
      const cargo = fs.readFileSync(path.join(tempDir, 'src-tauri', 'Cargo.toml'), 'utf8');
      expect(cargo).toContain('version = "0.1.1"');
      expect(cargo).toContain('tauri = "2.0"'); // dependency unchanged
      const lock = fs.readFileSync(path.join(tempDir, 'src-tauri', 'Cargo.lock'), 'utf8');
      expect(lock).toContain('name = "localflux"\nversion = "0.1.1"');
      expect(lock).toContain('name = "another-crate"\nversion = "0.1.0"');

      // Verify tauri.conf.json
      const tauriConf = JSON.parse(fs.readFileSync(path.join(tempDir, 'src-tauri', 'tauri.conf.json'), 'utf8'));
      expect(tauriConf.version).toBe('0.1.1');

      // Verify CHANGELOG.md
      const changelog = fs.readFileSync(path.join(tempDir, 'CHANGELOG.md'), 'utf8');
      expect(changelog).toContain('## [0.1.1]');
      expect(changelog).toContain('## [0.1.0]');
    });

    it('synchronizes version on minor bump', () => {
      bumpVersion(tempDir, 'minor');

      const pkg = JSON.parse(fs.readFileSync(path.join(tempDir, 'package.json'), 'utf8'));
      expect(pkg.version).toBe('0.2.0');

      const cargo = fs.readFileSync(path.join(tempDir, 'src-tauri', 'Cargo.toml'), 'utf8');
      expect(cargo).toContain('version = "0.2.0"');

      const tauriConf = JSON.parse(fs.readFileSync(path.join(tempDir, 'src-tauri', 'tauri.conf.json'), 'utf8'));
      expect(tauriConf.version).toBe('0.2.0');
    });
  });
});
