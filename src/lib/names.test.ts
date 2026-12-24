import { describe, expect, it } from "vitest";
import { nameProblem } from "./names";

describe("nameProblem", () => {
  it.each(["", "  ", "..", "../Work", "a/b", "a\\b", ".hidden", "a:b", "a\u0000b", "x".repeat(101)])(
    "rejects %j",
    (n) => expect(nameProblem(n)).toBeTruthy(),
  );
  it.each(["Q4 plan", "報告", "v1.2 draft"])("accepts %j", (n) => expect(nameProblem(n)).toBeNull());
});
