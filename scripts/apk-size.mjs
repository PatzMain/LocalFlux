import { closeSync, fstatSync, openSync, readSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Read ZIP metadata only. No APK extraction, third-party packages or Android SDK
// are needed, and archive filenames are never interpreted as filesystem paths.
function readAt(fd, length, position) {
  const buffer = Buffer.alloc(length);
  let read = 0;
  while (read < length) {
    const count = readSync(fd, buffer, read, length - read, position + read);
    if (!count) throw new Error('Truncated APK ZIP metadata');
    read += count;
  }
  return buffer;
}

function category(name) {
  if (/^lib\/[^/]+\/libff(?:mpeg|probe)(?:\.zip)?\.so$/.test(name)) return 'FFmpeg runtime';
  if (/^lib\/[^/]+\/libpython(?:\.zip)?\.so$/.test(name)) return 'Python runtime';
  if (/^lib\/[^/]+\/liblocalflux_lib\.so$/.test(name)) return 'Rust + embedded frontend';
  if (/^lib\//.test(name)) return 'Other native libraries';
  if (/^classes\d*\.dex$/.test(name)) return 'Java/Kotlin bytecode';
  if (name.startsWith('res/') || name === 'resources.arsc') return 'Resources + yt-dlp';
  return 'Other archive entries';
}

function inspect(apkPath) {
  const absolutePath = path.resolve(apkPath);
  const fd = openSync(absolutePath, 'r');
  try {
    const bytes = fstatSync(fd).size;
    const tailSize = Math.min(bytes, 65_557);
    const tail = readAt(fd, tailSize, bytes - tailSize);
    let eocd = -1;
    for (let offset = tail.length - 22; offset >= 0; offset--) {
      if (tail.readUInt32LE(offset) === 0x06054b50 && offset + 22 + tail.readUInt16LE(offset + 20) === tail.length) {
        eocd = offset;
        break;
      }
    }
    if (eocd < 0) throw new Error('APK is not a valid ZIP archive');
    const entryCount = tail.readUInt16LE(eocd + 10);
    const directoryBytes = tail.readUInt32LE(eocd + 12);
    const directoryOffset = tail.readUInt32LE(eocd + 16);
    if (entryCount === 0xffff || directoryBytes === 0xffffffff || directoryOffset === 0xffffffff) {
      throw new Error('ZIP64 APKs are not supported by this size reporter');
    }
    if (tail.readUInt16LE(eocd + 4) || tail.readUInt16LE(eocd + 6) || tail.readUInt16LE(eocd + 8) !== entryCount) {
      throw new Error('Multi-volume ZIP archives are not APKs');
    }
    if (directoryOffset + directoryBytes > bytes - tailSize + eocd) throw new Error('Invalid ZIP central directory');
    const directory = readAt(fd, directoryBytes, directoryOffset);
    const entries = [];
    const groups = new Map();
    const abis = new Set();
    let offset = 0;
    let compressedPayloadBytes = 0;
    let uncompressedPayloadBytes = 0;
    for (let index = 0; index < entryCount; index++) {
      if (offset + 46 > directory.length || directory.readUInt32LE(offset) !== 0x02014b50) {
        throw new Error('Invalid ZIP central directory entry');
      }
      const compressedBytes = directory.readUInt32LE(offset + 20);
      const uncompressedBytes = directory.readUInt32LE(offset + 24);
      const nameBytes = directory.readUInt16LE(offset + 28);
      const extraBytes = directory.readUInt16LE(offset + 30);
      const commentBytes = directory.readUInt16LE(offset + 32);
      const nextOffset = offset + 46 + nameBytes + extraBytes + commentBytes;
      if (nextOffset > directory.length) throw new Error('Truncated ZIP entry');
      if (compressedBytes === 0xffffffff || uncompressedBytes === 0xffffffff) throw new Error('ZIP64 entries are not supported');
      const name = directory.toString('utf8', offset + 46, offset + 46 + nameBytes);
      const groupName = category(name);
      const group = groups.get(groupName) ?? { name: groupName, compressedBytes: 0, uncompressedBytes: 0, entries: 0 };
      group.compressedBytes += compressedBytes;
      group.uncompressedBytes += uncompressedBytes;
      group.entries++;
      groups.set(groupName, group);
      entries.push({ name, compressedBytes, uncompressedBytes });
      compressedPayloadBytes += compressedBytes;
      uncompressedPayloadBytes += uncompressedBytes;
      const abi = /^lib\/([^/]+)\//.exec(name)?.[1];
      if (abi) abis.add(abi);
      offset = nextOffset;
    }
    return {
      path: absolutePath,
      bytes,
      compressedPayloadBytes,
      uncompressedPayloadBytes,
      archiveOverheadBytes: bytes - compressedPayloadBytes,
      abis: [...abis].sort(),
      groups: [...groups.values()].sort((a, b) => b.compressedBytes - a.compressedBytes),
      largestEntries: entries.sort((a, b) => b.compressedBytes - a.compressedBytes).slice(0, 10),
    };
  } finally {
    closeSync(fd);
  }
}

function main() {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const args = process.argv.slice(2);
  let apkPath;
  let baselinePath;
  let json = false;
  for (let index = 0; index < args.length; index++) {
    const argument = args[index];
    if (argument === '--json') json = true;
    else if (argument === '--baseline') {
      baselinePath = args[++index];
      if (!baselinePath || baselinePath.startsWith('--')) throw new Error('--baseline requires an APK path');
    } else if (!argument.startsWith('-') && !apkPath) apkPath = argument;
    else throw new Error('Usage: node scripts/apk-size.mjs [APK] [--baseline APK] [--json]');
  }
  const report = inspect(apkPath ?? path.join(root, 'dist-apk/LocalFlux-release.apk'));
  if (baselinePath) {
    const baseline = inspect(baselinePath);
    report.baseline = { path: baseline.path, bytes: baseline.bytes };
    report.savedBytes = baseline.bytes - report.bytes;
    report.reductionPercent = baseline.bytes ? 100 * report.savedBytes / baseline.bytes : 0;
    report.groupChanges = report.groups.map(group => ({
      name: group.name,
      savedBytes: (baseline.groups.find(previous => previous.name === group.name)?.compressedBytes ?? 0) - group.compressedBytes,
    }));
  }
  if (json) console.log(JSON.stringify(report, null, 2));
  else {
    const mb = bytes => (bytes / 1_000_000).toFixed(2);
    console.log(`APK: ${mb(report.bytes)} MB (${(report.bytes / 1_048_576).toFixed(2)} MiB); ABI: ${report.abis.join(', ') || 'none'}`);
    for (const group of report.groups) console.log(`  ${group.name}: ${mb(group.compressedBytes)} MB (${(100 * group.compressedBytes / report.bytes).toFixed(1)}%)`);
    console.log(`  ZIP/signing/alignment overhead: ${mb(report.archiveOverheadBytes)} MB`);
    if (report.baseline) console.log(`Compared with baseline: ${mb(report.savedBytes)} MB saved (${report.reductionPercent.toFixed(1)}% reduction)`);
    console.log('Sizes above describe APK download bytes. Extracted native runtimes require additional device storage.');
  }
}

try {
  main();
} catch (error) {
  console.error(`APK size report failed: ${error.message}`);
  process.exitCode = 1;
}
