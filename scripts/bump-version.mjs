import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

export function calculateNextVersion(currentVersion, bumpTypeOrVersion = 'patch') {
  const semverRegex = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/;
  const match = currentVersion.trim().match(semverRegex);
  if (!match) {
    throw new Error(`Invalid current semver version: "${currentVersion}"`);
  }

  let major = parseInt(match[1], 10);
  let minor = parseInt(match[2], 10);
  let patch = parseInt(match[3], 10);

  const bump = bumpTypeOrVersion.toLowerCase().trim().replace(/^--?/, '');

  if (bump === 'patch') {
    patch += 1;
    return `${major}.${minor}.${patch}`;
  } else if (bump === 'minor') {
    minor += 1;
    patch = 0;
    return `${major}.${minor}.${patch}`;
  } else if (bump === 'major') {
    major += 1;
    minor = 0;
    patch = 0;
    return `${major}.${minor}.${patch}`;
  } else if (semverRegex.test(bumpTypeOrVersion)) {
    return bumpTypeOrVersion.trim();
  } else {
    throw new Error(`Invalid bump type or semver string: "${bumpTypeOrVersion}". Use "patch", "minor", "major", or "X.Y.Z".`);
  }
}

export function updatePackageJson(pkgPath, newVersion) {
  const content = fs.readFileSync(pkgPath, 'utf8');
  const json = JSON.parse(content);
  const oldVersion = json.version;
  json.version = newVersion;
  fs.writeFileSync(pkgPath, JSON.stringify(json, null, 2) + '\n', 'utf8');
  return { oldVersion, newVersion };
}

export function updatePackageLockJson(lockPath, newVersion) {
  if (!fs.existsSync(lockPath)) return false;
  const content = fs.readFileSync(lockPath, 'utf8');
  const json = JSON.parse(content);
  json.version = newVersion;
  if (json.packages && json.packages['']) {
    json.packages[''].version = newVersion;
  }
  fs.writeFileSync(lockPath, JSON.stringify(json, null, 2) + '\n', 'utf8');
  return true;
}

export function updateCargoToml(cargoPath, newVersion) {
  const content = fs.readFileSync(cargoPath, 'utf8');
  // Match only the version in the [package] block
  const packageBlockRegex = /(\[package\][\s\S]*?version\s*=\s*)"([^"]+)"/;
  if (!packageBlockRegex.test(content)) {
    throw new Error(`Could not find version inside [package] block of ${cargoPath}`);
  }
  const updated = content.replace(packageBlockRegex, `$1"${newVersion}"`);
  fs.writeFileSync(cargoPath, updated, 'utf8');
  return true;
}

export function updateCargoLock(lockPath, newVersion) {
  if (!fs.existsSync(lockPath)) return false;
  const content = fs.readFileSync(lockPath, 'utf8');
  const appPackage = /(\[\[package\]\]\s*name = "localflux"\s*version = ")[^"]+(")/;
  if (!appPackage.test(content)) throw new Error(`Could not find localflux package in ${lockPath}`);
  fs.writeFileSync(lockPath, content.replace(appPackage, (_, prefix, suffix) => `${prefix}${newVersion}${suffix}`), 'utf8');
  return true;
}

export function updateTauriConfig(configPath, newVersion) {
  const content = fs.readFileSync(configPath, 'utf8');
  const json = JSON.parse(content);
  json.version = newVersion;
  fs.writeFileSync(configPath, JSON.stringify(json, null, 2) + '\n', 'utf8');
  return true;
}

export function updateTauriProperties(propPath, newVersion) {
  if (!fs.existsSync(propPath)) return false;
  let content = fs.readFileSync(propPath, 'utf8');
  
  // Update or set tauri.android.versionName
  if (content.includes('tauri.android.versionName=')) {
    content = content.replace(/tauri\.android\.versionName=.*/, `tauri.android.versionName=${newVersion}`);
  } else {
    content += `\ntauri.android.versionName=${newVersion}\n`;
  }

  // Increment tauri.android.versionCode if present
  const codeMatch = content.match(/tauri\.android\.versionCode=(\d+)/);
  if (codeMatch) {
    const nextCode = parseInt(codeMatch[1], 10) + 1;
    content = content.replace(/tauri\.android\.versionCode=\d+/, `tauri.android.versionCode=${nextCode}`);
  }

  fs.writeFileSync(propPath, content.trim() + '\n', 'utf8');
  return true;
}

export function updateChangelog(changelogPath, newVersion) {
  const today = new Date().toISOString().split('T')[0];
  const newHeader = `## [${newVersion}] - ${today}\n\n### Changed\n- Version bump to v${newVersion}\n`;

  if (!fs.existsSync(changelogPath)) {
    const initialContent = `# Changelog\n\nAll notable changes to the LocalFlux project will be documented in this file.\n\n${newHeader}\n`;
    fs.writeFileSync(changelogPath, initialContent, 'utf8');
    return true;
  }

  const content = fs.readFileSync(changelogPath, 'utf8');
  if (content.includes(`## [${newVersion}]`)) {
    // Already has entry for this version
    return false;
  }

  // Find position after initial changelog description / first release heading
  const firstHeadingRegex = /(##\s*\[.+?\])/;
  if (firstHeadingRegex.test(content)) {
    const updated = content.replace(firstHeadingRegex, `${newHeader}\n$1`);
    fs.writeFileSync(changelogPath, updated, 'utf8');
  } else {
    fs.writeFileSync(changelogPath, `${content.trim()}\n\n${newHeader}\n`, 'utf8');
  }
  return true;
}

export function bumpVersion(rootDir = ROOT_DIR, bumpTypeOrVersion = 'patch') {
  const pkgPath = path.join(rootDir, 'package.json');
  const lockPath = path.join(rootDir, 'package-lock.json');
  const cargoPath = path.join(rootDir, 'src-tauri', 'Cargo.toml');
  const cargoLockPath = path.join(rootDir, 'src-tauri', 'Cargo.lock');
  const tauriConfPath = path.join(rootDir, 'src-tauri', 'tauri.conf.json');
  const tauriPropPath = path.join(rootDir, 'src-tauri', 'gen', 'android', 'app', 'tauri.properties');
  const changelogPath = path.join(rootDir, 'CHANGELOG.md');

  if (!fs.existsSync(pkgPath)) {
    throw new Error(`package.json not found at ${pkgPath}`);
  }

  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
  const currentVersion = pkg.version;
  const newVersion = calculateNextVersion(currentVersion, bumpTypeOrVersion);

  updatePackageJson(pkgPath, newVersion);
  updatePackageLockJson(lockPath, newVersion);
  updateCargoToml(cargoPath, newVersion);
  updateCargoLock(cargoLockPath, newVersion);
  updateTauriConfig(tauriConfPath, newVersion);
  updateTauriProperties(tauriPropPath, newVersion);
  updateChangelog(changelogPath, newVersion);

  return {
    previousVersion: currentVersion,
    newVersion,
    files: [
      pkgPath,
      lockPath,
      cargoPath,
      cargoLockPath,
      tauriConfPath,
      tauriPropPath,
      changelogPath
    ].filter(p => fs.existsSync(p))
  };
}

// CLI execution check
if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  const bumpArg = process.argv[2] || 'patch';
  try {
    const result = bumpVersion(ROOT_DIR, bumpArg);
    console.log(`[Version Bump] Successfully bumped version from v${result.previousVersion} -> v${result.newVersion}`);
    console.log(`Synchronized files:`);
    result.files.forEach(f => console.log(`  - ${path.relative(ROOT_DIR, f)}`));
  } catch (err) {
    console.error(`[Version Bump Error] ${err.message}`);
    process.exit(1);
  }
}
