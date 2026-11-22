import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Readable, Transform } from 'node:stream';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

export function getGitCommitSha(cwd = ROOT_DIR) {
  try {
    return execSync('git rev-parse HEAD', { cwd, encoding: 'utf8' }).trim();
  } catch (e) {
    throw new Error(`Failed to get current git commit: ${e.message}`);
  }
}

export function getRemoteRepoInfo(cwd = ROOT_DIR) {
  try {
    const remoteUrl = execSync('git remote get-url origin', { cwd, encoding: 'utf8' }).trim();
    // Parse github URL formats:
    // https://github.com/owner/repo.git
    // git@github.com:owner/repo.git
    const match = remoteUrl.match(/github\.com[:/]([^/]+)\/([^/.]+)(?:\.git)?/i);
    if (!match) {
      throw new Error(`Could not parse GitHub owner/repo from remote URL: ${remoteUrl}`);
    }
    return { owner: match[1], repo: match[2] };
  } catch (e) {
    return { owner: 'PatzMain', repo: 'LocalFlux' };
  }
}

export function getGitHubToken(cwd = ROOT_DIR) {
  // 1. Check environment variables
  if (process.env.GITHUB_TOKEN && process.env.GITHUB_TOKEN.trim()) {
    return process.env.GITHUB_TOKEN.trim();
  }
  if (process.env.GH_TOKEN && process.env.GH_TOKEN.trim()) {
    return process.env.GH_TOKEN.trim();
  }

  // 2. Query OS Git Credential Manager via git credential fill
  try {
    const input = 'protocol=https\nhost=github.com\n\n';
    const output = execSync('git credential fill', {
      input,
      cwd,
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'ignore']
    });
    for (const line of output.split('\n')) {
      if (line.startsWith('password=')) {
        const token = line.substring('password='.length).trim();
        if (token) return token;
      }
    }
  } catch {
    // Fallthrough
  }

  return null;
}

export function computeAssetChecksums(distDir, targetVersion = null, options = {}) {
  if (!fs.existsSync(distDir)) {
    return [];
  }

  // 1. Resolve target version: explicit parameter, or package.json version
  let version = targetVersion;
  if (!version) {
    try {
      const pkgPath = path.join(distDir, '..', 'package.json');
      if (fs.existsSync(pkgPath)) {
        version = JSON.parse(fs.readFileSync(pkgPath, 'utf8')).version;
      }
    } catch {}
  }

  const appName = options.appName || 'LocalFlux';
  const isSingle = Boolean(options.single);

  // If version is resolved, explicitly target only primary versioned APK and generic release APK (Catalyst Mobile pattern)
  const targetFileNames = [];
  if (version) {
    const primaryName = `${appName}-v${version}.apk`;
    const genericName = `${appName}-release.apk`;

    const primaryPath = path.join(distDir, primaryName);
    if (fs.existsSync(primaryPath)) {
      targetFileNames.push(primaryName);
    }

    if (!isSingle) {
      const genericPath = path.join(distDir, genericName);
      if (fs.existsSync(genericPath)) {
        targetFileNames.push(genericName);
      }
    }
  }

  // Fallback: If no versioned target matched, process files ending in .apk
  let filesToProcess = targetFileNames;
  if (filesToProcess.length === 0 && !version) {
    filesToProcess = fs.readdirSync(distDir).filter(f => f.endsWith('.apk'));
  }

  return filesToProcess.map(fileName => {
    const fullPath = path.join(distDir, fileName);
    const stat = fs.statSync(fullPath);
    const content = fs.readFileSync(fullPath);
    const hash = crypto.createHash('sha256').update(content).digest('hex');
    const sizeMb = (stat.size / (1024 * 1024)).toFixed(2);
    return { fileName, fullPath, hash, sizeBytes: stat.size, sizeMb };
  });
}

export function extractChangelogSection(changelogPath, version) {
  if (!fs.existsSync(changelogPath)) return '';
  const content = fs.readFileSync(changelogPath, 'utf8');
  const escapedVersion = version.replace(/\./g, '\\.');
  const regex = new RegExp(`##\\s*\\[${escapedVersion}\\][^\n]*\n([\\s\\S]*?)(?=\\n##\\s*\\[|$)`);
  const match = content.match(regex);
  if (match) {
    return match[1].trim();
  }
  return '';
}

export function formatReleaseBody(version, changelogNotes, checksums) {
  let body = `## LocalFlux v${version}\n\n`;
  if (changelogNotes) {
    body += `${changelogNotes}\n\n`;
  } else {
    body += `Release LocalFlux v${version} (arm64-v8a APK).\n\n`;
  }

  body += `### Verified Checksums (SHA-256)\n`;
  body += `| File | Size | SHA-256 Checksum |\n`;
  body += `| :--- | :--- | :--- |\n`;
  for (const item of checksums) {
    body += `| \`${item.fileName}\` | ${item.sizeMb} MB | \`${item.hash}\` |\n`;
  }
  body += `\n*100% locally built and signed release artifact.*`;
  return body;
}

export async function checkCommitPushed(owner, repo, sha, token) {
  const url = `https://api.github.com/repos/${owner}/${repo}/commits/${sha}`;
  const headers = {
    'User-Agent': 'LocalFlux-Release-Publisher',
    'Accept': 'application/vnd.github.v3+json'
  };
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const res = await fetch(url, { headers });
  if (res.status === 200) {
    return true;
  }
  if (res.status === 404) {
    return false;
  }
  // If 403 / rate-limited or private repo without token, return null to warn
  return null;
}

export async function getOrCreateRelease(owner, repo, version, body, token, options = {}) {
  const tagName = `v${version}`;
  const headers = {
    'User-Agent': 'LocalFlux-Release-Publisher',
    'Accept': 'application/vnd.github.v3+json',
    'Authorization': `Bearer ${token}`
  };

  // 1. Check if release exists
  const getUrl = `https://api.github.com/repos/${owner}/${repo}/releases/tags/${tagName}`;
  const getRes = await fetch(getUrl, { headers });

  if (getRes.status === 200) {
    const existing = await getRes.json();
    console.log(`[Publisher] Release "${tagName}" already exists (ID: ${existing.id}). Updating release body...`);
    const patchUrl = `https://api.github.com/repos/${owner}/${repo}/releases/${existing.id}`;
    const patchRes = await fetch(patchUrl, {
      method: 'PATCH',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ body })
    });
    if (!patchRes.ok) {
      console.warn(`[Publisher] Warning: Failed to update release body: ${patchRes.statusText}`);
    }
    return existing;
  }

  // 2. Create release
  console.log(`[Publisher] Creating GitHub Release "${tagName}" for ${owner}/${repo}...`);
  const createUrl = `https://api.github.com/repos/${owner}/${repo}/releases`;
  const createRes = await fetch(createUrl, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      tag_name: tagName,
      name: `LocalFlux v${version}`,
      body,
      draft: Boolean(options.draft),
      prerelease: Boolean(options.prerelease)
    })
  });

  if (!createRes.ok) {
    const errText = await createRes.text();
    throw new Error(`Failed to create release (HTTP ${createRes.status}): ${errText}`);
  }

  return await createRes.json();
}

function renderProgressBar(percent, transferredMb, totalMb, speedMb) {
  const width = 24;
  const completed = Math.round((percent / 100) * width);
  const remaining = width - completed;
  const bar = '='.repeat(Math.max(0, completed - 1)) + (completed > 0 ? '>' : '') + ' '.repeat(Math.max(0, remaining));
  process.stdout.write(`\r  [${bar}] ${percent.toString().padStart(3)}% (${transferredMb}/${totalMb} MB) ${speedMb} MB/s `);
}

export async function uploadAssetWithTelemetry(uploadUrlTemplate, releaseId, asset, token, maxRetries = 3, isParallel = false) {
  const fileName = asset.fileName;
  const filePath = asset.fullPath;
  const totalBytes = asset.sizeBytes;
  const totalMb = asset.sizeMb;

  // GitHub uploads URL template format: https://uploads.github.com/repos/owner/repo/releases/id/assets{?name,label}
  const uploadUrl = uploadUrlTemplate.replace(/\{\?name,label\}/, '') + `?name=${encodeURIComponent(fileName)}`;

  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      console.log(`[Publisher] Uploading ${fileName} (${totalMb} MB) [Attempt ${attempt}/${maxRetries}]...`);

      let transferredBytes = 0;
      let startTime = Date.now();
      let lastReportTime = 0;
      let lastReportPercent = 0;

      const fileStream = fs.createReadStream(filePath);
      const progressTracker = new Transform({
        transform(chunk, encoding, callback) {
          transferredBytes += chunk.length;
          const now = Date.now();
          const percent = Math.min(100, Math.round((transferredBytes / totalBytes) * 100));

          if (isParallel) {
            // In parallel mode, report milestone progress cleanly without line overwriting
            if (percent >= lastReportPercent + 25 || transferredBytes === totalBytes) {
              lastReportPercent = Math.floor(percent / 25) * 25;
              const elapsedSec = Math.max(0.001, (now - startTime) / 1000);
              const speedMb = ((transferredBytes / (1024 * 1024)) / elapsedSec).toFixed(2);
              const currentMb = (transferredBytes / (1024 * 1024)).toFixed(2);
              console.log(`  [Parallel: ${fileName}] ${percent}% (${currentMb}/${totalMb} MB) @ ${speedMb} MB/s`);
            }
          } else {
            if (now - lastReportTime > 200 || transferredBytes === totalBytes) {
              lastReportTime = now;
              const elapsedSec = Math.max(0.001, (now - startTime) / 1000);
              const speedMb = ((transferredBytes / (1024 * 1024)) / elapsedSec).toFixed(2);
              const currentMb = (transferredBytes / (1024 * 1024)).toFixed(2);
              renderProgressBar(percent, currentMb, totalMb, speedMb);
            }
          }
          callback(null, chunk);
        }
      });

      const bodyStream = fileStream.pipe(progressTracker);

      const res = await fetch(uploadUrl, {
        method: 'POST',
        headers: {
          'User-Agent': 'LocalFlux-Release-Publisher',
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/vnd.android.package-archive',
          'Content-Length': totalBytes.toString()
        },
        body: bodyStream,
        // @ts-ignore Node 18+ half duplex stream support
        duplex: 'half'
      });

      if (!isParallel) {
        process.stdout.write('\n');
      }

      if (!res.ok) {
        const errorText = await res.text();
        throw new Error(`Upload failed with HTTP ${res.status}: ${errorText}`);
      }

      console.log(`[Publisher] Successfully uploaded ${fileName}!`);
      return await res.json();
    } catch (err) {
      if (!isParallel) {
        process.stdout.write('\n');
      }
      console.warn(`[Publisher] Warning: Attempt ${attempt} failed for ${fileName}: ${err.message}`);
      if (attempt < maxRetries) {
        const delayMs = Math.pow(2, attempt) * 1000;
        console.log(`[Publisher] Retrying ${fileName} in ${delayMs / 1000}s...`);
        await new Promise(r => setTimeout(r, delayMs));
      } else {
        throw new Error(`Asset upload for ${fileName} failed after ${maxRetries} attempts: ${err.message}`);
      }
    }
  }
}

export async function publishRelease(options = {}) {
  const rootDir = options.rootDir || ROOT_DIR;
  const distDir = path.join(rootDir, 'dist-apk');
  const pkgPath = path.join(rootDir, 'package.json');
  const changelogPath = path.join(rootDir, 'CHANGELOG.md');

  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
  const version = pkg.version;

  console.log(`\n==========================================================`);
  console.log(`      LocalFlux GitHub Release Publisher (v${version})     `);
  console.log(`==========================================================`);

  // 1. Resolve Remote Repo
  const remoteInfo = getRemoteRepoInfo(rootDir);
  const owner = options.owner || remoteInfo.owner;
  const repo = options.repo || remoteInfo.repo;
  console.log(`[Publisher] Target Repository: ${owner}/${repo}`);

  // 2. Resolve Auth Token
  const token = options.token || getGitHubToken(rootDir);
  if (!token) {
    throw new Error(
      `No GitHub token could be resolved. Please authenticate using Git Credential Manager ` +
      `or export GITHUB_TOKEN / GH_TOKEN.`
    );
  }
  console.log(`[Publisher] Authenticated with GitHub via Git Credential Manager / Token.`);

  // 3. Git Pre-Flight Check (prevent publishing unpushed commits)
  if (!options.allowUnpushed) {
    const currentSha = getGitCommitSha(rootDir);
    console.log(`[Publisher] Checking if HEAD commit ${currentSha.substring(0, 8)} is pushed to remote...`);
    const isPushed = await checkCommitPushed(owner, repo, currentSha, token);
    if (isPushed === false) {
      throw new Error(
        `Local commit ${currentSha.substring(0, 8)} has NOT been pushed to ${owner}/${repo}.\n` +
        `Push your commits first, or pass --allow-unpushed to override.`
      );
    } else if (isPushed === true) {
      console.log(`[Publisher] Verified: HEAD commit exists on remote repository.`);
    } else {
      console.log(`[Publisher] Notice: Remote commit check skipped (insufficient scopes or rate-limited).`);
    }
  } else {
    console.log(`[Publisher] --allow-unpushed passed: skipping remote commit verification.`);
  }

  // 4. Compute Checksums of APKs
  const checksums = computeAssetChecksums(distDir, version, options);
  if (checksums.length === 0) {
    throw new Error(
      `Required APK assets for v${version} not found in ${distDir}.\n` +
      `Expected: LocalFlux-v${version}.apk and LocalFlux-release.apk.\n` +
      `Run "npm run build:apk" first!`
    );
  }
  console.log(`[Publisher] Found ${checksums.length} release assets for v${version} in dist-apk/:`);
  checksums.forEach(c => console.log(`  - ${c.fileName} (${c.sizeMb} MB) | SHA-256: ${c.hash.substring(0, 16)}...`));

  // Dry-Run Handling
  if (options.dryRun) {
    console.log(`\n🔍 [DRY-RUN] Execution summary:`);
    console.log(` - Tag: v${version}`);
    console.log(` - Target: ${owner}/${repo}`);
    console.log(` - Assets to publish (${checksums.length}):`);
    checksums.forEach(c => console.log(`   * ${c.fileName} (${c.sizeMb} MB) [SHA-256: ${c.hash}]`));
    console.log(`\n✨ Dry-run validation successful. No remote changes made.\n`);
    return { dryRun: true, version, checksums };
  }

  // 5. Build Release Notes
  const changelogNotes = extractChangelogSection(changelogPath, version);
  const releaseBody = formatReleaseBody(version, changelogNotes, checksums);

  // 6. Create / Update GitHub Release
  const release = await getOrCreateRelease(owner, repo, version, releaseBody, token, options);

  // 7. Parallel Stream Upload Assets
  const uploadUrl = release.upload_url;

  // Pre-clean any existing duplicate assets to avoid race conditions
  if (release.assets && Array.isArray(release.assets)) {
    const toDelete = release.assets.filter(a => checksums.some(c => c.fileName === a.name));
    for (const existing of toDelete) {
      console.log(`[Publisher] Deleting existing asset ${existing.name} (ID: ${existing.id})...`);
      await fetch(`https://api.github.com/repos/${owner}/${repo}/releases/assets/${existing.id}`, {
        method: 'DELETE',
        headers: {
          'User-Agent': 'LocalFlux-Release-Publisher',
          'Authorization': `Bearer ${token}`
        }
      });
    }
    if (toDelete.length > 0) {
      await new Promise(r => setTimeout(r, 500));
    }
  }

  console.log(`\n[Publisher] Uploading ${checksums.length} assets concurrently in parallel...`);
  const isParallel = checksums.length > 1;
  const uploadResults = await Promise.all(
    checksums.map(asset => uploadAssetWithTelemetry(uploadUrl, release.id, asset, token, 3, isParallel))
  );
  release.uploaded_assets = uploadResults;

  console.log(`\n==========================================================`);
  console.log(`      RELEASE PUBLISHED SUCCESSFULLY!                     `);
  console.log(`      URL: ${release.html_url || `https://github.com/${owner}/${repo}/releases/tag/v${version}`} `);
  console.log(`==========================================================\n`);
  return release;
}

// CLI invocation
if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  const args = process.argv.slice(2);
  const allowUnpushed = args.includes('--allow-unpushed');
  const draft = args.includes('--draft');
  const prerelease = args.includes('--prerelease');
  const single = args.includes('--single');
  const dryRun = args.includes('--dry-run');

  publishRelease({ allowUnpushed, draft, prerelease, single, dryRun })
    .then(() => process.exit(0))
    .catch(err => {
      console.error(`\n[Publisher Error] ${err.message}`);
      process.exit(1);
    });
}
