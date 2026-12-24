import { beforeEach, describe, expect, it, vi } from "vitest";

const { chat, searchPassages } = vi.hoisted(() => ({ chat: vi.fn(), searchPassages: vi.fn() }));
vi.mock("./llm", () => ({ chat }));
vi.mock("./files", () => ({ searchPassages, listFiles: async () => [{}, {}] }));

import { askFiles } from "./answers";

const lease = { path: "/k/Home/lease.pdf", filename: "lease.pdf", page: 2, content: "Pets:  No\nllamas (ever)." };
const bill = { path: "/k/Finance/bill.pdf", filename: "bill.pdf", page: null, content: "Total: $84." };
const reply = (text: string) => chat.mockResolvedValue({ text, truncated: false });

beforeEach(() => {
  chat.mockReset();
  searchPassages.mockReset().mockResolvedValue([lease, bill]);
});

describe("askFiles", () => {
  it("returns only cited passages, quoted in the file's own words", async () => {
    reply('No llamas allowed.\nUSED_SOURCES:\n[1] "no llamas (ever)."');
    const onReading = vi.fn();
    expect(await askFiles("Can I get a llama?", [], onReading)).toEqual({
      answer: "No llamas allowed.",
      sources: [{ path: lease.path, filename: "lease.pdf", page: 2, quote: "No\nllamas (ever)." }],
    });
    expect(onReading).toHaveBeenCalledWith("lease.pdf");
  });

  it("drops quotes that aren't in the passage and numbers that don't exist", async () => {
    reply('Yes.\nUSED_SOURCES: [2] "Total: $99.", [7] "x"');
    expect((await askFiles("Bill?")).sources).toEqual([
      { path: bill.path, filename: "bill.pdf", page: null, quote: "" },
    ]);
  });

  it("shows no sources when none are cited", async () => {
    reply("Hello!\nUSED_SOURCES: NONE");
    expect(await askFiles("Hi")).toEqual({ answer: "Hello!", sources: [] });
  });

  it("says how many files were searched when nothing is found", async () => {
    const notFound = { answer: "I couldn't find that in your files. Kendall searched 2 files.", sources: [] };
    reply("NOT_FOUND\nUSED_SOURCES: NONE");
    expect(await askFiles("Passport number?")).toEqual(notFound);

    searchPassages.mockResolvedValue([]);
    chat.mockClear();
    expect(await askFiles("Passport number?")).toEqual(notFound);
    expect(chat).not.toHaveBeenCalled();
  });
});
