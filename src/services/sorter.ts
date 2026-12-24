import type { DumpFile } from "../hooks/useFiling";
import { describeDay, isToday } from "../lib/dates";
import { describeError, describeFileError } from "../lib/errors";
import { RESERVED_FOLDERS } from "../lib/names";
import type { Answer } from "./categorize";
import { RateLimitError } from "./llm/types";

const SUPPORTED_EXTENSIONS = ["txt", "md", "docx", "pdf", "png", "jpg", "jpeg"];
const UNFINISHED_EXTENSIONS = ["crdownload", "download", "part", "tmp"];
const MAX_BATCH = 20;
const CHECK_DELAY = 2_000;
const RETRY_DELAY = 120_000;

export interface FileState {
  size: number;
  mtime: number | null;
  isDirectory: boolean;
}

/** A file the person moved back to Dump with Undo. */
export interface UndoneFile {
  name: string;
  createdAt: Date;
}

export interface SorterView {
  needsChoice: DumpFile[];
  inProgress: DumpFile[];
  waiting: DumpFile[];
  failed: DumpFile[];
  /** Set while files wait for the AI to work again. */
  aiProblem?: { error: unknown; retryAt: number };
  /** Set if Dump couldn't be checked. */
  dumpProblem?: string;
  /** Names of files that were filed but can't be searched yet. */
  unindexed: string[];
}

export interface SorterDeps {
  listDump(): Promise<string[]>;
  listFolders(): Promise<string[]>;
  /** Returns null if the file is gone. */
  stat(path: string): Promise<FileState | null>;
  read(path: string, onPage: (page: number, total: number) => void): Promise<string[]>;
  /** False while filing is paused or no AI is chosen. */
  canSort(): Promise<boolean>;
  alwaysAsk(): Promise<boolean>;
  /** Answers in the same order as `files`. Throws if the AI can't be used. */
  classify(files: { fileName: string; text: string }[], folders: string[]): Promise<(Answer | undefined)[]>;
  /** Returns the new path. */
  move(path: string, folder: string): Promise<string>;
  record(path: string, folder: string, kind: string): Promise<void>;
  index(path: string, pages: string[]): Promise<void>;
  listUndone(): Promise<UndoneFile[]>;
  /** Stops holding an undone file that is no longer in Dump. */
  forgetUndone(name: string): Promise<void>;
  show(view: SorterView): void;
}

interface Entry {
  list: "needsChoice" | "inProgress" | "waiting" | "failed";
  /** The file stays as it is until this changes. */
  version: string;
  row: DumpFile;
  pages: string[];
  kind: string;
}

interface ReadFile {
  path: string;
  name: string;
  version: string;
  pages: string[];
}

const nameOf = (path: string) => path.split("/").pop() ?? "";
const extensionOf = (name: string) => (name.includes(".") ? name.split(".").pop()!.toLowerCase() : "");
const versionOf = (state: FileState) => (state.isDirectory ? "folder" : `${state.size}:${state.mtime}`);

function isIgnored(name: string): boolean {
  return name.startsWith(".") || UNFINISHED_EXTENSIONS.includes(extensionOf(name));
}

function describeReadError(err: unknown): string {
  if (err instanceof Error && err.name === "PasswordException") return "This PDF is locked with a password";
  const reason = describeFileError(err);
  return reason.includes("permission") ? reason : "Kendall couldn't open this file. It may be damaged.";
}

export function createSorter(deps: SorterDeps) {
  const lastSeen = new Map<string, string>();
  const addedAt = new Map<string, Date>();
  const entries = new Map<string, Entry>();
  const moving = new Set<string>();
  const unindexed = new Map<string, string[]>();
  /** Moves and indexing on their way. */
  const working = new Set<Promise<void>>();
  let paused = false;
  let aiProblem: SorterView["aiProblem"];
  let dumpProblem: string | undefined;

  let checkTimer: ReturnType<typeof setTimeout> | undefined;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  let isChecking = false;
  let checkAgain = false;
  let retryAfterCheck = false;
  let stopped = false;

  function show() {
    if (stopped) return;
    const rows = (list: Entry["list"]) => [...entries.values()].filter((e) => e.list === list).map((e) => e.row);
    deps.show({
      needsChoice: rows("needsChoice"),
      inProgress: rows("inProgress"),
      waiting: rows("waiting"),
      failed: rows("failed"),
      aiProblem,
      dumpProblem,
      unindexed: [...unindexed.keys()].map(nameOf),
    });
  }

  function put(
    list: Entry["list"],
    { path, name, version, pages = [] }: Omit<ReadFile, "pages"> & { pages?: string[] },
    row: Omit<DumpFile, "path" | "name">,
    kind = "",
  ) {
    entries.set(path, { list, version, pages, kind, row: { path, name, ...row } });
    show();
  }

  function remove(path: string) {
    if (entries.delete(path)) show();
  }

  function fail(file: Omit<ReadFile, "pages"> & { pages?: string[] }, detail: string, canRetry: boolean) {
    put("failed", file, { detail, canRetry });
  }

  function wait(file: ReadFile) {
    const added = addedAt.get(file.path) ?? new Date();
    put("waiting", file, { detail: `Added ${describeDay(added)}` });
  }

  function check() {
    checkAgain = true;
    if (stopped || isChecking || checkTimer) return;
    checkTimer = setTimeout(runCheck, CHECK_DELAY);
  }

  async function runCheck() {
    checkTimer = undefined;
    checkAgain = false;
    isChecking = true;
    try {
      await sortDump();
      dumpProblem = undefined;
    } catch (err) {
      dumpProblem = describeFileError(err);
      retryLater(RETRY_DELAY);
    }
    isChecking = false;
    if (![...entries.values()].some((e) => e.list === "waiting")) aiProblem = undefined;
    show();
    if (retryAfterCheck) retry();
    else if (checkAgain) check();
  }

  /** Tries one failed file again, or everything that is waiting. */
  function retry(path?: string) {
    if (path) {
      entries.delete(path);
      show();
    } else {
      retryAfterCheck = isChecking;
      for (const entry of entries.values()) if (entry.list === "waiting") entry.version = "";
      track(retryIndexing());
    }
    check();
  }

  function retryLater(delay: number) {
    clearTimeout(retryTimer);
    if (!stopped) retryTimer = setTimeout(retry, delay);
  }

  async function retryIndexing() {
    for (const [path, pages] of [...unindexed]) await index(path, pages);
  }

  async function sortDump() {
    // Listed before Dump, so a file undone meanwhile can't look like one that has left Dump.
    const undone = await deps.listUndone();
    const paths = await deps.listDump();
    for (const path of new Set([...entries.keys(), ...lastSeen.keys()])) {
      if (paths.includes(path)) continue;
      lastSeen.delete(path);
      addedAt.delete(path);
      entries.delete(path);
    }
    const names = paths.map(nameOf);
    for (const { name } of undone) if (!names.includes(name)) await deps.forgetUndone(name);

    const files: ReadFile[] = [];
    for (const path of paths) {
      if (stopped) return;
      if (files.length === MAX_BATCH) {
        checkAgain = true;
        break;
      }
      const file = await readIfReady(path, undone);
      if (file) files.push(file);
    }
    if (files.length > 0 && !stopped) await sortFiles(files);
  }

  async function readIfReady(path: string, undone: UndoneFile[]): Promise<ReadFile | null> {
    const file = { path, name: nameOf(path), version: "" };
    if (isIgnored(file.name) || moving.has(path)) return null;

    try {
      const state = await deps.stat(path);
      if (!state) return null;
      file.version = versionOf(state);

      const held = undone.find((u) => u.name === file.name);
      if (held) {
        // Today's are listed under "Filed today", with Redo.
        if (isToday(held.createdAt)) remove(path);
        else put("needsChoice", file, { detail: "You moved this back to Dump" });
        return null;
      }
      if (entries.get(path)?.version === file.version && entries.get(path)!.list !== "inProgress") return null;

      if (!addedAt.has(path)) addedAt.set(path, new Date());
      if (lastSeen.get(path) !== file.version) {
        lastSeen.set(path, file.version);
        put("inProgress", file, { detail: "Copying", status: "Waiting for copy to finish" });
        checkAgain = true;
        return null;
      }

      if (state.isDirectory) put("failed", file, { detail: "Kendall doesn't file folders", isFolder: true });
      else if (!SUPPORTED_EXTENSIONS.includes(extensionOf(file.name)))
        fail(file, "Kendall can't read this type of file", false);
      else if (state.size === 0) fail(file, "This file is empty", false);
      else if (!(await deps.canSort())) wait({ ...file, pages: [] });
      else {
        const reading = (detail: string) => put("inProgress", file, { detail, status: "Reading" });
        reading("Reading");
        const pages = await deps.read(path, (page, total) => reading(`Reading page ${page} of ${total}`));
        put("inProgress", { ...file, pages }, { detail: "Read", status: "Choosing a folder" });
        return { ...file, pages };
      }
    } catch (err) {
      fail(file, describeReadError(err), true);
    }
    return null;
  }

  async function sortFiles(files: ReadFile[]) {
    let folders: string[];
    let answers: (Answer | undefined)[];
    try {
      folders = (await deps.listFolders()).filter((folder) => !RESERVED_FOLDERS.includes(folder));
      if (stopped) return;
      answers = await deps.classify(
        files.map(({ name, pages }) => ({ fileName: name, text: pages.join("\n") })),
        folders,
      );
      aiProblem = undefined;
    } catch (err) {
      const delay = (err instanceof RateLimitError && err.waitMs) || RETRY_DELAY;
      aiProblem = { error: err, retryAt: Date.now() + delay };
      files.forEach(wait);
      retryLater(delay);
      return;
    }

    for (const [i, file] of files.entries()) {
      if (stopped) return;
      await decide(file, answers[i]);
    }
  }

  async function decide(file: ReadFile, answer: Answer | undefined) {
    try {
      const state = await deps.stat(file.path);
      const canSort = await deps.canSort();
      const alwaysAsk = await deps.alwaysAsk();
      if (stopped || moving.has(file.path)) return;
      const changedSinceRead = !state || versionOf(state) !== file.version;
      if (changedSinceRead) {
        checkAgain = true;
        return;
      }
      // `paused` is checked here, with no await before the move, so `pause` can't miss one.
      if (!canSort || paused) wait(file);
      else if (!answer?.folder || !answer.sure || alwaysAsk) {
        const reason = answer?.sure && alwaysAsk ? answer.kind : answer?.reason;
        const detail = reason || "Kendall isn't sure which folder fits";
        put("needsChoice", file, { detail }, answer?.kind);
      } else await track(moveFile(file.path, answer.folder, answer.kind, file.pages));
    } catch (err) {
      fail(file, `Kendall couldn't move it. ${describeFileError(err)}`, true);
    }
  }

  function track(work: Promise<void>): Promise<void> {
    const done = () => void working.delete(work);
    working.add(work);
    work.then(done, done);
    return work;
  }

  /** Resolves once nothing is being moved or saved. No more moves start until `resume`. */
  async function pause() {
    paused = true;
    await Promise.allSettled([...working]);
  }

  function resume() {
    paused = false;
    retry();
  }

  /** `moving` is claimed before the first await, so a file is never moved twice. */
  async function moveFile(path: string, folder: string, kind: string, pages: string[]) {
    moving.add(path);
    let newPath: string;
    try {
      newPath = await deps.move(path, folder);
    } finally {
      moving.delete(path);
    }
    lastSeen.delete(path);
    addedAt.delete(path);
    remove(path);
    await deps.record(newPath, folder, kind);
    await index(newPath, pages);
  }

  async function index(path: string, pages: string[]) {
    try {
      await deps.index(path, pages);
      unindexed.delete(path);
    } catch (err) {
      console.error("Failed to index a filed file:", describeError(err));
      unindexed.set(path, pages);
    }
    show();
  }

  /** Files one the person chose a folder for. */
  async function fileInto(path: string, folder: string) {
    const entry = entries.get(path);
    if (!entry || moving.has(path)) return;
    try {
      await track(moveFile(path, folder, entry.kind, entry.pages));
    } catch (err) {
      fail(
        { path, name: entry.row.name, version: entry.version },
        `Kendall couldn't move it. ${describeFileError(err)}`,
        true,
      );
    }
    check();
  }

  function stop() {
    stopped = true;
    clearTimeout(checkTimer);
    clearTimeout(retryTimer);
  }

  return { check, retry, fileInto, pause, resume, stop };
}
