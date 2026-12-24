import { describe, expect, it } from "vitest";
import { nameProblem, pickFolder } from "./names";

describe("nameProblem", () => {
  it.each(["", "  ", "..", "../Work", "a/b", "a\\b", ".hidden", "a:b", "a\u0000b", "x".repeat(101)])("rejects %j", (n) => expect(nameProblem(n)).toBeTruthy());
  it.each(["Q4 plan", "報告", "v1.2 draft"])("accepts %j", (n) =>
    expect(nameProblem(n)).toBeNull(),
  );
});

describe("pickFolder", () => {
  const folders = ["Work", "Café"];
  it("matches real folders, ignoring case and Unicode form", () => {
    expect(pickFolder(" work ", folders)).toBe("Work");
    expect(pickFolder("Cafe\u0301", folders)).toBe("Café");
  });
  it.each(["Work/Taxes", "../Work", "Invented", undefined, 3])("sends %j to Misc", (s) =>
    expect(pickFolder(s, folders)).toBe("Misc"),
  );
});
