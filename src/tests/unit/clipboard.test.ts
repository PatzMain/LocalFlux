import { afterEach, describe, expect, it, vi } from "vitest";
import { extractMediaUrl, readClipboardText } from "../../utils/clipboard";
import { setupAndroidBridgeHook } from "../../utils/ipc";

afterEach(() => vi.unstubAllGlobals());

describe("Paste clipboard access", () => {
  it("uses Android's asynchronous clipboard bridge instead of WebView permissions", async () => {
    const win: Record<string, any> = {};
    win.DownloaderBridge = {
      request: vi.fn((id, operation) => {
        expect(operation).toBe("read_clipboard");
        win.__onAndroidQueueReply({ id, result: "  https://open.spotify.com/track/abc  " });
      }),
    };
    const browserRead = vi.fn().mockRejectedValue(new Error("WebView permission denied"));
    vi.stubGlobal("window", win);
    vi.stubGlobal("navigator", { clipboard: { readText: browserRead } });
    setupAndroidBridgeHook();
    expect(await readClipboardText()).toBe("https://open.spotify.com/track/abc");
    expect(browserRead).not.toHaveBeenCalled();
  });

  it("uses Desktop Tauri IPC command when running in Tauri environment", async () => {
    const mockInvoke = vi.fn().mockResolvedValue("https://www.youtube.com/watch?v=dQw4w9WgXcQ");
    vi.stubGlobal("window", {
      __TAURI_INTERNALS__: {
        invoke: mockInvoke,
      },
      isTauri: true,
    });
    vi.stubGlobal("navigator", {
      clipboard: {
        readText: vi.fn().mockRejectedValue(new Error("Browser clipboard denied in WebView")),
      },
    });

    const result = await readClipboardText();
    expect(result).toBe("https://www.youtube.com/watch?v=dQw4w9WgXcQ");
  });

  it("supports the browser clipboard when native bridges are absent", async () => {
    vi.stubGlobal("window", {});
    vi.stubGlobal("navigator", { clipboard: { readText: vi.fn().mockResolvedValue(" https://youtu.be/abc\n") } });
    expect(await readClipboardText()).toBe("https://youtu.be/abc");
  });

  it("extracts embedded URL from shared text", async () => {
    vi.stubGlobal("window", {});
    vi.stubGlobal("navigator", {
      clipboard: {
        readText: vi.fn().mockResolvedValue("Check out this track: https://open.spotify.com/track/abc789 on Spotify!"),
      },
    });
    expect(await readClipboardText()).toBe("https://open.spotify.com/track/abc789");
  });

  it("cleans trailing punctuation from pasted URL", () => {
    expect(extractMediaUrl("Watch this video: https://youtu.be/xyz123.")).toBe("https://youtu.be/xyz123");
    expect(extractMediaUrl("Link: https://x.com/user/status/123, check it")).toBe("https://x.com/user/status/123");
    expect(extractMediaUrl("https://twitch.tv/videos/98765!")).toBe("https://twitch.tv/videos/98765");
  });

  it("extracts Spotify URI correctly", () => {
    expect(extractMediaUrl("Play song: spotify:track:4cOdK2wGLETKBW3PvgPWqT now")).toBe("spotify:track:4cOdK2wGLETKBW3PvgPWqT");
  });

  it("explains how to paste manually when access is denied", async () => {
    vi.stubGlobal("window", {});
    vi.stubGlobal("navigator", {});
    await expect(readClipboardText()).rejects.toThrow("Touch and hold the link field");
  });

  it.each(["", " \n "])("explains an empty clipboard", async (text) => {
    vi.stubGlobal("window", {});
    vi.stubGlobal("navigator", { clipboard: { readText: vi.fn().mockResolvedValue(text) } });
    await expect(readClipboardText()).rejects.toThrow("clipboard is empty");
  });

  it("rejects clipboard content that exceeds size limits", async () => {
    vi.stubGlobal("window", {});
    vi.stubGlobal("navigator", { clipboard: { readText: vi.fn().mockResolvedValue("https://example.com/" + "a".repeat(20_000)) } });
    await expect(readClipboardText()).rejects.toThrow("Clipboard text is too long");
  });
});
