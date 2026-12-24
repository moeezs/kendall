import { describe, expect, it } from "vitest";
import { nameProblem, pickFolder } from "./names";

describe("nameProblem", () => {
  it.each([
    "",
    "  ",
    ".",
    "..",
    "../Work",
    "../../../Documents",
    "a/b",
    "a\\b",
    ".hidden",
    "a:b",
    "a\u0000b",
    "x".repeat(101),
  ])("rejects %j", (n) => expect(nameProblem(n)).toBeTruthy());
  it.each(["Report", "Q4 plan", "Café notes", "報告", "v1.2 draft"])("accepts %j", (n) =>
    expect(nameProblem(n)).toBeNull(),
  );
});

describe("pickFolder", () => {
  const folders = ["Work", "Café", "Projects"];
  it("matches real folders, ignoring case and Unicode form", () => {
    expect(pickFolder(" work ", folders)).toBe("Work");
    expect(pickFolder("Cafe\u0301", folders)).toBe("Café");
  });
  it.each(["Work/Taxes", "../Work", "Invented", "Projects", "Dump", undefined, 3])("sends %j to Misc", (s) =>
    expect(pickFolder(s, folders)).toBe("Misc"),
  );
});
