import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import http from 'node:http';
import { spawn } from 'node:child_process';
import type { Plugin, ViteDevServer } from 'vite';
import type { AppSettings, DirectoryPreset, DownloadJob, DownloadRequest, MediaInfo, SystemInfo } from '../src/types';
import { parseSpotifyUrl, parseSpotifyEmbedHtml, entityToMediaInfo } from '../src/providers/spotify/parser';

interface SseClient {
  id: number;
  res: http.ServerResponse;
}

const CACHE_DIR = path.resolve(process.cwd(), '.cache');
const JOBS_FILE = path.join(CACHE_DIR, 'dev-jobs.json');

function ensureCacheDir() {
  if (!fs.existsSync(CACHE_DIR)) {
    fs.mkdirSync(CACHE_DIR, { recursive: true });
  }
}

function loadSavedJobs(): DownloadJob[] {
  try {
    ensureCacheDir();
    if (fs.existsSync(JOBS_FILE)) {
      return JSON.parse(fs.readFileSync(JOBS_FILE, 'utf8'));
    }
  } catch {}
  return [];
}

function persistJobs(jobs: DownloadJob[]) {
  try {
    ensureCacheDir();
    fs.writeFileSync(JOBS_FILE, JSON.stringify(jobs, null, 2), 'utf8');
  } catch (e) {
    console.warn('[Dev Backend] Failed to persist jobs:', e);
  }
}

class DevBackendService {
  private jobs: DownloadJob[] = loadSavedJobs();
  private settings: AppSettings = {
    download_directory: this.getDefaultDownloadDir(),
    max_concurrent_downloads: 1,
    auto_cleanup_temp: true,
    keep_partial_on_cancel: true,
  };
  private abortControllers: Map<string, AbortController> = new Map();
  private activeProcesses: Map<string, any> = new Map();
  private sseClients: SseClient[] = [];
  private clientIdCounter = 0;

  addClient(res: http.ServerResponse): number {
    const id = ++this.clientIdCounter;
    this.sseClients.push({ id, res });
    return id;
  }

  removeClient(id: number) {
    this.sseClients = this.sseClients.filter(c => c.id !== id);
  }

  emit(event: string, payload: any) {
    const data = JSON.stringify({ event, payload });
    for (const client of this.sseClients) {
      try {
        client.res.write(`event: ${event}\ndata: ${data}\n\n`);
      } catch {
        // Client might have closed
      }
    }
  }

  emitJobUpdate(job: DownloadJob) {
    const idx = this.jobs.findIndex(j => j.id === job.id);
    if (idx >= 0) {
      this.jobs[idx] = { ...job };
    } else {
      this.jobs.unshift({ ...job });
    }
    persistJobs(this.jobs);
    this.emit('download-update', job);
  }

  getDefaultDownloadDir(): string {
    const home = os.homedir();
    const candidate = path.join(home, 'Downloads');
    if (fs.existsSync(candidate)) return candidate;
    return home;
  }

  getPresets(): DirectoryPreset[] {
    const home = os.homedir();
    return [
      {
        id: 'downloads',
        label: 'Downloads',
        path: path.join(home, 'Downloads'),
        sublabel: 'User Downloads',
      },
      {
        id: 'music',
        label: 'Music',
        path: path.join(home, 'Music'),
        sublabel: 'User Music Library',
      },
      {
        id: 'videos',
        label: 'Videos',
        path: path.join(home, 'Videos'),
        sublabel: 'User Video Library',
      },
    ];
  }

  getBinaryPath(name: string): string | null {
    const isWin = process.platform === 'win32';
    const ext = isWin ? '.exe' : '';
    const candidates = [
      process.env.LOCALFLUX_BIN_DIR ? path.join(process.env.LOCALFLUX_BIN_DIR, `${name}${ext}`) : null,
      path.resolve(process.cwd(), 'src-tauri', 'binaries', `${name}${ext}`),
      path.resolve(process.cwd(), 'binaries', `${name}${ext}`),
    ].filter(Boolean) as string[];

    for (const candidate of candidates) {
      if (fs.existsSync(candidate)) return candidate;
    }
    return null;
  }

  async checkBinaryAvailable(name: string): Promise<boolean> {
    if (this.getBinaryPath(name)) return true;
    return new Promise((resolve) => {
      const cmd = process.platform === 'win32' ? 'where.exe' : 'which';
      const child = spawn(cmd, [name], { stdio: 'ignore' });
      child.on('close', (code) => resolve(code === 0));
      child.on('error', () => resolve(false));
    });
  }

  async resolveBinaryExecutable(name: string): Promise<string | null> {
    const local = this.getBinaryPath(name);
    if (local) return local;

    return new Promise((resolve) => {
      const isWin = process.platform === 'win32';
      const cmd = isWin ? 'where.exe' : 'which';
      const child = spawn(cmd, [name]);
      let out = '';
      child.stdout?.on('data', (d) => { out += d.toString(); });
      child.on('close', (code) => {
        if (code === 0) {
          const first = out.trim().split(/\r?\n/)[0]?.trim();
          resolve(first && fs.existsSync(first) ? first : name);
        } else {
          resolve(null);
        }
      });
      child.on('error', () => resolve(null));
    });
  }

  async getSystemInfo(): Promise<SystemInfo> {
    const ytdlp = await this.checkBinaryAvailable('yt-dlp');
    const ffmpeg = await this.checkBinaryAvailable('ffmpeg');
    return {
      platform: `${process.platform} (Node.js Dev Server)`,
      ytdlp_available: ytdlp,
      ffmpeg_available: ffmpeg,
    };
  }

  async resolveMedia(url: string): Promise<MediaInfo> {
    const trimmed = url.trim();

    // Spotify resolution
    if (trimmed.includes('spotify.com')) {
      const parsed = parseSpotifyUrl(trimmed);
      if (parsed) {
        const canonicalUrl = `https://open.spotify.com/${parsed.type}/${parsed.id}`;
        try {
          const embedUrl = `https://open.spotify.com/embed/${parsed.type}/${parsed.id}`;
          const res = await fetch(embedUrl, {
            headers: {
              'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
            },
          });
          if (res.ok) {
            const html = await res.text();
            const entity = parseSpotifyEmbedHtml(html);
            if (entity) {
              return entityToMediaInfo(entity, canonicalUrl, parsed);
            }
          }
        } catch (err) {
          console.warn('[Dev Backend] Spotify embed scraping failed:', err);
        }

        try {
          const oembedRes = await fetch(
            `https://open.spotify.com/oembed?url=${encodeURIComponent(canonicalUrl)}`
          );
          if (oembedRes.ok) {
            const data: any = await oembedRes.json();
            if (data?.title) {
              return {
                url: canonicalUrl,
                title: data.title,
                thumbnail: data.thumbnail_url || undefined,
                provider: 'spotify',
                formats: [{ format_id: 'best-mp3', ext: 'mp3' }],
                description: `Track • ${data.title}`,
                is_collection: false,
              };
            }
          }
        } catch (err) {
          console.warn('[Dev Backend] Spotify oEmbed fallback failed:', err);
        }
      }

      // Fallback if scraping fails
      return {
        url: trimmed,
        title: 'Spotify Media',
        thumbnail: 'https://images.unsplash.com/photo-1614680376593-902f749f7ffc?w=480&q=80',
        duration: 180,
        provider: 'spotify',
        formats: [{ format_id: 'best-mp3', ext: 'mp3' }],
        description: 'Spotify Audio (Dev Resolution)',
      };
    }

    // YouTube detection
    if (trimmed.includes('youtube.com') || trimmed.includes('youtu.be')) {
      try {
        const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(trimmed)}&format=json`;
        const res = await fetch(oembedUrl);
        if (res.ok) {
          const data: any = await res.json();
          return {
            url: trimmed,
            title: data.title || 'YouTube Video',
            thumbnail: data.thumbnail_url || 'https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?w=480&q=80',
            duration: 240,
            provider: 'youtube',
            formats: [
              { format_id: 'best-mp4', ext: 'mp4', resolution: '1080p', filesize: 48000000 },
              { format_id: '720-mp4', ext: 'mp4', resolution: '720p', filesize: 25000000 },
              { format_id: 'best-mp3', ext: 'mp3', filesize: 7500000 },
            ],
            description: `Channel: ${data.author_name || 'YouTube Creator'}`,
          };
        }
      } catch (err) {
        console.warn('[Dev Backend] Failed to fetch YouTube oEmbed:', err);
      }

      // Fallback YouTube metadata
      return {
        url: trimmed,
        title: 'YouTube Video (Dev Resolution)',
        thumbnail: 'https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?w=480&q=80',
        duration: 195,
        provider: 'youtube',
        formats: [
          { format_id: 'best-mp4', ext: 'mp4', resolution: '1080p', filesize: 35000000 },
          { format_id: 'best-mp3', ext: 'mp3', filesize: 5500000 },
        ],
      };
    }

    // Twitter / X detection
    if (trimmed.includes('twitter.com') || trimmed.includes('x.com') || trimmed.includes('t.co')) {
      const match = trimmed.match(/\/status(?:es)?\/(\d{5,25})/i);
      const statusId = match ? match[1] : null;

      if (statusId) {
        try {
          const token = ((Number(statusId) / 1e15) * Math.PI).toString(36).replace(/(0+|\.)/g, '');
          const syndicationUrl = `https://cdn.syndication.twimg.com/tweet-result?id=${statusId}&token=${token}`;
          const res = await fetch(syndicationUrl);
          if (res.ok) {
            const data: any = await res.json();
            const mediaList = data.mediaDetails || (data.video ? [data.video] : []);
            const videoMedia = mediaList.find((m: any) => m.type === 'video' || m.video_info);
            let resolution = 'Original / Native';
            let duration = 45;

            if (videoMedia) {
              if (videoMedia.original_info?.width && videoMedia.original_info?.height) {
                resolution = `${videoMedia.original_info.width}x${videoMedia.original_info.height}`;
              }
              if (videoMedia.video_info?.duration_millis) {
                duration = Math.round(videoMedia.video_info.duration_millis / 1000);
              }
            }

            return {
              url: trimmed,
              title: data.text ? data.text.slice(0, 100) : `Twitter/X Post (${statusId})`,
              thumbnail: videoMedia?.media_url_https || videoMedia?.poster || 'https://images.unsplash.com/photo-1611605698335-8b1569810432?w=480&q=80',
              duration,
              provider: 'twitter_x',
              formats: [
                { format_id: 'best-mp4', ext: 'mp4', resolution },
                { format_id: 'best-mp3', ext: 'mp3' },
              ],
              description: data.user?.name ? `Post by ${data.user.name}` : 'Twitter/X Media (Direct Resolution)',
            };
          }
        } catch (err) {
          console.warn('[Dev Backend] Twitter syndication fetch failed, falling back:', err);
        }
      }

      return {
        url: trimmed,
        title: `Twitter/X Post (${statusId || 'media'})`,
        thumbnail: 'https://images.unsplash.com/photo-1611605698335-8b1569810432?w=480&q=80',
        duration: 45,
        provider: 'twitter_x',
        formats: [
          { format_id: 'best-mp4', ext: 'mp4', resolution: 'Original / Native' },
          { format_id: 'best-mp3', ext: 'mp3' },
        ],
        description: 'Twitter/X Media (Dev Resolution)',
      };
    }

    // TikTok detection
    if (trimmed.includes('tiktok.com')) {
      const match = trimmed.match(/\/(?:video|t|v)\/(\d{5,25})/i);
      const videoId = match ? match[1] : null;

      try {
        const res = await fetch('https://www.tikwm.com/api/', {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: `url=${encodeURIComponent(trimmed)}&hd=1`,
        });
        if (res.ok) {
          const json: any = await res.json();
          if (json && json.code === 0 && json.data) {
            const data = json.data;
            return {
              url: trimmed,
              title: data.title || (videoId ? `TikTok Video (${videoId})` : 'TikTok Video'),
              thumbnail: data.origin_cover || data.cover || 'https://images.unsplash.com/photo-1611162617474-5b21e879e113?w=480&q=80',
              duration: data.duration || 30,
              provider: 'tiktok',
              formats: [
                { format_id: 'best-mp4', ext: 'mp4', resolution: 'Original / Native', filesize: data.hd_size || data.size },
                { format_id: 'best-mp3', ext: 'mp3' },
              ],
              description: data.author?.nickname ? `Video by ${data.author.nickname}` : 'TikTok Video (TikWM Resolution)',
            };
          }
        }
      } catch (err) {
        console.warn('[Dev Backend] TikWM fetch failed, falling back:', err);
      }

      return {
        url: trimmed,
        title: `TikTok Video (${videoId || 'video'})`,
        thumbnail: 'https://images.unsplash.com/photo-1611162617474-5b21e879e113?w=480&q=80',
        duration: 30,
        provider: 'tiktok',
        formats: [
          { format_id: 'best-mp4', ext: 'mp4', resolution: 'Original / Native' },
          { format_id: 'best-mp3', ext: 'mp3' },
        ],
        description: 'TikTok Video (Dev Resolution)',
      };
    }

    // Twitch detection
    if (trimmed.includes('twitch.tv')) {
      const vodMatch = trimmed.match(
        /(?:(?:www\.|m\.|go\.)?twitch\.tv\/(?:(?:[^/?#]+)\/v(?:ideo)?|videos)\/|player\.twitch\.tv\/\?.*?\bvideo=v?|(?:(?:www\.|m\.)?twitch\.tv\/)[^/?#]+\/schedule\?.*?\bvodID=)(\d+)/i
      );
      const clipMatch = trimmed.match(
        /(?:clips\.twitch\.tv\/|(?:(?:www\.|m\.|go\.)?twitch\.tv\/(?:[^/?#]+\/)?clip\/))([a-zA-Z0-9_-]+)/i
      );

      if (vodMatch) {
        const vodId = vodMatch[1];
        try {
          const res = await fetch('https://gql.twitch.tv/gql', {
            method: 'POST',
            headers: {
              'Client-ID': 'kimne78kx3ncx6brgo4mv6wki5h1ko',
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              query: `query { video(id: "${vodId}") { title thumbnailURLs(height: 360, width: 640) lengthSeconds owner { displayName } description } }`,
            }),
          });
          if (res.ok) {
            const data: any = await res.json();
            const v = data?.data?.video;
            if (v) {
              return {
                url: `https://www.twitch.tv/videos/${vodId}`,
                title: v.title || `Twitch VOD (${vodId})`,
                author: v.owner?.displayName || 'Twitch Streamer',
                thumbnail: v.thumbnailURLs?.[0] || 'https://images.unsplash.com/photo-1542751371-adc38448a05e?w=480&q=80',
                duration: v.lengthSeconds || 3600,
                provider: 'twitch',
                formats: [
                  { format_id: '1080p60', ext: 'mp4', resolution: '1080p60 Source' },
                  { format_id: '720p60', ext: 'mp4', resolution: '720p60' },
                  { format_id: 'audio_only', ext: 'mp3', resolution: 'Audio Only' },
                ],
                description: v.description || 'Twitch VOD Broadcast',
              };
            }
          }
        } catch (err) {
          console.warn('[Dev Backend] Twitch GQL fetch failed:', err);
        }
      }

      return {
        url: trimmed,
        title: 'Twitch Media (Dev Resolution)',
        author: 'Twitch Streamer',
        thumbnail: 'https://images.unsplash.com/photo-1542751371-adc38448a05e?w=480&q=80',
        duration: 3600,
        provider: 'twitch',
        formats: [
          { format_id: 'best-mp4', ext: 'mp4', resolution: 'Source MP4' },
          { format_id: 'best-mp3', ext: 'mp3', resolution: 'Audio Only' },
        ],
        description: 'Twitch media stream',
      };
    }

    // Direct Media
    try {
      const headRes = await fetch(trimmed, { method: 'HEAD' });
      const contentLength = headRes.headers.get('content-length');
      const contentType = headRes.headers.get('content-type') || '';
      const sizeBytes = contentLength ? parseInt(contentLength, 10) : 15000000;
      const fileName = path.basename(new URL(trimmed).pathname) || 'media';
      const isVideo = contentType.includes('video') || fileName.endsWith('.mp4') || fileName.endsWith('.webm');

      return {
        url: trimmed,
        title: fileName,
        duration: 120,
        provider: 'direct',
        formats: [
          {
            format_id: isVideo ? 'direct-mp4' : 'direct-mp3',
            ext: isVideo ? 'mp4' : 'mp3',
            resolution: isVideo ? '1080p' : undefined,
            filesize: sizeBytes,
          },
        ],
      };
    } catch {
      const fileName = path.basename(trimmed) || 'direct-media';
      return {
        url: trimmed,
        title: fileName,
        provider: 'direct',
        formats: [
          { format_id: 'direct-mp4', ext: 'mp4', filesize: 10000000 },
          { format_id: 'direct-mp3', ext: 'mp3', filesize: 5000000 },
        ],
      };
    }
  }

  async startDownload(request: DownloadRequest): Promise<DownloadJob> {
    const jobId = 'job-' + Math.random().toString(36).substring(2, 9);
    const targetDir = request.output_dir || this.getDefaultDownloadDir();
    if (!fs.existsSync(targetDir)) {
      fs.mkdirSync(targetDir, { recursive: true });
    }

    const isSpotify = request.provider === 'spotify' || request.url.includes('spotify.com');
    const author = (request.author && request.author.toLowerCase() !== 'spotify') ? request.author : undefined;
    const displayTitle = (author && request.title)
      ? `${author} - ${request.title}`
      : (request.title || 'LocalFlux Media');
    const cleanTitle = displayTitle.replace(/[\\/:*?"<>|\0]/g, '_').trim().replace(/^\.+/, '') || 'media';
    const finalFileName = `${cleanTitle}-${jobId.substring(4)}.${request.format}`;
    const outputPath = path.join(targetDir, finalFileName);

    const job: DownloadJob = {
      id: jobId,
      source_url: request.url,
      provider: request.provider,
      title: displayTitle,
      author: request.author,
      thumbnail: request.thumbnail,
      requested_format: request.format,
      quality: request.quality,
      status: 'queued',
      progress: 0,
      downloaded_bytes: 0,
      total_bytes: 0,
      speed: '0 MB/s',
      eta: 'Calculating...',
      output_path: outputPath,
      created_at: new Date().toISOString(),
    };

    this.emitJobUpdate(job);

    // Asynchronously handle download
    this.executeDownload(job, request, outputPath).catch((err) => {
      console.error('[Dev Backend] Download execution error:', err);
      job.status = 'failed';
      job.error = err.message || 'Download failed';
      this.emitJobUpdate(job);
    });

    return job;
  }

  private async executeDownload(job: DownloadJob, request: DownloadRequest, outputPath: string) {
    const controller = new AbortController();
    this.abortControllers.set(job.id, controller);

    try {
      job.status = 'resolving';
      job.progress = 5;
      this.emitJobUpdate(job);

      // Check if direct URL can be streamed
      const isDirect = request.provider === 'direct' || request.url.match(/\.(mp4|mp3|m4a|webm|wav|ogg)(\?|$)/i);

      if (isDirect) {
        await this.streamDirectDownload(job, request.url, outputPath, controller.signal);
      } else {
        const isSpotify = request.provider === 'spotify' || request.url.includes('spotify.com');
        const targetQuery = isSpotify
          ? (request.author && request.title
              ? `ytsearch1:${request.author} - ${request.title} Official Audio`
              : (request.title ? `ytsearch1:${request.title} Official Audio` : `ytsearch1:${request.url}`))
          : request.url;

        // Try yt-dlp if installed on host, otherwise attempt direct stream fallback before simulation
        const hasYtdlp = await this.checkBinaryAvailable('yt-dlp');
        let downloadSucceeded = false;
        if (hasYtdlp) {
          try {
            await this.executeYtdlpDownload(job, targetQuery, outputPath, request);
            downloadSucceeded = true;
          } catch (dlErr: any) {
            console.warn('[Dev Backend] yt-dlp download failed, attempting direct stream fallback:', dlErr?.message || dlErr);
            const fallbackOk = await this.tryDirectFallback(job, request, outputPath, controller.signal);
            if (fallbackOk) {
              downloadSucceeded = true;
            }
          }
        }

        if (!downloadSucceeded) {
          const fallbackOk = await this.tryDirectFallback(job, request, outputPath, controller.signal);
          if (!fallbackOk) {
            await this.simulateDownloadFile(job, outputPath, controller.signal);
          }
        }
      }

      job.status = 'completed';
      job.progress = 100;
      job.speed = 'Done';
      job.eta = '0s';
      job.completed_at = new Date().toISOString();
      this.emitJobUpdate(job);
    } catch (err: any) {
      if (controller.signal.aborted) {
        job.status = 'cancelled';
        if (outputPath && fs.existsSync(outputPath)) {
          try {
            const stats = fs.statSync(outputPath);
            if (stats.size >= 1_000_000) {
              const dir = path.dirname(outputPath);
              const base = path.basename(outputPath);
              const partialName = base.startsWith('[Partial] ') ? base : `[Partial] ${base}`;
              const partialPath = path.join(dir, partialName);
              if (outputPath !== partialPath) {
                fs.renameSync(outputPath, partialPath);
                job.output_path = partialPath;
              }
              job.error = 'Cancelled by user (Partial saved)';
            } else {
              try { fs.unlinkSync(outputPath); } catch {}
              job.output_path = undefined;
              job.error = 'Cancelled by user';
            }
          } catch {
            job.error = 'Cancelled by user';
          }
        } else {
          job.error = 'Cancelled by user';
        }
      } else {
        job.status = 'failed';
        job.error = err.message || 'Download failed';
      }
      this.emitJobUpdate(job);
    } finally {
      this.abortControllers.delete(job.id);
      this.activeProcesses.delete(job.id);
    }
  }

  private async streamDirectDownload(job: DownloadJob, url: string, outputPath: string, signal: AbortSignal) {
    const res = await fetch(url, { signal });
    if (!res.ok || !res.body) {
      throw new Error(`Failed to fetch media stream (HTTP ${res.status})`);
    }

    const contentLength = res.headers.get('content-length');
    const totalBytes = contentLength ? parseInt(contentLength, 10) : 25000000;
    job.total_bytes = totalBytes;
    job.status = 'downloading';

    const fileStream = fs.createWriteStream(outputPath);
    const reader = res.body.getReader();
    let downloaded = 0;
    const startTime = Date.now();
    let lastReport = 0;

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          fileStream.write(Buffer.from(value));
          downloaded += value.length;
          job.downloaded_bytes = downloaded;

          const now = Date.now();
          if (now - lastReport > 250 || downloaded === totalBytes) {
            lastReport = now;
            const elapsed = Math.max(0.001, (now - startTime) / 1000);
            const speed = (downloaded / (1024 * 1024)) / elapsed;
            job.speed = `${speed.toFixed(2)} MB/s`;
            const remainingBytes = Math.max(0, totalBytes - downloaded);
            const etaSec = speed > 0 ? Math.round((remainingBytes / (1024 * 1024)) / speed) : 0;
            job.eta = `${etaSec}s`;
            job.progress = Math.min(99, Math.round((downloaded / totalBytes) * 100));
            this.emitJobUpdate(job);
          }
        }
      }
    } finally {
      fileStream.end();
    }
  }

  private async tryDirectFallback(job: DownloadJob, request: DownloadRequest, outputPath: string, signal: AbortSignal): Promise<boolean> {
    try {
      if (request.provider === 'tiktok' || request.url.includes('tiktok.com')) {
        const res = await fetch('https://www.tikwm.com/api/', {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: `url=${encodeURIComponent(request.url)}&hd=1`,
          signal,
        });
        if (res.ok) {
          const json: any = await res.json();
          if (json && json.code === 0 && json.data) {
            const data = json.data;
            const streamUrl = (request.format === 'mp3' && data.music) ? data.music : (data.hdplay || data.play);
            if (streamUrl) {
              await this.streamDirectDownload(job, streamUrl, outputPath, signal);
              return true;
            }
          }
        }
      }

      if (request.provider === 'twitter_x' || request.url.includes('twitter.com') || request.url.includes('x.com')) {
        const match = request.url.match(/\/status(?:es)?\/(\d{5,25})/i);
        const statusId = match ? match[1] : null;
        if (statusId) {
          const token = ((Number(statusId) / 1e15) * Math.PI).toString(36).replace(/(0+|\.)/g, '');
          const syndicationUrl = `https://cdn.syndication.twimg.com/tweet-result?id=${statusId}&token=${token}`;
          const res = await fetch(syndicationUrl, { signal });
          if (res.ok) {
            const data: any = await res.json();
            const mediaList = data.mediaDetails || (data.video ? [data.video] : []);
            const videoMedia = mediaList.find((m: any) => m.type === 'video' || m.video_info);
            if (videoMedia && Array.isArray(videoMedia.video_info?.variants)) {
              const mp4s = videoMedia.video_info.variants.filter((v: any) => v.content_type === 'video/mp4');
              mp4s.sort((a: any, b: any) => (b.bitrate || 0) - (a.bitrate || 0));
              if (mp4s.length > 0 && mp4s[0].url) {
                await this.streamDirectDownload(job, mp4s[0].url, outputPath, signal);
                return true;
              }
            }
          }
        }
      }
    } catch (e) {
      console.warn('[Dev Backend] Direct stream fallback error:', e);
    }
    return false;
  }

  private async executeYtdlpDownload(job: DownloadJob, url: string, outputPath: string, request?: DownloadRequest): Promise<void> {
    const ytdlpBin = (await this.resolveBinaryExecutable('yt-dlp')) || 'yt-dlp';
    const ffmpegBin = await this.resolveBinaryExecutable('ffmpeg');

    return new Promise((resolve, reject) => {
      job.status = 'downloading';
      this.emitJobUpdate(job);

      const args = ['--no-playlist', '--no-warnings', '--newline', '-o', outputPath];
      if (ffmpegBin) {
        args.push('--ffmpeg-location', ffmpegBin);
      }

      if (job.requested_format === 'mp3') {
        args.push('-x', '--audio-format', 'mp3', '--add-metadata', '--embed-thumbnail');
        if (request?.title) {
          args.push('--postprocessor-args', `ffmpeg:-metadata title="${request.title.replace(/"/g, '\\"')}"`);
        }
        if (request?.author) {
          args.push('--postprocessor-args', `ffmpeg:-metadata artist="${request.author.replace(/"/g, '\\"')}"`);
        }
        if (request?.album) {
          args.push('--postprocessor-args', `ffmpeg:-metadata album="${request.album.replace(/"/g, '\\"')}"`);
        }
      } else {
        if (ffmpegBin) {
          args.push('--merge-output-format', 'mp4');
          args.push('-f', 'bestvideo[ext=mp4]+bestaudio[ext=m4a]/best[ext=mp4]/best');
        } else {
          args.push('-f', 'best[ext=mp4]/bestvideo[ext=mp4]+bestaudio[ext=m4a]/best');
        }
      }

      args.push(url);

      const proc = spawn(ytdlpBin, args);
      this.activeProcesses.set(job.id, proc);

      proc.stdout?.on('data', (data) => {
        const line = data.toString();
        const percentMatch = line.match(/(\d+\.\d+)%/);
        if (percentMatch) {
          job.progress = Math.min(98, parseFloat(percentMatch[1]));
          const speedMatch = line.match(/at\s+([^\s]+)/);
          if (speedMatch) job.speed = speedMatch[1];
          const etaMatch = line.match(/ETA\s+([^\s]+)/);
          if (etaMatch) job.eta = etaMatch[1];
          this.emitJobUpdate(job);
        }
      });

      let stderr = '';
      proc.stderr?.on('data', (data) => {
        stderr += data.toString();
      });

      proc.on('close', (code) => {
        if (code === 0) resolve();
        else reject(new Error(`yt-dlp exited with code ${code}: ${stderr.slice(-300)}`));
      });

      proc.on('error', reject);
    });
  }

  private async getPlayableFixture(format: 'mp3' | 'mp4'): Promise<Buffer> {
    const fixtureDir = path.join(CACHE_DIR, 'fixtures');
    if (!fs.existsSync(fixtureDir)) {
      fs.mkdirSync(fixtureDir, { recursive: true });
    }
    const fixturePath = path.join(fixtureDir, `sample.${format}`);
    if (fs.existsSync(fixturePath) && fs.statSync(fixturePath).size > 1024) {
      return fs.readFileSync(fixturePath);
    }

    const sampleUrls: Record<'mp3' | 'mp4', string[]> = {
      mp3: [
        'https://raw.githubusercontent.com/rafaelreis-hotmart/Audio-Sample-files/master/sample.mp3',
      ],
      mp4: [
        'https://raw.githubusercontent.com/rafaelreis-hotmart/Audio-Sample-files/master/sample.mp4',
      ],
    };

    for (const url of sampleUrls[format]) {
      try {
        const res = await fetch(url);
        if (res.ok) {
          const arr = await res.arrayBuffer();
          const buf = Buffer.from(arr);
          if (buf.length > 2048) {
            fs.writeFileSync(fixturePath, buf);
            return buf;
          }
        }
      } catch {}
    }

    return format === 'mp3' ? this.createMinimalPlayableMp3() : this.createMinimalPlayableMp4();
  }

  private createMinimalPlayableMp3(): Buffer {
    const frameHeader = Buffer.from([0xFF, 0xFB, 0x90, 0x64]);
    const frameData = Buffer.alloc(414, 0);
    const singleFrame = Buffer.concat([frameHeader, frameData]);
    const frames: Buffer[] = [];
    for (let i = 0; i < 60; i++) {
      frames.push(singleFrame);
    }
    return Buffer.concat(frames);
  }

  private createMinimalPlayableMp4(): Buffer {
    const ftyp = Buffer.from([
      0x00, 0x00, 0x00, 0x20,
      0x66, 0x74, 0x79, 0x70,
      0x69, 0x73, 0x6F, 0x6D,
      0x00, 0x00, 0x02, 0x00,
      0x69, 0x73, 0x6F, 0x6D,
      0x69, 0x73, 0x6F, 0x32,
      0x61, 0x76, 0x63, 0x31,
      0x6D, 0x70, 0x34, 0x31,
    ]);
    const free = Buffer.from([
      0x00, 0x00, 0x00, 0x08,
      0x66, 0x72, 0x65, 0x65,
    ]);
    const mdat = Buffer.from([
      0x00, 0x00, 0x00, 0x08,
      0x6D, 0x64, 0x61, 0x74,
    ]);
    return Buffer.concat([ftyp, free, mdat]);
  }

  private async simulateDownloadFile(job: DownloadJob, outputPath: string, signal: AbortSignal): Promise<void> {
    job.status = 'downloading';
    const fixture = await this.getPlayableFixture(job.requested_format === 'mp3' ? 'mp3' : 'mp4');
    const totalBytes = fixture.length;
    job.total_bytes = totalBytes;

    const fileStream = fs.createWriteStream(outputPath);
    const chunkSize = 64 * 1024;
    let written = 0;
    const startTime = Date.now();

    try {
      while (written < totalBytes) {
        if (signal.aborted) throw new Error('Cancelled');
        const end = Math.min(written + chunkSize, totalBytes);
        const chunk = fixture.subarray(written, end);
        fileStream.write(chunk);
        written += chunk.length;
        job.downloaded_bytes = written;
        job.progress = Math.min(95, Math.round((written / totalBytes) * 100));
        const elapsed = Math.max(0.001, (Date.now() - startTime) / 1000);
        job.speed = `${((written / (1024 * 1024)) / elapsed).toFixed(2)} MB/s`;
        job.eta = `${Math.max(0, Math.round((totalBytes - written) / (1024 * 1024 * 4)))}s`;
        this.emitJobUpdate(job);
        await new Promise(r => setTimeout(r, 40));
      }
    } finally {
      fileStream.end();
    }
  }

  cancelDownload(jobId: string) {
    const controller = this.abortControllers.get(jobId);
    if (controller) {
      controller.abort();
      this.abortControllers.delete(jobId);
    }
    const proc = this.activeProcesses.get(jobId);
    if (proc) {
      proc.kill();
      this.activeProcesses.delete(jobId);
    }
    const target = this.jobs.find(j => j.id === jobId);
    if (target) {
      target.status = 'cancelled';
      if (target.output_path && fs.existsSync(target.output_path)) {
        try {
          const stats = fs.statSync(target.output_path);
          if (stats.size >= 1_000_000) {
            const dir = path.dirname(target.output_path);
            const base = path.basename(target.output_path);
            const partialName = base.startsWith('[Partial] ') ? base : `[Partial] ${base}`;
            const partialPath = path.join(dir, partialName);
            if (target.output_path !== partialPath) {
              fs.renameSync(target.output_path, partialPath);
              target.output_path = partialPath;
            }
            target.error = 'Cancelled by user (Partial saved)';
          } else {
            try { fs.unlinkSync(target.output_path); } catch {}
            target.output_path = undefined;
            target.error = 'Cancelled by user';
          }
        } catch {
          target.error = 'Cancelled by user';
        }
      } else {
        target.error = 'Cancelled by user';
      }
      this.emitJobUpdate(target);
    }
  }

  cancelAllDownloads(): boolean {
    for (const job of this.getActiveJobs()) {
      this.cancelDownload(job.id);
    }
    return true;
  }

  getSettings(): AppSettings {
    return { ...this.settings };
  }

  saveSettings(next: AppSettings) {
    this.settings = { ...this.settings, ...next };
  }

  verifyStorageLocation(targetPath: string) {
    const p = (targetPath || '').trim();
    if (!p) {
      return {
        accessible: false,
        writable: false,
        path: '',
        display_name: 'No folder selected',
        is_saf: false,
        error: null,
      };
    }
    if (p.startsWith('content://')) {
      return {
        accessible: true,
        writable: true,
        path: p,
        display_name: 'SAF Storage',
        is_saf: true,
        error: null,
      };
    }
    try {
      if (!fs.existsSync(p)) {
        fs.mkdirSync(p, { recursive: true });
      }
      fs.accessSync(p, fs.constants.W_OK);
      const name = path.basename(p) || p;
      return {
        accessible: true,
        writable: true,
        path: p,
        display_name: `/internal/${name}`,
        is_saf: false,
        error: null,
      };
    } catch (err: any) {
      return {
        accessible: fs.existsSync(p),
        writable: false,
        path: p,
        display_name: path.basename(p) || p,
        is_saf: false,
        error: err?.message || 'Directory is not writable',
      };
    }
  }

  getActiveJobs(): DownloadJob[] {
    return this.jobs.filter(j => ['queued', 'resolving', 'downloading', 'converting'].includes(j.status));
  }

  getHistory(): DownloadJob[] {
    return this.jobs;
  }

  clearHistory(jobId?: string) {
    if (jobId) {
      this.jobs = this.jobs.filter(j => j.id !== jobId);
    } else {
      this.jobs = this.jobs.filter(j => ['queued', 'resolving', 'downloading', 'converting'].includes(j.status));
    }
    persistJobs(this.jobs);
  }

  emergencyCleanup() {
    for (const controller of this.abortControllers.values()) {
      controller.abort();
    }
    this.abortControllers.clear();
    for (const proc of this.activeProcesses.values()) {
      try { proc.kill(); } catch {}
    }
    this.activeProcesses.clear();
    this.jobs = [];
    persistJobs(this.jobs);
  }
}

export const devBackend = new DevBackendService();

export function devBackendPlugin(): Plugin {
  return {
    name: 'vite-plugin-localflux-dev-backend',
    configureServer(server: ViteDevServer) {
      console.log('[Dev Backend] Initialized LocalFlux Node.js Dev Middleware');

      server.middlewares.use(async (req, res, next) => {
        const url = req.url || '';

        // 1. SSE event stream
        if (url === '/api/dev-events') {
          res.writeHead(200, {
            'Content-Type': 'text/event-stream',
            'Cache-Control': 'no-cache',
            'Connection': 'keep-alive',
          });
          res.write('\n');
          const clientId = devBackend.addClient(res);
          req.on('close', () => {
            devBackend.removeClient(clientId);
          });
          return;
        }

        // 2. Dev IPC RPC
        if (url === '/api/dev-ipc' && req.method === 'POST') {
          let bodyStr = '';
          req.on('data', chunk => { bodyStr += chunk; });
          req.on('end', async () => {
            try {
              const { cmd, args } = JSON.parse(bodyStr || '{}');
              let result: any = null;

              switch (cmd) {
                case 'resolve_media':
                  result = await devBackend.resolveMedia(args?.url || '');
                  break;
                case 'start_download':
                  result = await devBackend.startDownload(args?.request);
                  break;
                case 'cancel_download':
                  devBackend.cancelDownload(args?.jobId);
                  break;
                case 'cancel_all_downloads':
                  result = devBackend.cancelAllDownloads();
                  break;
                case 'get_active_jobs':
                  result = devBackend.getActiveJobs();
                  break;
                case 'get_history':
                  result = devBackend.getHistory();
                  break;
                case 'clear_history':
                  devBackend.clearHistory(args?.jobId);
                  break;
                case 'get_settings':
                  result = devBackend.getSettings();
                  break;
                case 'save_settings':
                  if (args?.settings) {
                    devBackend.saveSettings(args.settings);
                  }
                  result = undefined;
                  break;
                case 'verify_storage_location':
                  result = devBackend.verifyStorageLocation(args?.path || '');
                  break;
                case 'get_system_info':
                  result = await devBackend.getSystemInfo();
                  break;
                case 'get_directory_presets':
                  result = devBackend.getPresets();
                  break;
                case 'select_download_directory':
                  result = devBackend.getDefaultDownloadDir();
                  break;
                case 'emergency_cleanup':
                  devBackend.emergencyCleanup();
                  break;
                default:
                  console.warn(`[Dev Backend] Unhandled cmd: ${cmd}`);
              }

              res.writeHead(200, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ result }));
            } catch (err: any) {
              res.writeHead(500, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ error: err.message || 'Dev IPC error' }));
            }
          });
          return;
        }

        next();
      });
    },
  };
}
