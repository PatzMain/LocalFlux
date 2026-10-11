import { afterEach, describe, expect, it, vi } from "vitest";
import { readClipboardText } from "../../utils/clipboard";
import { setupAndroidBridgeHook } from "../../utils/ipc";

afterEach(() => vi.unstubAllGlobals());

describe("Paste clipboard access", () => {
  it("uses Android's asynchronous clipboard bridge instead of WebView permissions", async () => {
    const win: Record<string, any> = {};
    win.DownloaderBridge = { request: vi.fn((id, operation) => {
      expect(operation).toBe("read_clipboard");
      win.__onAndroidQueueReply({ id, result: "  https://open.spotify.com/track/abc  " });
    }) };
    const browserRead = vi.fn().mockRejectedValue(new Error("WebView permission denied"));
    vi.stubGlobal("window", win);
    vi.stubGlobal("navigator", { clipboard: { readText: browserRead } });
    setupAndroidBridgeHook();
    expect(await readClipboardText()).toBe("https://open.spotify.com/track/abc");
    expect(browserRead).not.toHaveBeenCalled();
  });
  it("supports the browser clipboard", async () => {
    vi.stubGlobal("window", {});
    vi.stubGlobal("navigator", { clipboard: { readText: vi.fn().mockResolvedValue(" https://youtu.be/abc\n") } });
    expect(await readClipboardText()).toBe("https://youtu.be/abc");
  });
  it("explains how to paste manually when access is denied", async () => {
    vi.stubGlobal("window", {});
    vi.stubGlobal("navigator", {});
    await expect(readClipboardText()).rejects.toThrow("Touch and hold the link field");
  });
  it.each(["", " \n "])("explains an empty clipboard", async text => {
    vi.stubGlobal("window", {});
    vi.stubGlobal("navigator", { clipboard: { readText: vi.fn().mockResolvedValue(text) } });
    await expect(readClipboardText()).rejects.toThrow("clipboard is empty");
  });
});
