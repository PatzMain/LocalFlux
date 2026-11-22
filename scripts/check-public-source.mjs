import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const git = (...args) => execFileSync('git', args, { maxBuffer: 256 * 1024 * 1024 });
const secretPatterns = [
  ['private key', /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/],
  ['GitHub credential', /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{60,})\b/],
  ['AWS access key', /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/],
  ['Google API key', /\bAIza[\w-]{35}\b/],
  ['GitLab credential', /\bglpat-[A-Za-z0-9_-]{20,}\b/],
  ['Slack credential', /\bxox[baprs]-[A-Za-z0-9-]{20,}\b/],
  ['Stripe live credential', /\b(?:sk|rk)_live_[A-Za-z0-9]{20,}\b/],
  ['credential in URL', /https?:\/\/[^\s/@"']+:[^\s/@"']+@/],
  ['hardcoded signing password', /(?:storePassword|keyPassword)\s*=\s*(?:(?:[^\r\n;]*\?:)\s*)?["'](?!<)[^"'\r\n]+["']/],
];
const privatePath = /(?:^|\/)(?:\.env(?:\..*)?|signing\.properties|build\.local\.json|local\.properties)$|\.(?:jks|keystore|pem|key|p12|pfx)$/i;
const environmentAccess = /\bprocess\s*\.\s*env\b|\bimport\s*\.\s*meta\s*\.\s*env\b|\b(?:std::)?env::(?:var|vars|var_os|vars_os)\s*\(|\bSystem\s*\.\s*getenv\s*\(|\$env\x3a/;
export function inspect(file, bytes, object = 'working tree') {
  const findings = [];
  if (privatePath.test(file)) findings.push({ file, object, reason: 'private configuration or key file' });
  if (bytes.includes(0)) return findings;
  let content = bytes.toString('utf8');
  // These synthetic URL credentials exercise rejection paths in security tests.
  const maskTestUrls = value => value.replace(/https:\/\/user:pass(?:word)?@(?:api\.github\.com|github\.com|tauri\.localhost|example\.com)\//g, 'TEST_URL/');
  if (/\.(?:test|checks)\.[cm]?[jt]sx?$/.test(file) || /(?:^|\/)src\/test\//.test(file)) content = maskTestUrls(content);
  else if (file.endsWith('.rs') && content.includes('#[cfg(test)]')) {
    const testStart = content.indexOf('#[cfg(test)]');
    content = content.slice(0, testStart) + maskTestUrls(content.slice(testStart));
  }
  for (const [reason, pattern] of secretPatterns) {
    if (pattern.test(content)) findings.push({ file, object, reason });
  }
  if (object === 'working tree' && /\.(?:[cm]?[jt]sx?|rs|kt|kts|ps1)$/.test(file) && environmentAccess.test(content)) {
    findings.push({ file, object, reason: 'project environment-variable access' });
  }
  return findings;
}

export function checkPublicSource(history = false) {
const findings = [];
const files = git('ls-files', '--cached', '--others', '--exclude-standard', '-z').toString('utf8').split('\0').filter(Boolean);
for (const file of files) {
  if (fs.existsSync(file) && fs.statSync(file).isFile()) findings.push(...inspect(file, fs.readFileSync(file)));
}
if (history) {
  const entries = git('rev-list', '--objects', '--all').toString('utf8').trim().split('\n').map(line => {
    const [object, ...parts] = line.split(' ');
    return { object, file: parts.join(' ') };
  }).filter(entry => entry.file);
  const batch = execFileSync('git', ['cat-file', '--batch'], {
    input: entries.map(e => e.object).join('\n') + '\n', maxBuffer: 256 * 1024 * 1024,
  });
  let offset = 0;
  for (const entry of entries) {
    const end = batch.indexOf(10, offset);
    const [, type, length] = batch.subarray(offset, end).toString().split(' ');
    const size = Number(length);
    offset = end + 1;
    if (type === 'blob') findings.push(...inspect(entry.file, batch.subarray(offset, offset + size), entry.object));
    offset += size + 1;
  }
}
return { trackedFiles: files.length, scope: history ? 'working tree and all reachable history' : 'working tree', findings };
}
// Never print matched secrets; report paths and object IDs only.
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const result = checkPublicSource(process.argv.includes('--history'));
  console.log(JSON.stringify(result, null, 2));
  if (result.findings.length) process.exitCode = 1;
}
