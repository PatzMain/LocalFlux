import fs from 'node:fs';

// Query OSV with exact locked crates.io versions; no credentials or env setup.
const lock = fs.readFileSync(new URL('../src-tauri/Cargo.lock', import.meta.url), 'utf8');
const packages = lock.split('[[package]]').flatMap(block => {
  const name = block.match(/\bname = "([^"]+)"/)?.[1];
  const version = block.match(/\bversion = "([^"]+)"/)?.[1];
  return name && version && block.includes('registry+') ? [{ name, version }] : [];
});
const response = await fetch('https://api.osv.dev/v1/querybatch', {
  method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ queries: packages.map(p => ({ package: { name: p.name, ecosystem: 'crates.io' }, version: p.version })) }),
});
if (!response.ok) throw new Error(`OSV audit failed: HTTP ${response.status}`);
const data = await response.json();
if (!Array.isArray(data.results) || data.results.length !== packages.length) throw new Error('Incomplete OSV audit response');
const findings = data.results.flatMap((result, i) => (result.vulns || []).map(v => ({ ...packages[i], id: v.id })));
console.log(JSON.stringify({ source: 'https://osv.dev', checkedPackages: packages.length, findings }, null, 2));
if (findings.length) process.exitCode = 1;
