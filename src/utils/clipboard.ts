import { androidQueueRequest, hasDurableAndroidQueue } from "./ipc";

/** Android WebViews do not reliably implement the browser clipboard permission API. */
export async function readClipboardText(): Promise<string> {
  let text: string;
  try {
    text = hasDurableAndroidQueue()
      ? await androidQueueRequest<string>("read_clipboard")
      : await navigator.clipboard.readText();
  } catch {
    throw new Error("Clipboard access is unavailable. Touch and hold the link field and choose Paste, or paste with your keyboard.");
  }
  const trimmed = text.trim();
  if (!trimmed) throw new Error("Your clipboard is empty. Copy a media link first, then tap Paste.");
  if (trimmed.length > 16_384) throw new Error("Clipboard text is too long. Copy just the media link and try again.");
  return trimmed;
}
