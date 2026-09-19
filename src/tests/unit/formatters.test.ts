import { describe, it, expect } from "vitest";
import { formatDuration, formatBytes } from "../../utils/formatters";

describe("Formatters Unit Tests", () => {
  it("formats duration properly", () => {
    expect(formatDuration(undefined)).toBe("--:--");
    expect(formatDuration(0)).toBe("0:00");
    expect(formatDuration(45)).toBe("0:45");
    expect(formatDuration(125)).toBe("2:05");
    expect(formatDuration(3665)).toBe("1:01:05");
  });

  it("formats bytes into human readable units", () => {
    expect(formatBytes(0)).toBe("0 B");
    expect(formatBytes(1024)).toBe("1.0 KB");
    expect(formatBytes(1048576 * 15.5)).toBe("15.5 MB");
    expect(formatBytes(1073741824 * 2.3)).toBe("2.3 GB");
  });
});
