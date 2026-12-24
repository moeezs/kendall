import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import { createSorter, type FileState, type SortEvent, type SorterDeps } from "./sorter";

function setup(names: string[]) {
  const dump = new Map<string, FileState>();
  const put = (name: string, state: Partial<FileState> = {}) =>
    dump.set(`/k/Dump/${name}`, { size: 10, mtime: 1, isDirectory: false, ...state });
  names.forEach((n) => put(n));

  const events: SortEvent[] = [];
  const deps = {
    listDump: vi.fn(async () => [...dump.keys()]),
    listFolders: vi.fn(async () => ["Work", "Dump", "Projects"]),
    stat: vi.fn(async (path: string) => {
      const state = dump.get(path);
      return state ? { ...state } : null;
    }),
    readText: vi.fn(async (path: string) => `text of ${path}`),
    classify: vi.fn<SorterDeps["classify"]>(async (files) => files.map(() => "Work")),
    move: vi.fn(async (path: string, folder: string) => {
      dump.delete(path);
      return `/k/${folder}/${path.split("/").pop()}`;
    }),
    index: vi.fn(async () => {}),
    log: (e: SortEvent) => void events.push(e),
  };
  const sorter = createSorter(deps);
  const messages = () => events.map((e) => e.message);
  return { sorter, deps, dump, put, events, messages };
}

const settle = () => vi.advanceTimersByTimeAsync(20_000);

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe("sorter", () => {
  it("moves, then indexes under the returned path and name when the name clashes", async () => {
    const { sorter, deps, messages } = setup(["a.txt"]);
    deps.move.mockResolvedValue("/k/Work/a (2).txt");
    sorter.check();
    await settle();
    expect(deps.index).toHaveBeenCalledWith("/k/Work/a (2).txt", "a (2).txt", "text of /k/Dump/a.txt");
    expect(messages()).toContain("Moved a.txt to /Work as a (2).txt");
  });

  it("keeps going when single files can't be opened, read or moved", async () => {
    const t = setup(["link.txt", "bad.pdf", "stuck.txt", "ok.txt"]);
    const failFor = (name: string, action: Mock, error: string) => {
      const original = action.getMockImplementation()!;
      action.mockImplementation(async (path, ...rest) => {
        if (path.includes(name)) throw error;
        return original(path, ...rest);
      });
    };
    failFor("link", t.deps.stat, "forbidden path: /k/Dump/link.txt");
    failFor("bad", t.deps.readText, "Permission denied (os error 13)");
    failFor("stuck", t.deps.move, "disk is full");
    t.sorter.check();
    await settle();
    t.sorter.check();
    await settle();
    expect(t.events.filter((e) => e.kind === "left").map((e) => e.message)).toEqual([
      "link.txt stays in Dump: it couldn't be read. Kendall doesn't have permission to use it.",
      "bad.pdf stays in Dump: it couldn't be read. Kendall doesn't have permission to use it.",
      "stuck.txt stays in Dump: it couldn't be moved. disk is full",
    ]);
    expect(t.messages()).toContain("Indexed ok.txt");
  });

  it("logs an indexing failure after the move and still handles the next file", async () => {
    const t = setup(["a.txt", "b.txt"]);
    t.deps.index.mockRejectedValueOnce(new Error("model offline"));
    t.sorter.check();
    await settle();
    expect(t.events.filter((e) => e.kind === "failed")).toHaveLength(1);
    expect(t.messages()).toContain("Indexed b.txt");
  });

  it("tries again after an AI problem without repeating itself in the log", async () => {
    const t = setup(["a.txt"]);
    t.deps.classify.mockRejectedValue(new Error("offline"));
    t.sorter.check();
    await vi.advanceTimersByTimeAsync(300_000);
    expect(t.deps.classify).toHaveBeenCalledTimes(3);
    expect(t.messages()).toEqual([
      "Detected new file: a.txt",
      "a.txt stays in Dump: it couldn't be sorted yet. offline",
    ]);

    t.deps.classify.mockResolvedValue(["Work"]);
    t.sorter.retry();
    await settle();
    expect(t.messages()).toContain("Moved a.txt to /Work");
    await vi.advanceTimersByTimeAsync(300_000);
    expect(t.deps.classify).toHaveBeenCalledTimes(4);
  });

  it("tries again at once if AI settings change while a request is failing", async () => {
    const t = setup(["a.txt"]);
    t.deps.classify.mockImplementationOnce(async () => {
      t.sorter.retry();
      throw new Error("offline");
    });
    t.sorter.check();
    await settle();
    expect(t.messages()).toContain("Moved a.txt to /Work");
  });

  it("stops retrying a file once the AI has given no answer for it", async () => {
    const t = setup(["a.txt"]);
    t.deps.classify.mockRejectedValueOnce(new Error("offline")).mockResolvedValue([undefined]);
    t.sorter.check();
    await vi.advanceTimersByTimeAsync(130_000);
    t.sorter.retry();
    await settle();
    expect(t.messages().filter((m) => m.includes("no answer"))).toHaveLength(1);
  });

  it("sends invented and reserved folders to Misc, and leaves files the AI skipped", async () => {
    const t = setup(["a.txt", "b.txt", "c.txt", "d.txt"]);
    t.deps.classify.mockResolvedValue(["Invented", "Projects", " work ", undefined]);
    t.sorter.check();
    await settle();
    expect(t.deps.classify.mock.calls[0][1]).toEqual(["Work"]);
    expect(t.deps.move.mock.calls).toEqual([
      ["/k/Dump/a.txt", "Misc"],
      ["/k/Dump/b.txt", "Misc"],
      ["/k/Dump/c.txt", "Work"],
    ]);
    expect(t.messages()).toContain("d.txt stays in Dump: the AI gave no answer for it.");
  });

  it("waits for a file that is still being copied", async () => {
    const t = setup(["big.pdf"]);
    t.sorter.check();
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
    t.sorter.check();
    await settle();
    expect(t.deps.readText).toHaveBeenCalledTimes(2);
    expect(t.deps.move).toHaveBeenCalledTimes(1);
  });

  it("processes a file once, and picks up another that arrives meanwhile", async () => {
    const t = setup(["a.txt"]);
    t.deps.classify.mockImplementationOnce(async () => {
      t.put("b.txt");
      t.sorter.check();
      t.sorter.check();
      return ["Work"];
    });
    t.sorter.check();
    t.sorter.check();
    await settle();
    expect(t.deps.readText).toHaveBeenCalledTimes(2);
    expect(t.deps.move.mock.calls.map(([path]) => path)).toEqual(["/k/Dump/a.txt", "/k/Dump/b.txt"]);
  });

  it("ignores hidden and partial files, then picks up the finished download", async () => {
    const t = setup([".DS_Store", "a.pdf.crdownload", "b.PART", "c.tmp", "d.download"]);
    t.sorter.check();
    await settle();
    expect(t.events).toEqual([]);
    t.dump.delete("/k/Dump/a.pdf.crdownload");
    t.put("a.pdf");
    t.sorter.check();
    t.sorter.check();
    await settle();
    expect(t.messages()).toContain("Moved a.pdf to /Work");
  });

  it("leaves unsupported, empty and folder entries in Dump, logging each once", async () => {
    const t = setup(["movie.mp4"]);
    t.put("empty.txt", { size: 0 });
    t.put("Photos", { isDirectory: true });
    t.sorter.check();
    await settle();
    t.put("Photos", { isDirectory: true, mtime: 2 });
    t.sorter.check();
    await settle();
    expect(t.deps.classify).not.toHaveBeenCalled();
    expect(t.events.filter((e) => e.kind === "left").map((e) => e.message)).toEqual([
      "movie.mp4 stays in Dump: this type of file isn't supported yet.",
      "empty.txt stays in Dump: the file is empty.",
      "Photos stays in Dump: folders aren't sorted.",
    ]);
  });

  it("splits a large scan into batches, and one failed batch doesn't affect the next", async () => {
    const t = setup(Array.from({ length: 25 }, (_, i) => `f${i}.txt`));
    t.deps.classify.mockRejectedValueOnce(new Error("rate limited"));
    t.sorter.check();
    await settle();
    expect(t.deps.classify.mock.calls.map(([files]) => files.length)).toEqual([20, 5]);
    expect(t.deps.move).toHaveBeenCalledTimes(5);
  });

  it("does nothing more after stop, even with a request on its way", async () => {
    const t = setup(["a.txt"]);
    t.deps.classify.mockImplementation(async () => {
      t.sorter.stop();
      throw new Error("offline");
    });
    t.sorter.check();
    await settle();
    expect(t.deps.classify).toHaveBeenCalledTimes(1);
    expect(t.messages()).toEqual(["Detected new file: a.txt"]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("logs a folder listing failure once, then recovers without a new file", async () => {
    const t = setup(Array.from({ length: 25 }, (_, i) => `f${i}.txt`));
    t.deps.listDump.mockRejectedValueOnce("disk gone").mockRejectedValueOnce("disk gone");
    t.deps.listFolders.mockRejectedValueOnce("no folders").mockRejectedValueOnce("no folders");
    t.sorter.check();
    await vi.advanceTimersByTimeAsync(500_000);
    expect(t.messages().filter((m) => m === "Couldn't check Dump. disk gone")).toHaveLength(1);
    expect(t.messages().filter((m) => m.includes("no folders"))).toHaveLength(25);
    expect(t.deps.move).toHaveBeenCalledTimes(25);
  });
});
