import { registry } from "../providers/registry";

export function isValidUrl(input: string): boolean {
  try {
    let testUrl = input.trim();
    if (!testUrl) return false;
    if (testUrl.startsWith("ftp://") || testUrl.startsWith("file://")) {
      return false;
    }
    if (!testUrl.startsWith("http://") && !testUrl.startsWith("https://")) {
      if (!testUrl.includes(".") || testUrl.includes(" ")) {
        return false;
      }
      testUrl = "https://" + testUrl;
    }
    const parsed = new URL(testUrl);
    return (
      (parsed.protocol === "http:" || parsed.protocol === "https:") &&
      !parsed.username && !parsed.password &&
      (parsed.hostname.includes(".") || parsed.hostname === "localhost") &&
      !parsed.hostname.startsWith(".") &&
      !parsed.hostname.endsWith(".")
    );
  } catch {
    return false;
  }
}

export function detectProvider(url: string): { id: string; name: string } | null {
  const provider = registry.findProviderForUrl(url);
  if (provider) {
    return { id: provider.id, name: provider.name };
  }
  return null;
}
