import { safeInvoke } from "../../utils/ipc";
import { DownloadRequest, MediaInfo } from "../../types";
import { DownloadResult, MediaProvider } from "../types";

export class SpotifyProvider implements MediaProvider {
  readonly id = "spotify";
  readonly name = "Spotify";

  canHandle(url: URL): boolean {
    const host = url.hostname.toLowerCase();
    return host === "open.spotify.com" || host === "spotify.com";
  }

  async resolve(url: string): Promise<MediaInfo> {
    return await safeInvoke<MediaInfo>("resolve_media", { url });
  }

  async download(_request: DownloadRequest): Promise<DownloadResult> {
    throw new Error(
      "Spotify streaming content cannot be downloaded through the Spotify platform. LocalFlux does not support stream ripping or DRM circumvention."
    );
  }
}
