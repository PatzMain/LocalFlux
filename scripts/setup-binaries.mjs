import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';

const BIN_DIR = path.resolve(process.cwd(), 'src-tauri', 'binaries');
const IS_WIN = process.platform === 'win32';
const YTDLP_BIN = path.join(BIN_DIR, IS_WIN ? 'yt-dlp.exe' : 'yt-dlp');
const FFMPEG_BIN = path.join(BIN_DIR, IS_WIN ? 'ffmpeg.exe' : 'ffmpeg');

export async function downloadFile(url, destPath, expectedSha256) {
  if (!/^[a-f0-9]{64}$/i.test(expectedSha256 || '')) throw new Error('A trusted SHA-256 checksum is required');
  console.log(`[Setup Binaries] Downloading from ${url} ...`);
  const res = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(120_000) });
  if (!res.ok || !res.body) {
    throw new Error(`HTTP ${res.status}: ${res.statusText}`);
  }

  const tempPath = `${destPath}.${randomUUID()}.partial`;
  const checksum = createHash('sha256');
  let downloaded = 0;
  const verifier = new Transform({
    transform(chunk, _encoding, callback) {
      downloaded += chunk.length;
      if (downloaded > 128 * 1024 * 1024) return callback(new Error('Binary download exceeds 128 MB'));
      checksum.update(chunk);
      callback(null, chunk);
    },
  });
  try {
    await pipeline(Readable.fromWeb(res.body), verifier, fs.createWriteStream(tempPath, { flags: 'wx', mode: 0o600 }));
    if (checksum.digest('hex') !== expectedSha256.toLowerCase()) throw new Error('Downloaded binary SHA-256 does not match the official release');
    fs.renameSync(tempPath, destPath);
  } finally {
    if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath);
  }
  console.log(`[Setup Binaries] Saved ${destPath} (${(downloaded / (1024 * 1024)).toFixed(2)} MB)`);
}

export function readBinaryChecksum(content, fileName) {
  const entry = content.split(/\r?\n/).find(line => line.trim().split(/\s+/).slice(1).join(' ').replace(/^\*/, '') === fileName);
  const checksum = entry?.trim().split(/\s+/)[0];
  if (!/^[a-f0-9]{64}$/i.test(checksum || '')) throw new Error(`Official checksum not found for ${fileName}`);
  return checksum;
}

async function downloadYtdlp(destPath) {
  const releaseResponse = await fetch('https://api.github.com/repos/yt-dlp/yt-dlp/releases/latest', {
    headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'LocalFlux-Binary-Setup' },
    redirect: 'error', signal: AbortSignal.timeout(30_000),
  });
  if (!releaseResponse.ok) throw new Error(`Could not resolve the official yt-dlp release (HTTP ${releaseResponse.status})`);
  const release = await releaseResponse.json();
  if (typeof release.tag_name !== 'string' || !/^[a-zA-Z0-9._-]+$/.test(release.tag_name)) throw new Error('Invalid yt-dlp release tag');
  const releaseBase = `https://github.com/yt-dlp/yt-dlp/releases/download/${release.tag_name}`;
  const checksumResponse = await fetch(`${releaseBase}/SHA2-256SUMS`, { signal: AbortSignal.timeout(30_000) });
  if (!checksumResponse.ok) throw new Error(`Could not read official yt-dlp checksums (HTTP ${checksumResponse.status})`);
  const fileName = IS_WIN ? 'yt-dlp.exe' : 'yt-dlp';
  const checksum = readBinaryChecksum(await checksumResponse.text(), fileName);
  await downloadFile(`${releaseBase}/${fileName}`, destPath, checksum);
}

function findOnSystem(binaryName) {
  try {
    const output = execFileSync(IS_WIN ? 'where.exe' : 'which', [binaryName], { stdio: ['pipe', 'pipe', 'ignore'], encoding: 'utf8' }).trim();
    const firstLine = output.split(/\r?\n/)[0]?.trim();
    if (firstLine && fs.existsSync(firstLine)) {
      return firstLine;
    }
  } catch {}

  if (IS_WIN) {
    const wingetPackages = path.join(os.homedir(), 'AppData', 'Local', 'Microsoft', 'WinGet', 'Packages');
    if (fs.existsSync(wingetPackages)) {
      const queue = [wingetPackages];
      let iterations = 0;
      while (queue.length > 0 && iterations < 500) {
        iterations++;
        const current = queue.shift();
        try {
          const entries = fs.readdirSync(current, { withFileTypes: true });
          for (const entry of entries) {
            const full = path.join(current, entry.name);
            if (entry.isFile() && entry.name.toLowerCase() === binaryName.toLowerCase()) {
              return full;
            }
            if (entry.isDirectory()) {
              queue.push(full);
            }
          }
        } catch {}
      }
    }
  }
  return null;
}

async function main() {
  if (!fs.existsSync(BIN_DIR)) {
    fs.mkdirSync(BIN_DIR, { recursive: true });
  }

  console.log('[Setup Binaries] Checking local media utilities in src-tauri/binaries ...');

  // 1. Check or download yt-dlp
  if (!fs.existsSync(YTDLP_BIN)) {
    const pathYtdlp = findOnSystem(IS_WIN ? 'yt-dlp.exe' : 'yt-dlp');
    if (pathYtdlp) {
      console.log(`[Setup Binaries] Found yt-dlp in PATH at ${pathYtdlp}. Copying to binaries...`);
      fs.copyFileSync(pathYtdlp, YTDLP_BIN);
    } else if (IS_WIN) {
      console.log('[Setup Binaries] yt-dlp.exe not found. Downloading standalone binary...');
      await downloadYtdlp(YTDLP_BIN);
    } else {
      console.log('[Setup Binaries] Downloading yt-dlp for Unix/Linux...');
      await downloadYtdlp(YTDLP_BIN);
      fs.chmodSync(YTDLP_BIN, 0o755);
    }
  } else {
    console.log(`[Setup Binaries] ✓ yt-dlp binary present at ${YTDLP_BIN}`);
  }

  // 2. Check or copy ffmpeg
  if (!fs.existsSync(FFMPEG_BIN)) {
    const pathFfmpeg = findOnSystem(IS_WIN ? 'ffmpeg.exe' : 'ffmpeg');
    if (pathFfmpeg) {
      console.log(`[Setup Binaries] Found ffmpeg at ${pathFfmpeg}. Copying to binaries...`);
      fs.copyFileSync(pathFfmpeg, FFMPEG_BIN);
      const ffprobeSrc = path.join(path.dirname(pathFfmpeg), IS_WIN ? 'ffprobe.exe' : 'ffprobe');
      const ffprobeDest = path.join(BIN_DIR, IS_WIN ? 'ffprobe.exe' : 'ffprobe');
      if (fs.existsSync(ffprobeSrc) && !fs.existsSync(ffprobeDest)) {
        fs.copyFileSync(ffprobeSrc, ffprobeDest);
      }
    } else {
      console.log('[Setup Binaries] ℹ ffmpeg binary not yet in PATH or src-tauri/binaries.');
      console.log('[Setup Binaries] To install ffmpeg on Windows, run: winget install yt-dlp.FFmpeg');
    }
  } else {
    console.log(`[Setup Binaries] ✓ ffmpeg binary present at ${FFMPEG_BIN}`);
  }

  console.log('[Setup Binaries] Setup completed.');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error('[Setup Binaries] Failed:', err);
    process.exit(1);
  });
}
