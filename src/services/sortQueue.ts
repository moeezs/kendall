import { pickFolder, RESERVED_FOLDERS } from "../lib/names";
import { describeError, describeFileError, isMissingFileError } from "../lib/errors";

/** Types that services/parser.ts can extract text from. */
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
  /** Full paths of everything directly inside Dump. */
  listDump(): Promise<string[]>;
  /** Names of the folders in the Kendall home, read from disk. */
  listFolders(): Promise<string[]>;
  stat(path: string): Promise<FileState>;
  readText(path: string): Promise<string>;
  /** Folder suggestions in the same order as `files`. Must throw if the AI can't be used. */
  classify(files: { fileName: string; text: string }[], folders: string[]): Promise<unknown[]>;
  /** Moves without overwriting and returns the final path. */
  move(path: string, folder: string): Promise<string>;
  /** Embeds and stores a file that has already been moved. */
  index(path: string, fileName: string, text: string): Promise<void>;
  log(event: SortEvent): void;
  onMoved?(folder: string): void;
}

export interface SortOptions {
  /** Time between checks that a file has stopped changing. */
  pollMs?: number;
  /** How many checks in a row must match before a file is read. */
  stableChecks?: number;
  /** Quiet time before a batch is sent to the AI. */
  batchDelayMs?: number;
  maxBatch?: number;
  maxReads?: number;
  /** How long to wait before trying again after an AI problem. */
  retryMs?: number;
}

export interface SortQueue {
  /** Reports that something at this path in Dump appeared, changed or went away. */
  add(path: string): void;
  /** Queues everything already in Dump. */
  scan(): Promise<void>;
  /** Tries files again that were left because the AI couldn't be used. */
  retry(): void;
  /** Cancels all waiting work. A file that is already being moved is still recorded. */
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

function isIgnored(name: string): boolean {
  return !name || name.startsWith(".") || PARTIAL_EXTENSIONS.includes(extension(name));
}

/**
 * Maps a path from a watch event to the matching path in Dump, or null if it isn't directly
 * inside Dump. Events can carry the resolved form of a symlinked path, so only names are compared.
 */
export function toDumpPath(dumpPath: string, eventPath: string): string | null {
  const parts = eventPath.split(/[/\\]/).filter(Boolean);
  const name = parts.pop();
  if (!name || parts.pop() !== baseName(dumpPath)) return null;
  return `${dumpPath.replace(/[/\\]+$/, "")}/${name}`;
}

export function createSortQueue(deps: SortDeps, options: SortOptions = {}): SortQueue {
  const { pollMs = 1000, stableChecks = 2, batchDelayMs = 3000, maxBatch = 20, maxReads = 3, retryMs = 120_000 } = options;

  let stopped = false;
  const timers = new Set<ReturnType<typeof setTimeout>>();
  let batchTimer: ReturnType<typeof setTimeout> | undefined;

  /** Files being handled now. The value is true if another event arrived meanwhile. */
  const active = new Map<string, boolean>();
  /** State of files deliberately left in Dump, so repeat events don't process them again. */
  const settled = new Map<string, string>();

  /** Files left because of the AI, with the reason that was logged. */
  const blocked = new Map<string, { path: string; reason: string }>();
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
      // Hand the slot straight to the next reader, or free it.
      const next = readers.shift();
      if (next) next();
      else reading--;
    }
  }

  /** Like deps.stat, but null when the file is gone. */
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
    // macOS treats Unicode variants of a name as the same file.
    const key = path.normalize("NFC");
    if (active.has(key)) {
      active.set(key, true);
      return;
    }
    active.set(key, false);
    const item: Item = { path, key, name, signature: "", text: "" };
    inspect(item).catch((err) => leave(item, describeFileError(err)));
  }

  function release(item: Item) {
    const changed = active.get(item.key);
    active.delete(item.key);
    if (changed) add(item.path);
  }

  function leave(item: Item, reason: string) {
    if (stopped) return;
    const signature = item.signature || `unreadable: ${reason}`;
    if (settled.get(item.key) !== signature) {
      settled.set(item.key, signature);
      deps.log({ kind: "left", message: `${item.name} stays in Dump: ${reason}`, folder: "Dump" });
    }
    release(item);
  }

  /** Leaves a file because of the AI. It is tried again later, and logged only when the reason is new. */
  function block(item: Item, reason: string) {
    if (stopped) return;
    if (blocked.get(item.key)?.reason === reason) settled.set(item.key, item.signature);
    blocked.set(item.key, { path: item.path, reason });
    leave(item, reason);
  }

  function retry() {
    clearTimeout(retryTimer);
    if (stopped) return;
    for (const [key, { path }] of blocked) {
      settled.delete(key);
      add(path);
    }
  }

  function gone(item: Item, announced: boolean) {
    blocked.delete(item.key);
    settled.delete(item.key);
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
    if (settled.get(item.key) === item.signature) return release(item);
    if (state.isDirectory) return leave(item, "folders aren't sorted.");

    const ext = extension(item.name);
    const supported = SUPPORTED_EXTENSIONS.includes(ext);
    if (supported && !blocked.has(item.key)) {
      deps.log({ kind: "detected", message: `Detected new file: ${item.name}`, folder: "Dump" });
    }

    for (let same = 0; same < stableChecks; ) {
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
    const leaveAll = (reason: string) => items.forEach((item) => leave(item, reason));

    let folders: string[];
    try {
      const reserved = RESERVED_FOLDERS.map((f) => f.toLowerCase());
      folders = (await deps.listFolders()).filter(
        (f) => !f.startsWith(".") && !reserved.includes(f.toLowerCase()),
      );
    } catch (err) {
      return leaveAll(`your folders couldn't be read. ${describeFileError(err)}`);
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
      items.forEach((item) => block(item, reason));
      clearTimeout(retryTimer);
      const wait = (err as { retryAfterMs?: number } | null)?.retryAfterMs ?? 0;
      retryTimer = setTimeout(retry, Math.max(retryMs, wait));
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
    if (signatureOf(state) !== item.signature) {
      // Changed since it was read, so start again with the new contents.
      active.set(item.key, true);
      return release(item);
    }

    const finalPath = await deps.move(item.path, folder);
    settled.delete(item.key);
    blocked.delete(item.key);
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
        deps.log({ kind: "failed", message: `Couldn't check Dump for files. ${describeFileError(err)}`, folder: "Dump" });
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
