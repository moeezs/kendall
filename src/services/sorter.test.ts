import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import type { Answer } from "./categorize";
import { RateLimitError } from "./llm/types";
import { createSorter, type FileState, type SorterDeps, type SorterView, type UndoneFile } from "./sorter";

const to = (folder: string, sure = true): Answer => ({ folder, sure, kind: "Note", reason: sure ? "" : "Two fit" });

function setup(names: string[]) {
  const dump = new Map<string, FileState>();
  const put = (name: string, state: Partial<FileState> = {}) =>
    dump.set(`/k/Dump/${name}`, { size: 10, mtime: 1, isDirectory: false, ...state });
  names.forEach((n) => put(n));

  let view: SorterView = { needsChoice: [], inProgress: [], waiting: [], failed: [], unindexed: [] };
  const undone: UndoneFile[] = [];
  const deps = {
    listDump: vi.fn(async () => [...dump.keys()]),
    listFolders: vi.fn(async () => ["Work", "Dump", "Projects"]),
    stat: vi.fn(async (path: string) => {
      const state = dump.get(path);
      return state ? { ...state } : null;
    }),
    read: vi.fn<SorterDeps["read"]>(async (path) => [`text of ${path}`]),
    canSort: vi.fn(async () => true),
    alwaysAsk: vi.fn(async () => false),
    classify: vi.fn<SorterDeps["classify"]>(async (files) => files.map(() => to("Work"))),
    move: vi.fn(async (path: string, folder: string) => {
      dump.delete(path);
      return `/k/${folder}/${path.split("/").pop()}`;
    }),
    record: vi.fn(async () => {}),
    index: vi.fn(async () => {}),
    listUndone: vi.fn(async () => [...undone]),
    forgetUndone: vi.fn(async () => {}),
    show: (next: SorterView) => void (view = next),
  };
  const sorter = createSorter(deps);
  const rows = (list: "needsChoice" | "inProgress" | "waiting" | "failed") =>
    view[list].map((file) => `${file.name}: ${file.detail}`);
  return { sorter, deps, dump, put, undone, rows, view: () => view };
}

const settle = () => vi.advanceTimersByTimeAsync(20_000);

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe("sorter", () => {
  it("moves, records, then indexes under the returned path when the name clashes", async () => {
    const t = setup(["a.txt"]);
    t.deps.move.mockResolvedValue("/k/Work/a (2).txt");
    t.sorter.check();
    await settle();
    expect(t.deps.record).toHaveBeenCalledWith("/k/Work/a (2).txt", "Work", "Note");
    expect(t.deps.index).toHaveBeenCalledWith("/k/Work/a (2).txt", ["text of /k/Dump/a.txt"]);
  });

  it("shows each stage of a file", async () => {
    const t = setup(["a.pdf"]);
    const seen: string[] = [];
    const note = () => t.view().inProgress.forEach((f) => seen.push(`${f.detail}/${f.status}`));
    t.deps.read.mockImplementation(async (_, onPage) => {
      note();
      onPage(4, 12);
      note();
      return ["text"];
    });
    t.deps.classify.mockImplementation(async () => (note(), [to("Work")]));
    t.sorter.check();
    await vi.advanceTimersByTimeAsync(2_000);
    note();
    await settle();
    expect(seen).toEqual([
      "Copying/Waiting for copy to finish",
      "Reading/Reading",
      "Reading page 4 of 12/Reading",
      "Read/Choosing a folder",
    ]);
  });

  it("keeps going when single files can't be opened, read or moved", async () => {
    const t = setup(["link.txt", "bad.pdf", "locked.pdf", "stuck.txt", "ok.txt"]);
    const failFor = (name: string, action: Mock, error: unknown) => {
      const original = action.getMockImplementation()!;
      action.mockImplementation(async (path, ...rest) => {
        if (path.includes(name)) throw error;
        return original(path, ...rest);
      });
    };
    failFor("link", t.deps.stat, "forbidden path: /k/Dump/link.txt");
    failFor("bad", t.deps.read, "Invalid PDF structure");
    failFor("locked", t.deps.read, Object.assign(new Error("No password given"), { name: "PasswordException" }));
    failFor("stuck", t.deps.move, "disk is full");
    t.sorter.check();
    await settle();
    t.sorter.check();
    await settle();
    expect(t.rows("failed")).toEqual([
      "link.txt: Kendall doesn't have permission to use it.",
      "bad.pdf: Kendall couldn't open this file. It may be damaged.",
      "locked.pdf: This PDF is locked with a password",
      "stuck.txt: Kendall couldn't move it. disk is full",
    ]);
    expect(t.deps.index).toHaveBeenCalledTimes(1);
  });

  it("tries a failed file again only when asked", async () => {
    const t = setup(["a.txt"]);
    t.deps.read.mockRejectedValueOnce("nope");
    t.sorter.check();
    await vi.advanceTimersByTimeAsync(300_000);
    expect(t.deps.read).toHaveBeenCalledTimes(1);
    t.sorter.retry("/k/Dump/a.txt");
    await settle();
    expect(t.deps.move).toHaveBeenCalledTimes(1);
  });

  it("says which files can't be searched yet, and indexes them on retry", async () => {
    const t = setup(["a.txt", "b.txt"]);
    t.deps.index.mockRejectedValueOnce(new Error("model offline"));
    vi.spyOn(console, "error").mockImplementationOnce(() => {});
    t.sorter.check();
    await settle();
    expect(t.view().unindexed).toEqual(["a.txt"]);
    expect(t.deps.index).toHaveBeenCalledTimes(2);
    t.sorter.retry();
    await settle();
    expect(t.view().unindexed).toEqual([]);
  });

  it("tries again every two minutes after an AI problem", async () => {
    const t = setup(["a.txt"]);
    t.deps.classify.mockRejectedValue(new Error("offline"));
    t.sorter.check();
    await vi.advanceTimersByTimeAsync(300_000);
    expect(t.deps.classify).toHaveBeenCalledTimes(3);
    expect(t.rows("waiting")).toEqual(["a.txt: Added today"]);
    expect(t.view().aiProblem).toBeDefined();

    t.deps.classify.mockResolvedValue([to("Work")]);
    t.sorter.retry();
    await settle();
    expect(t.deps.move).toHaveBeenCalledTimes(1);
    expect(t.view().aiProblem).toBeUndefined();
    await vi.advanceTimersByTimeAsync(300_000);
    expect(t.deps.classify).toHaveBeenCalledTimes(4);
  });

  it("waits as long as a usage limit says", async () => {
    const t = setup(["a.txt"]);
    t.deps.classify.mockRejectedValueOnce(new RateLimitError("busy", 40_000));
    t.sorter.check();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(t.deps.classify).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(t.deps.move).toHaveBeenCalledTimes(1);
  });

  it("tries again at once if AI settings change while a request is failing", async () => {
    const t = setup(["a.txt"]);
    t.deps.classify.mockImplementationOnce(async () => {
      t.sorter.retry();
      throw new Error("offline");
    });
    t.sorter.check();
    await settle();
    expect(t.deps.move).toHaveBeenCalledTimes(1);
  });

  it("asks when the AI is unsure or gives no answer, and moves once chosen", async () => {
    const t = setup(["a.txt", "b.txt", "c.txt"]);
    t.deps.classify.mockResolvedValue([to("Work", false), undefined, to("Misc")]);
    t.sorter.check();
    await vi.advanceTimersByTimeAsync(300_000);
    expect(t.deps.classify.mock.calls[0][1]).toEqual(["Work"]);
    expect(t.deps.classify).toHaveBeenCalledTimes(1);
    expect(t.deps.move.mock.calls).toEqual([["/k/Dump/c.txt", "Misc"]]);
    expect(t.rows("needsChoice")).toEqual(["a.txt: Two fit", "b.txt: Kendall isn't sure which folder fits"]);

    await t.sorter.fileInto("/k/Dump/a.txt", "Work");
    expect(t.deps.record).toHaveBeenLastCalledWith("/k/Work/a.txt", "Work", "Note");
    expect(t.deps.index).toHaveBeenLastCalledWith("/k/Work/a.txt", ["text of /k/Dump/a.txt"]);
    expect(t.rows("needsChoice")).toHaveLength(1);
  });

  it("asks before every move when told to", async () => {
    const t = setup(["a.txt"]);
    t.deps.alwaysAsk.mockResolvedValue(true);
    t.sorter.check();
    await settle();
    expect(t.deps.move).not.toHaveBeenCalled();
    expect(t.rows("needsChoice")).toEqual(["a.txt: Note"]);
  });

  it("never moves a file twice when it is chosen during a check", async () => {
    const t = setup(["a.txt"]);
    t.deps.classify.mockResolvedValue([to("Work", false)]);
    t.sorter.check();
    await settle();
    t.put("b.txt");
    t.deps.classify.mockImplementationOnce(async () => {
      await t.sorter.fileInto("/k/Dump/a.txt", "Work");
      return [to("Work")];
    });
    t.sorter.check();
    const twice = [t.sorter.fileInto("/k/Dump/a.txt", "Work"), t.sorter.fileInto("/k/Dump/a.txt", "Work")];
    await Promise.all(twice);
    await settle();
    expect(t.deps.move.mock.calls.map(([path]) => path)).toEqual(["/k/Dump/a.txt", "/k/Dump/b.txt"]);
    expect(t.rows("failed")).toEqual([]);
  });

  it("leaves an undone file alone, and lets the name go once the file leaves Dump", async () => {
    const t = setup(["today.txt", "old.txt"]);
    t.undone.push(
      { name: "today.txt", createdAt: new Date() },
      { name: "old.txt", createdAt: new Date(0) },
      { name: "gone.txt", createdAt: new Date() },
    );
    t.sorter.check();
    await vi.advanceTimersByTimeAsync(300_000);
    t.sorter.retry();
    await settle();
    expect(t.deps.read).not.toHaveBeenCalled();
    expect(t.rows("needsChoice")).toEqual(["old.txt: You moved this back to Dump"]);
    expect(t.rows("inProgress")).toEqual([]);
    expect(t.deps.forgetUndone).toHaveBeenCalledWith("gone.txt");
    expect(t.deps.forgetUndone).not.toHaveBeenCalledWith("today.txt");
  });

  it("leaves files waiting while paused, then files them", async () => {
    const t = setup(["a.txt"]);
    t.deps.canSort.mockResolvedValue(false);
    t.sorter.check();
    await vi.advanceTimersByTimeAsync(300_000);
    expect(t.deps.read).not.toHaveBeenCalled();
    expect(t.rows("waiting")).toEqual(["a.txt: Added today"]);
    t.deps.canSort.mockResolvedValue(true);
    t.sorter.retry();
    await settle();
    expect(t.deps.move).toHaveBeenCalledTimes(1);
  });

  it("doesn't move a file if filing is paused while the AI decides", async () => {
    const t = setup(["a.txt"]);
    t.deps.classify.mockImplementationOnce(async () => {
      t.deps.canSort.mockResolvedValue(false);
      return [to("Work")];
    });
    t.sorter.check();
    await settle();
    expect(t.deps.move).not.toHaveBeenCalled();
    expect(t.rows("waiting")).toHaveLength(1);
  });

  it("finishes the move on its way before pausing, and starts no more", async () => {
    const t = setup(["a.txt", "b.txt"]);
    let finish = () => {};
    t.deps.record.mockImplementationOnce(() => new Promise<void>((resolve) => (finish = resolve)));
    t.sorter.check();
    await settle();
    const paused = vi.fn();
    t.sorter.pause().then(paused);
    await settle();
    expect(paused).not.toHaveBeenCalled();
    finish();
    await settle();
    expect(paused).toHaveBeenCalled();
    expect(t.deps.index).toHaveBeenCalledTimes(1);
    expect(t.deps.move).toHaveBeenCalledTimes(1);
    t.sorter.resume();
    await settle();
    expect(t.deps.move).toHaveBeenCalledTimes(2);
  });

  it("waits for a file that is still being copied", async () => {
    const t = setup(["big.pdf"]);
    t.sorter.check();
    for (let i = 2; i < 12; i++) {
      await vi.advanceTimersByTimeAsync(1000);
      t.put("big.pdf", { size: i * 100 });
    }
    expect(t.deps.read).not.toHaveBeenCalled();
    await settle();
    expect(t.deps.read).toHaveBeenCalledTimes(1);
    expect(t.deps.move).toHaveBeenCalledTimes(1);
  });

  it("reads a file again if it changes while the AI is deciding", async () => {
    const t = setup(["a.txt"]);
    t.deps.classify.mockImplementationOnce(async () => {
      t.put("a.txt", { size: 99, mtime: 2 });
      return [to("Work")];
    });
    t.sorter.check();
    await settle();
    expect(t.deps.read).toHaveBeenCalledTimes(2);
    expect(t.deps.move).toHaveBeenCalledTimes(1);
  });

  it("processes a file once, and picks up another that arrives meanwhile", async () => {
    const t = setup(["a.txt"]);
    t.deps.classify.mockImplementationOnce(async () => {
      t.put("b.txt");
      t.sorter.check();
      t.sorter.check();
      return [to("Work")];
    });
    t.sorter.check();
    t.sorter.check();
    await settle();
    expect(t.deps.read).toHaveBeenCalledTimes(2);
    expect(t.deps.move.mock.calls.map(([path]) => path)).toEqual(["/k/Dump/a.txt", "/k/Dump/b.txt"]);
  });

  it("ignores hidden and partial files, then picks up the finished download", async () => {
    const t = setup([".DS_Store", "a.pdf.crdownload", "b.PART", "c.tmp", "d.download"]);
    t.sorter.check();
    await settle();
    expect(t.view().inProgress).toEqual([]);
    expect(t.view().failed).toEqual([]);
    t.dump.delete("/k/Dump/a.pdf.crdownload");
    t.put("a.pdf");
    t.sorter.check();
    await settle();
    expect(t.deps.move).toHaveBeenCalledWith("/k/Dump/a.pdf", "Work");
  });

  it("keeps unsupported, empty and folder entries in Dump, and forgets ones that are removed", async () => {
    const t = setup(["movie.mp4"]);
    t.put("empty.txt", { size: 0 });
    t.put("Photos", { isDirectory: true });
    t.sorter.check();
    await settle();
    expect(t.deps.classify).not.toHaveBeenCalled();
    expect(t.rows("failed")).toEqual([
      "movie.mp4: Kendall can't read this type of file",
      "empty.txt: This file is empty",
      "Photos: Kendall doesn't file folders",
    ]);
    t.dump.delete("/k/Dump/movie.mp4");
    t.sorter.check();
    await settle();
    expect(t.rows("failed")).toHaveLength(2);
  });

  it("splits a large scan into batches, and one failed batch doesn't affect the next", async () => {
    const t = setup(Array.from({ length: 25 }, (_, i) => `f${i}.txt`));
    t.deps.classify.mockRejectedValueOnce(new Error("rate limited"));
    t.sorter.check();
    await settle();
    expect(t.deps.classify.mock.calls.map(([files]) => files.length)).toEqual([20, 5]);
    expect(t.deps.move).toHaveBeenCalledTimes(5);
    await vi.advanceTimersByTimeAsync(200_000);
    expect(t.deps.move).toHaveBeenCalledTimes(25);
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
    expect(t.view().waiting).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("reports that Dump can't be checked, then recovers without a new file", async () => {
    const t = setup(["a.txt"]);
    t.deps.listDump.mockRejectedValueOnce("disk gone");
    t.sorter.check();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(t.view().dumpProblem).toBe("disk gone");
    await vi.advanceTimersByTimeAsync(200_000);
    expect(t.view().dumpProblem).toBeUndefined();
    expect(t.deps.move).toHaveBeenCalledTimes(1);
  });
});
