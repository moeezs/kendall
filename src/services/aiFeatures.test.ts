import { beforeEach, describe, expect, it, vi } from "vitest";

const { chat } = vi.hoisted(() => ({ chat: vi.fn() }));
vi.mock("./llm", async () => ({
  ...(await vi.importActual<typeof import("./llm/types")>("./llm/types")),
  ...(await vi.importActual<typeof import("./llm/client")>("./llm/client")),
  chat,
  maxRequestTokens: async () => 7500,
}));
vi.mock("./settings", () => ({ getSetting: vi.fn(), setSetting: vi.fn() }));
vi.mock("./ai", () => ({ generateEmbedding: async () => [1, 0] }));
vi.mock("./database", () => ({
  getAllFiles: async () => [
    { filename: "lease.pdf", path: "/k/Home/lease.pdf", content: "No llamas.", embedding: "[1,0]" },
    { filename: "bill.pdf", path: "/k/Finance/bill.pdf", content: "$84", embedding: "[0,1]" },
  ],
}));

import { LLMError } from "./llm/types";
import { askFiles } from "./answers";
import { categorizeFiles } from "./categorize";
import { generateDocument, reviseDocument } from "./documents";

const answer = (text: string, truncated = false) => ({ text, truncated });
beforeEach(() => void chat.mockReset());

describe("categorizeFiles", () => {
  const files = ["one", "two", "three"].map((text) => ({ fileName: "same.txt", text }));

  it("matches answers by id, so same-named files stay separate", async () => {
    chat.mockResolvedValue(answer('```json\n{"0": "Work", "1": "Recipes"}\n```'));
    expect(await categorizeFiles(files, [])).toEqual(["Work", "Recipes", undefined]);
    expect(chat.mock.calls[0][0]).toBe("sort");
  });

  it("throws on an unreadable answer or a failed request", async () => {
    chat.mockResolvedValue(answer("Sorry, I can't."));
    await expect(categorizeFiles(files, [])).rejects.toThrow("couldn't be understood");
    chat.mockRejectedValue(new LLMError("unreachable", "offline"));
    await expect(categorizeFiles(files, [])).rejects.toThrow("offline");
  });
});

describe("askFiles", () => {
  it("returns only cited files and hides the sources line", async () => {
    chat.mockResolvedValue(answer("No llamas allowed.\nUSED_SOURCES: lease.pdf"));
    expect(await askFiles("Can I get a llama?")).toEqual({
      answer: "No llamas allowed.",
      sourcePaths: ["/k/Home/lease.pdf"],
    });
  });
});

describe("documents", () => {
  const outline = JSON.stringify({ title: "T", sections: [{ heading: "A", brief: "a" }] });

  it("stops when AI isn't set up instead of writing an empty document", async () => {
    chat.mockRejectedValue(new LLMError("not_set_up", "Set up AI"));
    await expect(generateDocument("x", "p", [], () => {})).rejects.toThrow("Set up AI");
  });

  it("keeps the draft when the polished version is cut off", async () => {
    chat
      .mockResolvedValueOnce(answer(outline))
      .mockResolvedValueOnce(answer("Body text."))
      .mockResolvedValueOnce(answer("T\n\nA\n\nBo", true));
    expect(await generateDocument("x", "p", [], () => {})).toContain("Body text.");
  });

  it("never replaces a document with a cut-off revision", async () => {
    chat.mockResolvedValue(answer("half", true));
    await expect(reviseDocument("whole", "shorter", "p", [], () => {})).rejects.toThrow("left as it was");
    await expect(reviseDocument("x".repeat(40_000), "shorter", "p", [], () => {})).rejects.toThrow("too long");
  });
});
