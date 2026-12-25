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

  /** Passages with their similarity to any query. */
  const stored = (...passages: [filename: string, content: string, similarity: number][]) =>
    select.mockResolvedValue(
      passages.map(([filename, content, similarity]) => ({ filename, content, embedding: `[${similarity},0]` })),
    );
  const found = async (query: string) => (await searchPassages(query, 5)).map(({ filename }) => filename);

  it("lifts an exact number or name over a slightly closer meaning, matching whole words", async () => {
    stored(["a", "Invoice 1013 for Ama Osei.", 0.5], ["b", "Invoice 101 for Lena.", 0.4], ["c", "Other.", 0.3]);
    expect(await found("invoice 101")).toEqual(["b", "a", "c"]);
    expect(await found("Where is Osei's?")).toEqual(["a", "b", "c"]);
  });

  it("matches words in the file name, however its accents are stored", async () => {
    stored(["a.pdf", "Usage.", 0.4], ["hydro-bill-novembre-re\u0301gie.pdf", "Usage.", 0.3]);
    expect(await found("RÉGIE")).toEqual(["hydro-bill-novembre-re\u0301gie.pdf", "a.pdf"]);
    expect(await found("hydro-bill-novembre.pdf")).toEqual(["hydro-bill-novembre-re\u0301gie.pdf", "a.pdf"]);
  });

  it("counts a rare word for more than a common one", async () => {
    stored(["a", "rent", 0.4], ["b", "rent", 0.4], ["c", "Juniper", 0.4]);
    expect(await found("rent Juniper")).toEqual(["c", "a", "b"]);
  });

  it("leaves the order by meaning alone for empty queries and common words", async () => {
    stored(["a", "Nothing here.", 0.4], ["b", "What is the (total)?", 0.3], ["c", "What is it?", 0.2]);
    for (const query of ["", "what is the", "?! (.*) [$"]) expect(await found(query)).toEqual(["a", "b"]);
  });

  it("finds nothing when neither meaning nor wording is close", async () => {
    stored(["a", "The total is here.", 0.1], ["b", "Unrelated.", 0.2]);
    expect(await found("total for Zebediah's passport")).toEqual([]);
  });
});

it("names the folder inside the Kendall folder", () => {
  expect(folderOf("/k/School/a.pdf", "/k")).toBe("School");
  expect(folderOf("/k/Projects/Thesis/a.pdf", "/k")).toBe("Projects/Thesis");
  expect(folderOf("/elsewhere/Old/a.pdf", "/k")).toBe("Old");
});
