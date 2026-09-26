import { MediaProvider } from "./types";
import { YouTubeProvider } from "./youtube";
import { SpotifyProvider } from "./spotify";
import { DirectMediaProvider } from "./direct";
import { TwitterXProvider } from "./twitter";
import { TikTokProvider } from "./tiktok";
import { TwitchProvider } from "./twitch";

export class ProviderRegistry {
  private providers: Map<string, MediaProvider> = new Map();

  constructor() {
    this.register(new YouTubeProvider());
    this.register(new SpotifyProvider());
    this.register(new TwitterXProvider());
    this.register(new TikTokProvider());
    this.register(new TwitchProvider());
    this.register(new DirectMediaProvider());
  }

  register(provider: MediaProvider): void {
    this.providers.set(provider.id, provider);
  }

  get(id: string): MediaProvider | undefined {
    return this.providers.get(id);
  }

  getAll(): MediaProvider[] {
    return Array.from(this.providers.values());
  }

  findProviderForUrl(urlStr: string): MediaProvider | undefined {
    try {
      const normalized = normalizeMediaUrl(urlStr);
      const url = new URL(normalized);
      for (const provider of this.providers.values()) {
        if (provider.canHandle(url)) {
          return provider;
        }
      }
    } catch {
      return undefined;
    }
    return undefined;
  }
}

export function normalizeMediaUrl(urlStr: string): string {
  const trimmed = urlStr.trim();
  const spotifyMatch = trimmed.match(/^spotify:(track|album|playlist|episode):([a-zA-Z0-9]+)$/i);
  if (spotifyMatch) {
    return `https://open.spotify.com/${spotifyMatch[1].toLowerCase()}/${spotifyMatch[2]}`;
  }
  if (!trimmed.startsWith("http://") && !trimmed.startsWith("https://")) {
    return "https://" + trimmed;
  }
  return trimmed;
}

export const registry = new ProviderRegistry();
