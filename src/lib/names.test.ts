import { describe, expect, it } from "vitest";
import { nameProblem, safeFileName, safeName } from "./names";

describe("nameProblem", () => {
  it.each(["", "  ", "..", "../Work", "a/b", "a\\b", ".hidden", "a:b", "a\u0000b", "x".repeat(101)])(
    "rejects %j",
    (n) => expect(nameProblem(n)).toBeTruthy(),
  );
  it.each(["Q4 plan", "報告", "v1.2 draft"])("accepts %j", (n) => expect(nameProblem(n)).toBeNull());
});

it.each(["../../etc", ".hidden", "a:b\\c\n", "😀".repeat(80), " . ", ""])("turns %j into a valid name", (text) => {
  expect(nameProblem(safeName(text))).toBeNull();
});

it("only shortens file names that a disk can't take", () => {
  expect(safeFileName("x".repeat(180))).toHaveLength(180);
  expect([...safeFileName("😀".repeat(80))]).toHaveLength(60);
});
