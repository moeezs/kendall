import { beforeEach, describe, expect, it, vi } from "vitest";

const fake = vi.hoisted(() => ({ home: "", execute: vi.fn(), move: vi.fn() }));
vi.mock("../../services/database", () => ({ execute: fake.execute }));
vi.mock("../../services/settings", () => ({
  setSetting: async (_key: string, value: string) => void (fake.home = value),
}));
vi.mock("../../lib/native", () => ({ moveKendallHome: fake.move }));
vi.mock("../../lib/paths", () => ({
  getKendallHome: async () => fake.home,
  describePath: async (path: string) => path,
}));

import { moveFolder } from "./move-folder";

beforeEach(() => {
  fake.home = "/me/Desktop/kendall";
  fake.execute.mockReset();
  fake.move.mockReset().mockImplementation(async (parent: string) => `${parent}/kendall`);
});

describe("moving the Kendall folder", () => {
  it("saves the new place", async () => {
    await moveFolder("/me/Documents");
    expect(fake.home).toBe("/me/Documents/kendall");
  });

  it("puts the folder back if the new place can't be saved", async () => {
    fake.execute.mockRejectedValueOnce(new Error("disk full"));
    await expect(moveFolder("/me/Documents")).rejects.toThrow("put back");
    expect(fake.move).toHaveBeenLastCalledWith("/me/Desktop");
    expect(fake.home).toBe("/me/Desktop/kendall");
  });

  it("says where to look if it can't be put back either", async () => {
    fake.execute.mockRejectedValue(new Error("disk full"));
    await expect(moveFolder("/me/Documents")).rejects.toThrow("/me/Documents/kendall");
  });
});
