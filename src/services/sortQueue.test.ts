import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSortQueue, toDumpPath, type FileState, type SortDeps, type SortEvent } from "./sortQueue";

const MISSING = "failed to get metadata: No such file or directory (os error 2)";

function setup(names: string[], overrides: Partial<SortDeps> = {}) {
  const dump = new Map<string, FileState>();
  const put = (name: string, state: Partial<FileState> = {}) =>
    dump.set(`/k/Dump/${name}`, { size: 10, mtime: 1, isDirectory: false, ...state });
  names.forEach((n) => put(n));

  const events: SortEvent[] = [];
  const deps = {
    listDump: vi.fn(async () => [...dump.keys()]),
    listFolders: vi.fn(async () => ["Work", "Dump", "Projects", ".git"]),
    stat: vi.fn(async (path: string) => {
      const state = dump.get(path);
      if (!state) throw MISSING;
      return { ...state };
    }),
    readText: vi.fn(async (path: string) => `text of ${path}`),
    classify: vi.fn<SortDeps["classify"]>(async (files) => files.map(() => "Work")),
    move: vi.fn(async (path: string, folder: string) => {
      dump.delete(path);
      return `/k/${folder}/${path.split("/").pop()}`;
    }),
    index: vi.fn(async () => {}),
    log: (e: SortEvent) => void events.push(e),
  };
  const queue = createSortQueue({ ...deps, ...overrides });
  const messages = () => events.map((e) => e.message);
  return { queue, deps, dump, put, events, messages };
}

const settle = () => vi.advanceTimersByTimeAsync(20_000);

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe("sort queue", () => {
  it("moves, then indexes under the returned path and name when the name clashes", async () => {
    const { queue, deps, messages } = setup(["a.txt"], { move: async () => "/k/Work/a (2).txt" });
    await queue.scan();
    await settle();
    expect(deps.index).toHaveBeenCalledWith("/k/Work/a (2).txt", "a (2).txt", "text of /k/Dump/a.txt");
    expect(messages()).toContain("Moved a.txt to /Work as a (2).txt");
  });

  it("keeps going when one file can't be read and another can't be moved", async () => {
    const t = setup(["bad.pdf", "stuck.txt", "ok.txt"]);
    t.deps.readText.mockImplementation(async (path) => {
      if (path.includes("bad")) throw "Permission denied (os error 13)";
      return "text";
    });
    const move = t.deps.move.getMockImplementation()!;
    t.deps.move.mockImplementation(async (path, folder) => {
      if (path.includes("stuck")) throw "disk is full";
      return move(path, folder);
    });
    await t.queue.scan();
    await settle();
    expect([...t.dump.keys()]).toEqual(["/k/Dump/bad.pdf", "/k/Dump/stuck.txt"]);
    expect(t.messages()).toContain(
      "bad.pdf stays in Dump: it couldn't be read. Kendall doesn't have permission to use it.",
    );
    expect(t.messages()).toContain("stuck.txt stays in Dump: it couldn't be moved. disk is full");
    expect(t.messages()).toContain("Indexed ok.txt");
  });

  it("logs an indexing failure after the move and still handles the next file", async () => {
    const t = setup(["a.txt", "b.txt"]);
    t.deps.index.mockRejectedValueOnce(new Error("model offline"));
    await t.queue.scan();
    await settle();
    expect(t.events.filter((e) => e.kind === "failed")).toHaveLength(1);
    expect(t.messages()).toContain("Indexed b.txt");
  });

  it("leaves files in Dump and says why when the AI is unavailable", async () => {
    const t = setup(["a.txt", "b.txt"]);
    t.deps.classify.mockRejectedValue(new Error("No AI key is set up."));
    await t.queue.scan();
    await settle();
    expect(t.deps.move).not.toHaveBeenCalled();
    expect(t.messages()).toContain("a.txt stays in Dump: the AI couldn't sort it. No AI key is set up.");
    expect(t.messages()).toContain("b.txt stays in Dump: the AI couldn't sort it. No AI key is set up.");
  });

  it("tries again after an AI problem without repeating itself in the log", async () => {
    const t = setup(["a.txt"]);
    const sort = t.deps.classify.getMockImplementation()!;
    t.deps.classify.mockRejectedValue(new Error("offline"));
    await t.queue.scan();
    await settle();
    const logged = t.messages().length;
    await vi.advanceTimersByTimeAsync(300_000);
    expect(t.deps.classify.mock.calls.length).toBeGreaterThan(2);
    expect(t.messages()).toHaveLength(logged);

    t.deps.classify.mockImplementation(sort);
    t.queue.retry();
    await settle();
    expect(t.messages()).toContain("Moved a.txt to /Work");
    const calls = t.deps.classify.mock.calls.length;
    await vi.advanceTimersByTimeAsync(300_000);
    expect(t.deps.classify).toHaveBeenCalledTimes(calls);
  });

  it("sends invented and reserved folders to Misc, and leaves files the AI skipped", async () => {
    const t = setup(["a.txt", "b.txt", "c.txt", "d.txt"]);
    t.deps.classify.mockResolvedValue(["Invented", "Projects", " work ", undefined]);
    await t.queue.scan();
    await settle();
    expect(t.deps.classify.mock.calls[0][1]).toEqual(["Work"]);
    expect(t.deps.move.mock.calls).toEqual([
      ["/k/Dump/a.txt", "Misc"],
      ["/k/Dump/b.txt", "Misc"],
      ["/k/Dump/c.txt", "Work"],
    ]);
    expect(t.messages()).toContain("d.txt stays in Dump: the AI gave no answer for it.");
  });

  it("reads folders again for every batch", async () => {
    const t = setup(["a.txt"]);
    await t.queue.scan();
    await settle();
    t.deps.listFolders.mockResolvedValue(["Recipes"]);
    t.deps.classify.mockResolvedValue(["Recipes"]);
    t.put("b.txt");
    t.queue.add("/k/Dump/b.txt");
    await settle();
    expect(t.deps.move).toHaveBeenLastCalledWith("/k/Dump/b.txt", "Recipes");
  });

  it("waits for a file that is still being copied", async () => {
    const t = setup(["big.pdf"]);
    t.queue.add("/k/Dump/big.pdf");
    for (let i = 2; i < 12; i++) {
      await vi.advanceTimersByTimeAsync(1000);
      t.put("big.pdf", { size: i * 100 });
    }
    expect(t.deps.readText).not.toHaveBeenCalled();
    await settle();
    expect(t.deps.readText).toHaveBeenCalledTimes(1);
    expect(t.deps.move).toHaveBeenCalledTimes(1);
  });

  it("reads a file again if it changes while the AI is deciding", async () => {
    const t = setup(["a.txt"]);
    t.deps.classify.mockImplementationOnce(async () => {
      t.put("a.txt", { size: 99, mtime: 2 });
      return ["Work"];
    });
    await t.queue.scan();
    await settle();
    expect(t.deps.readText).toHaveBeenCalledTimes(2);
    expect(t.deps.move).toHaveBeenCalledTimes(1);
  });

  it("processes a file once when the scan and the watcher both report it", async () => {
    const t = setup(["caf\u00e9.txt"]);
    t.queue.add("/k/Dump/cafe\u0301.txt".normalize("NFC"));
    await t.queue.scan();
    t.queue.add("/k/Dump/cafe\u0301.txt");
    await vi.advanceTimersByTimeAsync(2500);
    t.queue.add("/k/Dump/caf\u00e9.txt");
    await settle();
    t.queue.add("/k/Dump/caf\u00e9.txt");
    await settle();
    expect(t.deps.readText).toHaveBeenCalledTimes(1);
    expect(t.deps.move).toHaveBeenCalledTimes(1);
    expect(t.events.filter((e) => e.kind === "detected")).toHaveLength(1);
  });

  it("ignores hidden and partial files, then picks up the finished download", async () => {
    const t = setup([".DS_Store", "a.pdf.crdownload", "b.PART", "c.tmp", "d.download"]);
    await t.queue.scan();
    await settle();
    expect(t.events).toEqual([]);
    t.dump.delete("/k/Dump/a.pdf.crdownload");
    t.put("a.pdf");
    t.queue.add("/k/Dump/a.pdf.crdownload");
    t.queue.add("/k/Dump/a.pdf");
    await settle();
    expect(t.messages()).toContain("Moved a.pdf to /Work");
  });

  it("leaves unsupported, empty and folder entries in Dump, logging each once", async () => {
    const t = setup(["movie.mp4"]);
    t.put("empty.txt", { size: 0 });
    t.put("Photos", { isDirectory: true });
    await t.queue.scan();
    await settle();
    await t.queue.scan();
    await settle();
    expect(t.deps.classify).not.toHaveBeenCalled();
    expect(
      t.events
        .filter((e) => e.kind === "left")
        .map((e) => e.message)
        .sort(),
    ).toEqual([
      "Photos stays in Dump: folders aren't sorted.",
      "empty.txt stays in Dump: the file is empty.",
      "movie.mp4 stays in Dump: .mp4 files aren't supported yet.",
    ]);
  });

  it("splits a large scan into batches, and one failed batch doesn't affect the next", async () => {
    const t = setup(Array.from({ length: 25 }, (_, i) => `f${i}.txt`));
    t.deps.classify.mockRejectedValueOnce(new Error("rate limited"));
    await t.queue.scan();
    await settle();
    expect(t.deps.classify.mock.calls.map(([files]) => files.length)).toEqual([20, 5]);
    expect(t.deps.move).toHaveBeenCalledTimes(5);
  });

  it("does nothing more after stop", async () => {
    const t = setup(["a.txt"]);
    await t.queue.scan();
    await vi.advanceTimersByTimeAsync(3000);
    t.queue.stop();
    expect(vi.getTimerCount()).toBe(0);
    await settle();
    expect(t.deps.move).not.toHaveBeenCalled();
  });

  it("logs a scan that fails", async () => {
    const t = setup([], {
      listDump: async () => {
        throw "forbidden path: /k/Dump";
      },
    });
    await t.queue.scan();
    expect(t.messages()).toEqual(["Couldn't check Dump for files. Kendall doesn't have permission to use it."]);
  });
});

describe("toDumpPath", () => {
  it("accepts only direct children of Dump, including through a symlink", () => {
    expect(toDumpPath("/Users/m/k/Dump", "/private/x/k/Dump/a b.txt")).toBe("/Users/m/k/Dump/a b.txt");
    expect(toDumpPath("/k/Dump", "/k/Dump/Photos/a.jpg")).toBeNull();
    expect(toDumpPath("/k/Dump", "/k/Work/a.jpg")).toBeNull();
    expect(toDumpPath("/k/Dump", "/k/Dump")).toBeNull();
  });
});
