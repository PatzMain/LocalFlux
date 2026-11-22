import { safeInvoke } from "./ipc";

const URL_REGEX = /(?:https?:\/\/[^\s<>"{}|\\^`[\]]+|spotify:(?:track|album|playlist|episode):[a-zA-Z0-9]+)/gi;

function cleanExtractedUrl(raw: string): string {
  return raw.trim().replace(/[.,!?;:)\]]+$/, "");
}

/**
 * Extracts the first media URL or Spotify URI from pasted text / mobile share snippets.
 */
export function extractMediaUrlFromText(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  const matches = trimmed.match(URL_REGEX);
  if (matches && matches.length > 0) {
    return cleanExtractedUrl(matches[0]);
  }
  return trimmed;
}

/**
 * Extracts all unique media URLs / Spotify URIs from multi-line or share-snippet text.
 */
export function extractMediaUrlsFromText(raw: string): string[] {
  const trimmed = raw.trim();
  if (!trimmed) return [];
  const matches = trimmed.match(URL_REGEX);
  if (!matches) return [];

  const seen = new Set<string>();
  const result: string[] = [];
  for (const m of matches) {
    const cleaned = cleanExtractedUrl(m);
    if (cleaned && !seen.has(cleaned)) {
      seen.add(cleaned);
      result.push(cleaned);
    }
  }
  return result;
}

/**
 * Cross-platform clipboard reader:
 * 1. Android native DownloaderBridge.readClipboard()
 * 2. Desktop Tauri native read_clipboard (arboard)
 * 3. Browser navigator.clipboard.readText()
 */
export async function readClipboardRawText(): Promise<string> {
  if (typeof window !== "undefined") {
    const bridge = (window as any).DownloaderBridge;
    if (bridge && typeof bridge.readClipboard === "function") {
      try {
        const res = JSON.parse(bridge.readClipboard());
        if (typeof res?.text === "string" && res.text.trim()) {
          return res.text.trim();
        }
      } catch (e) {
        console.warn("[clipboard] Android bridge readClipboard failed:", e);
      }
    }
  }

  try {
    const nativeText = await safeInvoke<string>("read_clipboard");
    if (typeof nativeText === "string" && nativeText.trim()) {
      return nativeText.trim();
    }
  } catch {
    // Fall through to browser Clipboard API
  }

  if (typeof navigator !== "undefined" && navigator.clipboard?.readText) {
    try {
      const browserText = await navigator.clipboard.readText();
      if (browserText && browserText.trim()) {
        return browserText.trim();
      }
    } catch {
      throw new Error("Clipboard permission denied. Long-press the input box to paste manually.");
    }
  }

  throw new Error("Clipboard is empty or unavailable.");
}

export async function readClipboardText(): Promise<string> {
  const raw = await readClipboardRawText();
  const urls = extractMediaUrlsFromText(raw);
  if (urls.length > 1) {
    return urls.join("\n");
  }
  return extractMediaUrlFromText(raw);
}
