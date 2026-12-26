import { expect, it } from "vitest";
import { splitMessage } from "./chat";

it("splits without losing anything or cutting an emoji", () => {
  const texts = [
    "x".repeat(10_000),
    Array.from({ length: 60 }, (_, i) => `Para ${i} ${"word ".repeat(40)}`).join("\n\n"),
    Array.from({ length: 900 }, (_, i) => `line ${i}`).join("\n"),
    `a${"😀".repeat(5_000)}`,
    `Short\n\n${"z".repeat(9_000)}`,
  ];
  for (const text of texts) {
    const parts = splitMessage(text);
    expect(parts.length).toBeGreaterThan(1);
    for (const part of parts) {
      expect(part.length).toBeLessThanOrEqual(4096);
      expect(part).not.toMatch(/^[\udc00-\udfff]|[\ud800-\udbff]$/);
    }
    expect(parts.join("").replace(/\n/g, "")).toBe(text.replace(/\n/g, ""));
  }
});

it("prefers paragraphs, then lines, and drops blank text", () => {
  expect(splitMessage("a\n\nb\nc")).toEqual(["a\n\nb\nc"]);
  expect(splitMessage("aaa\n\nbbb\nccc", 8)).toEqual(["aaa", "bbb\nccc"]);
  expect(splitMessage("aaaa\nbbbb", 5)).toEqual(["aaaa", "bbbb"]);
  expect(splitMessage("  \n ")).toEqual([]);
});
