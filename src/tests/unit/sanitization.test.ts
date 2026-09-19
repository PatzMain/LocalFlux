import { describe, it, expect } from "vitest";
import { sanitizeFilename } from "../../utils/sanitize";

describe("Filename Sanitization", () => {
  it("strips illegal characters across platforms", () => {
    expect(sanitizeFilename("hello/world:test*file?name<is>cool|1")).toBe("hello_world_test_file_name_is_cool_1");
    expect(sanitizeFilename("cool\"song\"title")).toBe("cool_song_title");
    expect(sanitizeFilename("path\\to\\file")).toBe("path_to_file");
  });

  it("handles leading dots and whitespace", () => {
    expect(sanitizeFilename("   ...my_file.mp4   ")).toBe("my_file.mp4");
  });

  it("falls back to 'download' if empty after stripping", () => {
    expect(sanitizeFilename("")).toBe("download");
    expect(sanitizeFilename("???:::***///")).toBe("download");
  });

  it("truncates extremely long filenames safely preserving characters", () => {
    const longName = "a".repeat(300);
    const result = sanitizeFilename(longName);
    expect(result.length).toBe(150);
  });
});
