import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';

const BIN_DIR = path.resolve(process.cwd(), 'src-tauri', 'binaries');
const IS_WIN = process.platform === 'win32';
const YTDLP_BIN = path.join(BIN_DIR, IS_WIN ? 'yt-dlp.exe' : 'yt-dlp');
const FFMPEG_BIN = path.join(BIN_DIR, IS_WIN ? 'ffmpeg.exe' : 'ffmpeg');

async function downloadFile(url, destPath) {
  console.log(`[Setup Binaries] Downloading from ${url} ...`);
  const res = await fetch(url, { redirect: 'follow' });
  if (!res.ok || !res.body) {
    throw new Error(`HTTP ${res.status}: ${res.statusText}`);
  }

  const fileStream = fs.createWriteStream(destPath);
  const reader = res.body.getReader();
  let downloaded = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      fileStream.write(Buffer.from(value));
      downloaded += value.length;
    }
  }
  fileStream.end();
  await new Promise((resolve, reject) => {
    fileStream.on('finish', resolve);
    fileStream.on('error', reject);
  });
  console.log(`[Setup Binaries] Saved ${destPath} (${(downloaded / (1024 * 1024)).toFixed(2)} MB)`);
}

function findOnSystem(binaryName) {
  try {
    const cmd = IS_WIN ? `where.exe ${binaryName}` : `which ${binaryName}`;
    const output = execSync(cmd, { stdio: ['pipe', 'pipe', 'ignore'], encoding: 'utf8' }).trim();
    const firstLine = output.split(/\r?\n/)[0]?.trim();
    if (firstLine && fs.existsSync(firstLine)) {
      return firstLine;
    }
  } catch {}

  if (IS_WIN && process.env.LOCALAPPDATA) {
    const wingetPackages = path.join(process.env.LOCALAPPDATA, 'Microsoft', 'WinGet', 'Packages');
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
      await downloadFile('https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe', YTDLP_BIN);
    } else {
      console.log('[Setup Binaries] Downloading yt-dlp for Unix/Linux...');
      await downloadFile('https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp', YTDLP_BIN);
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

main().catch((err) => {
  console.error('[Setup Binaries] Failed:', err);
  process.exit(1);
});
