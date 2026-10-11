import type { IncomingMessage } from 'node:http';
import path from 'node:path';
import type { DownloadRequest } from '../src/types';

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]']);
const LOOPBACK_ADDRESSES = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

// Protect local file/process operations from LAN clients, DNS rebinding and CSRF.
export function isTrustedDevRequest(req: Pick<IncomingMessage, 'headers' | 'socket' | 'method'>): boolean {
  if (!LOOPBACK_ADDRESSES.has(req.socket.remoteAddress || '')) return false;
  let host: URL;
  try {
    host = new URL(`http://${req.headers.host}`);
    if (!LOOPBACK_HOSTS.has(host.hostname) || host.username || host.password) return false;
    if (req.headers.origin && new URL(req.headers.origin).origin !== host.origin) return false;
  } catch { return false; }
  const fetchSite = req.headers['sec-fetch-site'];
  if (fetchSite && fetchSite !== 'same-origin') return false;
  if (req.method === 'POST') {
    if (req.headers.origin !== host.origin) return false;
    if (req.headers['content-type']?.split(';')[0].trim() !== 'application/json') return false;
  }
  return true;
}

export function validateDevMediaUrl(value: unknown): string {
  if (typeof value !== 'string' || value.length > 8192 || /[\u0000-\u001f\u007f]/.test(value)) {
    throw new Error('A valid HTTP(S) media URL is required');
  }
  let url: URL;
  try { url = new URL(value.trim()); } catch { throw new Error('A valid HTTP(S) media URL is required'); }
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) {
    throw new Error('Media URLs must use HTTP(S) without embedded credentials');
  }
  return url.href;
}

export function validateDevDownloadRequest(value: unknown): DownloadRequest {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('A download request is required');
  const request = value as DownloadRequest;
  validateDevMediaUrl(request.url);
  if (!['mp3', 'mp4'].includes(request.format)) throw new Error('Unsupported download format');
  if (!['youtube', 'spotify', 'twitter_x', 'tiktok', 'twitch', 'direct'].includes(request.provider)) {
    throw new Error('Unsupported media provider');
  }
  const normalized = { ...request, url: validateDevMediaUrl(request.url) };
  for (const key of ['title', 'author', 'album', 'quality', 'thumbnail'] as const) {
    const field = request[key];
    if (field === undefined) continue;
    if (typeof field !== 'string' || field.length > 4096) throw new Error(`Invalid ${key}`);
    // Captions and other public metadata commonly contain newlines or tabs.
    // Preserve their text while keeping control characters out of process args.
    const safeField = ['title', 'author', 'album'].includes(key) ? field.replace(/[\r\n\t]+/g, ' ') : field;
    if (/[\u0000-\u001f\u007f]/.test(safeField)) {
      throw new Error(`Invalid ${key}`);
    }
    if (key !== 'quality') normalized[key] = safeField;
  }
  if (request.output_dir !== undefined && (typeof request.output_dir !== 'string' ||
      /[\u0000-\u001f\u007f]/.test(request.output_dir) || (request.output_dir !== '' && !path.isAbsolute(request.output_dir)))) {
    throw new Error('The output directory must be an absolute local path');
  }
  return normalized;
}

// yt-dlp parses this string into ffmpeg argv. Quote backslashes before quotes
// so remote metadata cannot terminate its value and introduce extra switches.
export function quotePostprocessorValue(value: string): string {
  return `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}
