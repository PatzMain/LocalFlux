import { MediaProvider } from "./types";
import { YouTubeProvider } from "./youtube";
import { SpotifyProvider } from "./spotify";
import { DirectMediaProvider } from "./direct";

export class ProviderRegistry {
  private providers: Map<string, MediaProvider> = new Map();

  constructor() {
    this.register(new YouTubeProvider());
    this.register(new SpotifyProvider());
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
      let normalized = urlStr.trim();
      if (!normalized.startsWith("http://") && !normalized.startsWith("https://")) {
        normalized = "https://" + normalized;
      }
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

export const registry = new ProviderRegistry();
