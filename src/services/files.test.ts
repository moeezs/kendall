import { beforeEach, describe, expect, it, vi } from "vitest";

const { execute, select, generateEmbedding } = vi.hoisted(() => ({
  execute: vi.fn(),
  select: vi.fn(),
  generateEmbedding: vi.fn(),
}));
vi.mock("./database", () => ({ execute, select }));
vi.mock("./ai", () => ({ generateEmbedding }));

import { folderOf, indexFile, indexOldFiles, searchPassages, splitPassages } from "./files";

const insertedPassages = () => JSON.parse(execute.mock.calls.find(([query]) => /INTO passages/.test(query))![1][1]);

beforeEach(() => {
  execute.mockReset();
  select.mockReset().mockResolvedValue([{ id: 7 }]);
  generateEmbedding.mockReset().mockResolvedValue([1, 0]);
});

describe("splitPassages", () => {
  const text = Array.from({ length: 100 }, (_, i) => `Sentence number ${i} is here.`).join(" ");

  it("ends passages at sentences, overlaps them and loses nothing", () => {
    const passages = splitPassages(text);
    expect(passages.length).toBeGreaterThan(1);
    for (const passage of passages) expect(passage.length).toBeLessThanOrEqual(900);
    for (const passage of passages) expect(passage.endsWith(".")).toBe(true);
    for (let i = 0; i < 100; i++) expect(passages.join("\n")).toContain(`number ${i} is here.`);
    expect(passages[0]).toContain(passages[1].slice(0, 40));
  });

  it("splits text with no spaces", () => {
    expect(splitPassages("x".repeat(2000)).join("")).toHaveLength(2000);
  });
});

describe("indexFile", () => {
  it("numbers PDF pages and replaces the older passages", async () => {
    await indexFile("/k/School/a.pdf", ["One.", "Two."]);
    expect(insertedPassages().map((p: { page: number }) => p.page)).toEqual([1, 2]);
    expect(execute.mock.calls.map(([query]) => query.split(" ")[0])).toEqual(["INSERT", "DELETE", "INSERT"]);
  });

  it("indexes the name of a file with no text", async () => {
    await indexFile("/k/Misc/photo.png", [""]);
    expect(insertedPassages()).toEqual([{ page: null, content: "photo.png", embedding: [1, 0] }]);
  });

  it("saves nothing if a passage can't be prepared", async () => {
    generateEmbedding.mockResolvedValueOnce([1, 0]).mockRejectedValueOnce(new Error("offline"));
    await expect(indexFile("/k/a.pdf", ["One.", "Two."])).rejects.toThrow("offline");
    expect(execute).not.toHaveBeenCalled();
  });

  it("indexes older files from their saved text, without page numbers", async () => {
    select.mockResolvedValue([{ id: 3, filename: "old.pdf", content: "Saved text." }]);
    await indexOldFiles();
    expect(insertedPassages()).toEqual([{ page: null, content: "Saved text.", embedding: [1, 0] }]);
  });
});

describe("searchPassages", () => {
  it("returns close passages only, best first", async () => {
    select.mockResolvedValue(
      [
        ["near", "[0.5,0]"],
        ["far", "[0.1,1]"],
        ["best", "[0.9,0]"],
      ].map(([content, embedding]) => ({ content, embedding })),
    );
    expect(await searchPassages("q", 5)).toEqual([{ content: "best" }, { content: "near" }]);
  });
});

it("names the folder inside the Kendall folder", () => {
  expect(folderOf("/k/School/a.pdf", "/k")).toBe("School");
  expect(folderOf("/k/Projects/Thesis/a.pdf", "/k")).toBe("Projects/Thesis");
  expect(folderOf("/elsewhere/Old/a.pdf", "/k")).toBe("Old");
});
