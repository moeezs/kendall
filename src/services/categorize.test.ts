import { beforeEach, describe, expect, it, vi } from "vitest";

const { chat } = vi.hoisted(() => ({ chat: vi.fn() }));
vi.mock("./llm", async () => ({
  ...(await vi.importActual<typeof import("./llm/client")>("./llm/client")),
  chat,
}));
vi.mock("./settings", () => ({ getSetting: vi.fn(), setSetting: vi.fn() }));

import { categorizeFiles } from "./categorize";

const answer = (text: string) => ({ text, truncated: false });
beforeEach(() => void chat.mockReset());

describe("categorizeFiles", () => {
  const files = ["one", "two", "three"].map((text) => ({ fileName: "same.txt", text }));
  const sure = { folder: "Work", kind: "Notes", sure: true, reason: "" };

  it("matches answers by id, so same-named files stay separate", async () => {
    const reply = { 0: sure, 1: { ...sure, folder: " misc ", kind: "Recipe" } };
    chat.mockResolvedValue(answer("```json\n" + JSON.stringify(reply) + "\n```"));
    expect(await categorizeFiles(files, ["Work"])).toEqual([
      sure,
      { ...sure, folder: "Misc", kind: "Recipe" },
      undefined,
    ]);
    expect(chat.mock.calls[0][0]).toBe("sort");
  });

  it("is never sure about an invented or reserved folder, or a missing answer", async () => {
    const reply = { 0: { ...sure, folder: "Projects" }, 1: { folder: "Work", sure: "yes", kind: 3 }, 2: "Work" };
    chat.mockResolvedValue(answer(JSON.stringify(reply)));
    expect(await categorizeFiles(files, ["Work"])).toEqual([
      { ...sure, folder: null, sure: false },
      { folder: "Work", kind: "", sure: false, reason: "" },
      undefined,
    ]);
  });

  it("throws on an unreadable answer or a failed request", async () => {
    chat.mockResolvedValue(answer("Sorry, I can't."));
    await expect(categorizeFiles(files, [])).rejects.toThrow("couldn't be understood");
    chat.mockRejectedValue(new Error("offline"));
    await expect(categorizeFiles(files, [])).rejects.toThrow("offline");
  });
});
