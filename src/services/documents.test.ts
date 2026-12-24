import { beforeEach, describe, expect, it, vi } from "vitest";

const { chat, saved } = vi.hoisted(() => ({ chat: vi.fn(), saved: [] as string[] }));

vi.mock("./llm/config", () => ({
  getProvider: async () => ({ label: "Groq", maxRequestTokens: 7500, chat }),
  getModel: async () => "model",
  getConfig: async () => ({}),
}));
vi.mock("./files", () => ({ searchPassages: async () => [{ filename: "notes.pdf", content: "n" }] }));
vi.mock("./projects", () => ({
  getSources: async () => [{ filename: "notes.pdf", content: "n" }],
  addDraft: async (_project: string, draft: { sections: unknown }) => saved.push(JSON.stringify(draft.sections)),
  updateDraft: async (_id: number, draft: { sections: unknown }) => void saved.push(JSON.stringify(draft.sections)),
}));

import { discardJob, getJobs, revise, stopWriting, write } from "../screens/projects/writing";
import { RateLimitError } from "./llm/types";

const project = { id: "p", name: "Report" };
const answer = (text: string, truncated = false) => ({ text, truncated });
const outline = answer(
  JSON.stringify({ title: "T", sections: ["A", "B"].map((heading) => ({ heading, brief: "b" })) }),
);
const texts = (json: string) => JSON.parse(json).map((section: { text: string }) => section.text);
const job = () => getJobs().get("p")!;

beforeEach(() => {
  chat.mockReset();
  saved.length = 0;
  discardJob("p");
});

describe("writing", () => {
  it("saves the draft after the plan and after each section", async () => {
    chat.mockResolvedValueOnce(outline).mockResolvedValueOnce(answer("one")).mockResolvedValueOnce(answer("two"));
    await write(project, "a report");

    expect(saved.map(texts)).toEqual([
      ["", ""],
      ["one", ""],
      ["one", "two"],
    ]);
    expect(job().draft!.sections[0].from).toBe("notes.pdf");
    expect(job().problem).toBeUndefined();
  });

  it("keeps the finished sections when one fails, and continues from there", async () => {
    chat
      .mockResolvedValueOnce(outline)
      .mockResolvedValueOnce(answer("one"))
      .mockRejectedValueOnce(new Error("Groq is down."));
    await write(project, "a report");

    expect(job().problem!.detail).toBe("“B” couldn't be written. Groq is down.");
    expect(texts(saved[saved.length - 1])).toEqual(["one", ""]);

    chat.mockReset().mockResolvedValueOnce(answer("two"));
    await write(project, job().draft!);

    expect(chat).toHaveBeenCalledTimes(1);
    expect(texts(saved[saved.length - 1])).toEqual(["one", "two"]);
  });

  it("does not put a cut-off section in the document", async () => {
    chat.mockResolvedValueOnce(outline).mockResolvedValueOnce(answer("half", true));
    await write(project, "a report");

    expect(texts(saved[saved.length - 1])).toEqual(["", ""]);
  });

  it("stops after the current request and keeps what it wrote", async () => {
    chat.mockResolvedValueOnce(outline).mockImplementationOnce(async () => {
      stopWriting("p");
      return answer("one");
    });
    await write(project, "a report");

    expect(chat).toHaveBeenCalledTimes(2);
    expect(texts(saved[saved.length - 1])).toEqual(["one", ""]);
    expect(job().running).toBe(false);
    expect(job().problem).toBeUndefined();
  });

  it("stops while waiting for a rate limit", async () => {
    chat.mockRejectedValue(new RateLimitError("Limit.", 60_000));
    const writing = write(project, "a report");
    await vi.waitFor(() => expect(job().waitUntil).toBeDefined());
    stopWriting("p");
    await writing;

    expect(job()).toMatchObject({ running: false, waitUntil: undefined });
    expect(chat).toHaveBeenCalledTimes(1);
  });
});

describe("revising", () => {
  const draft = { id: 1, savedAt: new Date(), title: "T", sections: [{ heading: "A", text: "whole" }] };

  it("never replaces a document with a cut-off or incomplete answer", async () => {
    chat.mockResolvedValueOnce(answer('{"title":"T","sections":[', true));
    await revise(project, draft, "shorter");
    expect(job().problem!.detail).toContain("left as it was");

    chat.mockResolvedValueOnce(answer('{"title":"T","sections":[{"heading":"A","text":""}]}'));
    await revise(project, draft, "shorter");
    expect(job().problem!.detail).toContain("left as it was");
    expect(saved).toEqual([]);
  });

  it("saves the change as a new version", async () => {
    chat.mockResolvedValueOnce(answer('{"title":"T","sections":[{"heading":"A","text":"short"}]}'));
    await revise(project, draft, "shorter");

    expect(texts(saved[0])).toEqual(["short"]);
    expect(job().draft!.sections[0].text).toBe("short");
  });

  it("refuses a document too long to change in one go", async () => {
    const long = { ...draft, sections: [{ heading: "A", text: "x".repeat(40_000) }] };
    await revise(project, long, "shorter");

    expect(job().problem!.detail).toContain("too long");
    expect(chat).not.toHaveBeenCalled();
  });
});
