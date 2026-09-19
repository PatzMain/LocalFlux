export function sanitizeFilename(name: string): string {
  // First trim whitespace and leading dots
  let sanitized = name.trim().replace(/^\.+/, "");
  // Replace illegal filename characters
  sanitized = sanitized.replace(/[\\/:*?"<>|\0]/g, "_");
  // Replace multiple consecutive dots to eliminate any relative traversal remnants
  sanitized = sanitized.replace(/\.{2,}/g, "_");
  // Trim leading/trailing underscores and dots
  sanitized = sanitized.replace(/^[_.]+|[_.]+$/g, "");
  if (!sanitized || /^_+$/.test(sanitized)) {
    return "download";
  }
  // Safe unicode substring up to 150 chars
  return Array.from(sanitized).slice(0, 150).join("");
}
