import assert from 'node:assert/strict';
import { test } from 'node:test';
import { inspect } from './check-public-source.mjs';

const scan = (file, text) => inspect(file, Buffer.from(text));

test('blocks private files even when their content is binary', () => {
  for (const file of ['.env', 'nested/.env.production', 'keys/release.jks', 'app/signing.properties', 'build.local.json']) {
    assert.equal(inspect(file, Buffer.from([0, 1, 2]))[0].reason, 'private configuration or key file');
  }
});

test('detects direct and fallback signing passwords', () => {
  const property = 'store' + 'Password';
  for (const value of ['"synthetic-password"', 'providers.gradleProperty("signing").orNull ?: "synthetic-password"']) {
    assert.equal(scan('app/build.gradle.kts', `${property} = ${value}`)[0].reason, 'hardcoded signing password');
  }
  assert.deepEqual(scan('app/build.gradle.kts', `${property} = signingProperties.getProperty("${property}")`), []);
});

test('does not exempt credential URLs in application source', () => {
  const url = 'https://' + 'user:pass@api.github.com/file';
  assert.equal(scan('src/app.ts', url)[0].reason, 'credential in URL');
  assert.deepEqual(scan('src/app.test.ts', url), []);
});

test('blocks app and script environment reads', () => {
  for (const [file, text] of [
    ['scripts/build.mjs', 'process' + '.env.TOKEN'],
    ['src/app.ts', 'import.meta' + '.env.VITE_TOKEN'],
    ['src/native.rs', 'std::env' + '::var("TOKEN")'],
    ['app/Build.kt', 'System' + '.getenv("TOKEN")'],
    ['build.ps1', '$' + 'env:TOKEN'],
  ]) assert.equal(scan(file, text)[0].reason, 'project environment-variable access');
  assert.deepEqual(scan('src/native.rs', 'std::env::temp_dir()'), []);
});

test('credential reports contain paths and reasons, never matched values', () => {
  const fake = 'ghp_' + 'a'.repeat(40);
  const result = scan('src/app.ts', fake);
  assert.equal(result[0].reason, 'GitHub credential');
  assert.ok(!JSON.stringify(result).includes(fake));
});
