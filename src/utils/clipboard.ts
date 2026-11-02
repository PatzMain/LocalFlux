import { androidQueueRequest, hasDurableAndroidQueue, isTauriAvailable, safeInvoke } from "./ipc";

/**
 * Extracts a media URL from text that may contain surrounding titles, descriptions,
 * or share sheet text (e.g. "Check out this video: https://youtu.be/...").
 */
export function extractMediaUrl(rawText: string): string {
  const trimmed = rawText.trim();
  if (!trimmed) return "";

  // 1. Direct single-token check
  if (!trimmed.includes(" ") && !trimmed.includes("\n") && !trimmed.includes("\r") && !trimmed.includes("\t")) {
    return cleanTrailingPunctuation(trimmed);
  }

  // 2. Extract embedded http(s) URL
  const httpMatch = trimmed.match(/https?:\/\/[^\s]+/i);
  if (httpMatch && httpMatch[0]) {
    return cleanTrailingPunctuation(httpMatch[0]);
  }

  // 3. Extract embedded spotify URI (e.g. spotify:track:abc)
  const spotifyMatch = trimmed.match(/spotify:(?:track|album|playlist|episode):[a-zA-Z0-9]+/i);
  if (spotifyMatch && spotifyMatch[0]) {
    return spotifyMatch[0];
  }

  return trimmed;
}

function cleanTrailingPunctuation(url: string): string {
  // Strip trailing punctuation often left by sentences: e.g. "https://youtu.be/xyz." or "https://youtu.be/xyz,"
  return url.replace(/[.,;!?]+$/, "").replace(/[)\]>]+$/, (match, _offset, str) => {
    if (match === ")" && str.includes("(")) return match;
    if (match === "]" && str.includes("[")) return match;
    return "";
  });
}

/**
 * Cross-platform clipboard reader supporting Android native bridge,
 * Desktop Tauri native IPC bridge, and standard browser clipboard fallback.
 */
export async function readClipboardText(): Promise<string> {
  let text: string;
  try {
    if (hasDurableAndroidQueue()) {
      text = await androidQueueRequest<string>("read_clipboard");
    } else if (isTauriAvailable()) {
      text = await safeInvoke<string>("read_clipboard");
    } else if (typeof navigator !== "undefined" && navigator.clipboard?.readText) {
      text = await navigator.clipboard.readText();
    } else {
      throw new Error("No clipboard access available in this environment");
    }
  } catch (e: any) {
    if (hasDurableAndroidQueue()) {
      throw new Error(e?.message || "Clipboard access is unavailable. Touch and hold the link field to paste.");
    }
    throw new Error("Clipboard access is unavailable. Touch and hold the link field and choose Paste, or paste with your keyboard.");
  }

  if (typeof text !== "string") {
    throw new Error("Your clipboard is empty. Copy a media link first, then tap Paste.");
  }

  const trimmed = text.trim();
  if (!trimmed) throw new Error("Your clipboard is empty. Copy a media link first, then tap Paste.");
  if (trimmed.length > 16_384) throw new Error("Clipboard text is too long. Copy just the media link and try again.");

  const extracted = extractMediaUrl(trimmed);
  return extracted || trimmed;
}
