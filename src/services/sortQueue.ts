import { pickFolder, RESERVED_FOLDERS } from "../lib/names";
import { describeError, describeFileError, isMissingFileError } from "../lib/errors";
import { LLMError } from "./llm/types";

const SUPPORTED_EXTENSIONS = ["txt", "md", "docx", "pdf", "png", "jpg", "jpeg"];
const PARTIAL_EXTENSIONS = ["crdownload", "download", "part", "tmp"];

export interface FileState {
  size: number;
  mtime: number | null;
  isDirectory: boolean;
}

export interface SortEvent {
  kind: "detected" | "moved" | "indexed" | "left" | "failed";
  message: string;
  folder: string;
}

export interface SortDeps {
  listDump(): Promise<string[]>;
  listFolders(): Promise<string[]>;
  stat(path: string): Promise<FileState>;
  readText(path: string): Promise<string>;
  /** Answers in the same order as `files`. Throws if the AI can't be used. */
  classify(files: { fileName: string; text: string }[], folders: string[]): Promise<unknown[]>;
  /** Returns the new path. */
  move(path: string, folder: string): Promise<string>;
  index(path: string, fileName: string, text: string): Promise<void>;
  log(event: SortEvent): void;
  onMoved?(folder: string): void;
}

export interface SortOptions {
  pollMs?: number;
  /** How many checks in a row must see no change before a file is read. */
  stableChecks?: number;
  batchDelayMs?: number;
  maxBatch?: number;
  maxReads?: number;
  retryMs?: number;
}

export interface SortQueue {
  add(path: string): void;
  scan(): Promise<void>;
  retry(): void;
  stop(): void;
}

interface Item {
  path: string;
  key: string;
  name: string;
  signature: string;
  text: string;
}

const baseName = (path: string) => path.split(/[/\\]/).filter(Boolean).pop() ?? "";
const extension = (name: string) => (name.includes(".") ? name.split(".").pop()!.toLowerCase() : "");
const signatureOf = (s: FileState) => (s.isDirectory ? "folder" : `${s.size}:${s.mtime}`);

function isSortable(folder: string): boolean {
  const isReserved = RESERVED_FOLDERS.some((reserved) => reserved.toLowerCase() === folder.toLowerCase());
  return !isReserved && !folder.startsWith(".");
}

function isIgnored(name: string): boolean {
  return !name || name.startsWith(".") || PARTIAL_EXTENSIONS.includes(extension(name));
}

/**
 * Returns null if the path isn't directly inside Dump. Only names are compared, because the watcher
 * can report a different path for the same folder when there are symlinks.
 */
export function toDumpPath(dumpPath: string, eventPath: string): string | null {
  const parts = eventPath.split(/[/\\]/).filter(Boolean);
  const name = parts.pop();
  if (!name || parts.pop() !== baseName(dumpPath)) return null;
  return `${dumpPath.replace(/[/\\]+$/, "")}/${name}`;
}

export function createSortQueue(deps: SortDeps, options: SortOptions = {}): SortQueue {
  const {
    pollMs = 1000,
    stableChecks = 2,
    batchDelayMs = 3000,
    maxBatch = 20,
    maxReads = 3,
    retryMs = 120_000,
  } = options;

  let stopped = false;
  const timers = new Set<ReturnType<typeof setTimeout>>();
  let batchTimer: ReturnType<typeof setTimeout> | undefined;

  /** Files being handled now, and whether each one changed again meanwhile. */
  const inProgress = new Map<string, boolean>();
  /** Files left in Dump, by size and date, so they are only looked at again if they change. */
  const leftInDump = new Map<string, string>();
  /** Files waiting for the AI to work again. */
  const waitingForAI = new Map<string, { path: string; reason: string }>();
  let retryTimer: ReturnType<typeof setTimeout> | undefined;

  let ready: Item[] = [];
  let batches: Promise<void> = Promise.resolve();

  let reading = 0;
  const readers: (() => void)[] = [];

  function sleep(ms: number): Promise<void> {
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        timers.delete(timer);
        resolve();
      }, ms);
      timers.add(timer);
    });
  }

  async function readLimited(path: string): Promise<string> {
    if (reading >= maxReads) await new Promise<void>((resolve) => readers.push(resolve));
    else reading++;
    try {
      return stopped ? "" : await deps.readText(path);
    } finally {
      const next = readers.shift();
      if (next) next();
      else reading--;
    }
  }

  async function statOrNull(path: string): Promise<FileState | null> {
    try {
      return await deps.stat(path);
    } catch (err) {
      if (isMissingFileError(err)) return null;
      throw err;
    }
  }

  function add(path: string) {
    const name = baseName(path);
    if (stopped || isIgnored(name)) return;
    const key = path.normalize("NFC");
    if (inProgress.has(key)) {
      inProgress.set(key, true);
      return;
    }
    inProgress.set(key, false);
    const item: Item = { path, key, name, signature: "", text: "" };
    inspect(item).catch((err) => leave(item, describeFileError(err)));
  }

  function release(item: Item) {
    const changed = inProgress.get(item.key);
    inProgress.delete(item.key);
    if (changed) add(item.path);
  }

  function leave(item: Item, reason: string) {
    if (stopped) return;
    const signature = item.signature || `unreadable: ${reason}`;
    if (leftInDump.get(item.key) !== signature) {
      leftInDump.set(item.key, signature);
      deps.log({ kind: "left", message: `${item.name} stays in Dump: ${reason}`, folder: "Dump" });
    }
    release(item);
  }

  function leaveUntilAIWorks(item: Item, reason: string) {
    if (stopped) return;
    const alreadyLogged = waitingForAI.get(item.key)?.reason === reason;
    if (alreadyLogged) leftInDump.set(item.key, item.signature);
    waitingForAI.set(item.key, { path: item.path, reason });
    leave(item, reason);
  }

  function retry() {
    clearTimeout(retryTimer);
    if (stopped) return;
    for (const [key, { path }] of waitingForAI) {
      leftInDump.delete(key);
      add(path);
    }
  }

  function retryLater(err: unknown) {
    clearTimeout(retryTimer);
    const requestedWait = err instanceof LLMError ? (err.retryAfterMs ?? 0) : 0;
    retryTimer = setTimeout(retry, Math.max(retryMs, requestedWait));
  }

  function gone(item: Item, announced: boolean) {
    waitingForAI.delete(item.key);
    leftInDump.delete(item.key);
    if (announced) {
      deps.log({ kind: "left", message: `${item.name} is no longer in Dump`, folder: "Dump" });
    }
    release(item);
  }

  async function inspect(item: Item) {
    let state = await statOrNull(item.path);
    if (stopped) return;
    if (!state) return gone(item, false);
    item.signature = signatureOf(state);
    if (leftInDump.get(item.key) === item.signature) return release(item);
    if (state.isDirectory) return leave(item, "folders aren't sorted.");

    const ext = extension(item.name);
    const supported = SUPPORTED_EXTENSIONS.includes(ext);
    if (supported && !waitingForAI.has(item.key)) {
      deps.log({ kind: "detected", message: `Detected new file: ${item.name}`, folder: "Dump" });
    }

    for (let same = 0; same < stableChecks;) {
      await sleep(pollMs);
      state = await statOrNull(item.path);
      if (stopped) return;
      if (!state) return gone(item, supported);
      const signature = signatureOf(state);
      same = signature === item.signature ? same + 1 : 0;
      item.signature = signature;
    }

    if (!supported) {
      return leave(item, ext ? `.${ext} files aren't supported yet.` : "this type of file isn't supported yet.");
    }
    if (state.size === 0) return leave(item, "the file is empty.");

    try {
      item.text = await readLimited(item.path);
    } catch (err) {
      return leave(item, `it couldn't be read. ${describeFileError(err)}`);
    }
    if (stopped) return;
    ready.push(item);
    scheduleBatch();
  }

  function scheduleBatch() {
    clearTimeout(batchTimer);
    if (ready.length >= maxBatch) flush();
    else batchTimer = setTimeout(flush, batchDelayMs);
  }

  function flush() {
    const items = ready;
    ready = [];
    for (let i = 0; i < items.length; i += maxBatch) {
      const batch = items.slice(i, i + maxBatch);
      batches = batches.then(() => runBatch(batch));
    }
  }

  async function runBatch(items: Item[]) {
    if (stopped) return;
    let folders: string[];
    try {
      folders = (await deps.listFolders()).filter(isSortable);
    } catch (err) {
      const reason = `your folders couldn't be read. ${describeFileError(err)}`;
      items.forEach((item) => leave(item, reason));
      return;
    }
    if (stopped) return;

    let answers: unknown[];
    try {
      answers = await deps.classify(
        items.map((item) => ({ fileName: item.name, text: item.text })),
        folders,
      );
    } catch (err) {
      const reason = `the AI couldn't sort it. ${describeError(err)}`;
      items.forEach((item) => leaveUntilAIWorks(item, reason));
      retryLater(err);
      return;
    }

    for (let i = 0; i < items.length; i++) {
      if (stopped) return;
      if (answers[i] === undefined) {
        leave(items[i], "the AI gave no answer for it.");
        continue;
      }
      try {
        await place(items[i], pickFolder(answers[i], folders));
      } catch (err) {
        leave(items[i], `it couldn't be moved. ${describeFileError(err)}`);
      }
    }
  }

  async function place(item: Item, folder: string) {
    const state = await statOrNull(item.path);
    if (stopped) return;
    if (!state) return gone(item, true);
    const changedSinceRead = signatureOf(state) !== item.signature;
    if (changedSinceRead) {
      inProgress.set(item.key, true);
      return release(item);
    }

    const finalPath = await deps.move(item.path, folder);
    leftInDump.delete(item.key);
    waitingForAI.delete(item.key);
    release(item);

    const finalName = baseName(finalPath);
    const renamed = finalName.normalize("NFC") !== item.name.normalize("NFC");
    deps.log({
      kind: "moved",
      message: `Moved ${item.name} to /${folder}${renamed ? ` as ${finalName}` : ""}`,
      folder,
    });
    deps.onMoved?.(folder);

    try {
      await deps.index(finalPath, finalName, item.text);
      deps.log({ kind: "indexed", message: `Indexed ${finalName}`, folder });
    } catch (err) {
      deps.log({
        kind: "failed",
        message: `${finalName} was moved but couldn't be indexed, so chat can't find it. ${describeError(err)}`,
        folder,
      });
    }
  }

  return {
    add,
    retry,
    async scan() {
      try {
        const paths = await deps.listDump();
        paths.forEach(add);
      } catch (err) {
        if (stopped) return;
        deps.log({
          kind: "failed",
          message: `Couldn't check Dump for files. ${describeFileError(err)}`,
          folder: "Dump",
        });
      }
    },
    stop() {
      stopped = true;
      clearTimeout(batchTimer);
      clearTimeout(retryTimer);
      timers.forEach(clearTimeout);
      timers.clear();
      ready = [];
    },
  };
}
