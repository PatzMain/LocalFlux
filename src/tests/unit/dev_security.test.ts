import { describe, expect, it } from 'vitest';
import type { IncomingMessage } from 'node:http';
import { isTrustedDevRequest, validateDevMediaUrl, validateDevDownloadRequest, quotePostprocessorValue } from '../../../scripts/dev-security';

function request(overrides: Record<string, unknown> = {}) {
  return {
    method: 'POST', socket: { remoteAddress: '127.0.0.1' },
    headers: { host: '127.0.0.1:1420', origin: 'http://127.0.0.1:1420', 'content-type': 'application/json', 'sec-fetch-site': 'same-origin' },
    ...overrides,
  } as IncomingMessage;
}
describe('Local dev API security', () => {
  it('accepts same-origin loopback JSON requests', () => expect(isTrustedDevRequest(request())).toBe(true));
  it('rejects LAN clients', () => expect(isTrustedDevRequest(request({ socket: { remoteAddress: '192.168.1.2' } }))).toBe(false));
  it('rejects DNS rebinding', () => expect(isTrustedDevRequest(request({ headers: { host: 'evil.example:1420' } }))).toBe(false));
  it('rejects cross-origin JSON and simple form requests', () => {
    expect(isTrustedDevRequest(request({ headers: { host: '127.0.0.1:1420', origin: 'https://evil.example', 'content-type': 'application/json' } }))).toBe(false);
    expect(isTrustedDevRequest(request({ headers: { host: '127.0.0.1:1420', 'content-type': 'text/plain' } }))).toBe(false);
  });
  it('rejects file URLs, credential URLs, CLI switches and control characters', () => {
    for (const value of ['file:///secret', 'https://user:password@example.com/media', '--exec=malicious', 'https://example.com/media\n--exec=malicious']) {
      expect(() => validateDevMediaUrl(value)).toThrow();
    }
    expect(validateDevMediaUrl('https://example.com/media.mp4')).toBe('https://example.com/media.mp4');
  });
  it('rejects format path traversal and relative output directories before file creation', () => {
    const valid = { url: 'https://example.com/media.mp4', provider: 'direct', format: 'mp4', quality: 'best' };
    expect(validateDevDownloadRequest(valid).format).toBe('mp4');
    expect(() => validateDevDownloadRequest({ ...valid, format: '/../../secret' })).toThrow(/format/);
    expect(() => validateDevDownloadRequest({ ...valid, output_dir: '../outside' })).toThrow(/absolute/);
    expect(() => validateDevDownloadRequest({ ...valid, title: 'title\u0000' })).toThrow(/title/);
  });
  it('keeps quotes and trailing backslashes inside a postprocessor metadata value', () => {
    expect(quotePostprocessorValue('quote" -y \\')).toBe('"quote\\" -y \\\\"');
  });
  it('normalizes multiline captions and metadata without rejecting regular downloads', () => {
    const valid = { url: 'https://example.com/media.mp4', provider: 'direct', format: 'mp4', quality: 'best',
      title: 'First line\r\nSecond line\tcaption', author: 'Artist\nName', album: 'Album\tTitle' };
    const normalized = validateDevDownloadRequest(valid);
    expect(normalized.title).toBe('First line Second line caption');
    expect(normalized.author).toBe('Artist Name');
    expect(normalized.album).toBe('Album Title');
    expect(valid.title).toBe('First line\r\nSecond line\tcaption');
    expect(() => validateDevDownloadRequest({ ...valid, title: 'caption\u001b' })).toThrow(/title/);
  });
});
