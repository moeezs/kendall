import { describeError, describeFileError } from "../lib/errors";
import { pickFolder, RESERVED_FOLDERS } from "../lib/names";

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

export interface SortEvent {
  kind: "detected" | "moved" | "indexed" | "left" | "failed";
  message: string;
  folder: string;
}

export interface SorterDeps {
  listDump(): Promise<string[]>;
  listFolders(): Promise<string[]>;
  /** Returns null if the file is gone. */
  stat(path: string): Promise<FileState | null>;
  readText(path: string): Promise<string>;
  /** Answers in the same order as `files`. Throws if the AI can't be used. */
  classify(files: { fileName: string; text: string }[], folders: string[]): Promise<unknown[]>;
  /** Returns the new path. */
  move(path: string, folder: string): Promise<string>;
  index(path: string, fileName: string, text: string): Promise<void>;
  log(event: SortEvent): void;
}

interface DumpFile {
  path: string;
  name: string;
  version: string;
  text: string;
}

const nameOf = (path: string) => path.split("/").pop() ?? "";
const extensionOf = (name: string) => (name.includes(".") ? name.split(".").pop()!.toLowerCase() : "");
const versionOf = (state: FileState) => (state.isDirectory ? "folder" : `${state.size}:${state.mtime}`);

function isIgnored(name: string): boolean {
  return name.startsWith(".") || UNFINISHED_EXTENSIONS.includes(extensionOf(name));
}

export function createSorter(deps: SorterDeps) {
  const lastSeen = new Map<string, string>();
  /** Files that stay in Dump until they change. */
  const skipped = new Map<string, string>();
  /** Skipped files that `retry` tries again, and why they were skipped. */
  const waiting = new Map<string, string>();

  let checkTimer: ReturnType<typeof setTimeout> | undefined;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  let isChecking = false;
  let checkAgain = false;
  let retryAfterCheck = false;
  let stopped = false;
  let lastFailure = "";

  function log(kind: SortEvent["kind"], message: string, folder = "Dump") {
    if (!stopped) deps.log({ kind, message, folder });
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
      lastFailure = "";
    } catch (err) {
      const failure = `Couldn't check Dump. ${describeFileError(err)}`;
      if (failure !== lastFailure) log("failed", failure);
      lastFailure = failure;
      retryLater();
    }
    isChecking = false;
    if (retryAfterCheck) retry();
    else if (checkAgain) check();
  }

  function retry() {
    retryAfterCheck = isChecking;
    waiting.forEach((_, path) => skipped.delete(path));
    check();
  }

  function retryLater() {
    clearTimeout(retryTimer);
    if (!stopped) retryTimer = setTimeout(retry, RETRY_DELAY);
  }

  function skip({ path, name, version }: DumpFile, reason: string) {
    skipped.set(path, version);
    waiting.delete(path);
    log("left", `${name} stays in Dump: ${reason}`);
  }

  function skipUntilRetry(files: DumpFile[], reason: string) {
    for (const file of files) {
      const alreadyLogged = waiting.get(file.path) === reason;
      if (alreadyLogged) skipped.set(file.path, file.version);
      else skip(file, reason);
      waiting.set(file.path, reason);
    }
    retryLater();
  }

  async function sortDump() {
    const files: DumpFile[] = [];
    for (const path of await deps.listDump()) {
      if (stopped) return;
      if (files.length === MAX_BATCH) {
        checkAgain = true;
        break;
      }
      const file = await readIfReady(path);
      if (file) files.push(file);
    }
    if (files.length > 0 && !stopped) await sortFiles(files);
  }

  async function readIfReady(path: string): Promise<DumpFile | null> {
    const file = { path, name: nameOf(path), version: "", text: "" };
    if (isIgnored(file.name)) return null;

    try {
      const state = await deps.stat(path);
      if (!state) return null;
      file.version = versionOf(state);
      if (skipped.get(path) === file.version) return null;

      const isStillChanging = lastSeen.get(path) !== file.version;
      if (isStillChanging) {
        if (!lastSeen.has(path)) log("detected", `Detected new file: ${file.name}`);
        lastSeen.set(path, file.version);
        checkAgain = true;
        return null;
      }

      if (state.isDirectory) skip(file, "folders aren't sorted.");
      else if (!SUPPORTED_EXTENSIONS.includes(extensionOf(file.name)))
        skip(file, "this type of file isn't supported yet.");
      else if (state.size === 0) skip(file, "the file is empty.");
      else return { ...file, text: await deps.readText(path) };
    } catch (err) {
      if (skipped.get(path) !== file.version) skip(file, `it couldn't be read. ${describeFileError(err)}`);
    }
    return null;
  }

  async function sortFiles(files: DumpFile[]) {
    let folders: string[];
    let answers: unknown[];
    try {
      folders = (await deps.listFolders()).filter((folder) => !RESERVED_FOLDERS.includes(folder));
      if (stopped) return;
      answers = await deps.classify(
        files.map(({ name, text }) => ({ fileName: name, text })),
        folders,
      );
    } catch (err) {
      skipUntilRetry(files, `it couldn't be sorted yet. ${describeFileError(err)}`);
      return;
    }

    for (const [i, file] of files.entries()) {
      if (stopped) return;
      if (answers[i] === undefined) skip(file, "the AI gave no answer for it.");
      else await moveFile(file, pickFolder(answers[i], folders));
    }
  }

  async function moveFile(file: DumpFile, folder: string) {
    let newPath: string;
    try {
      const state = await deps.stat(file.path);
      if (stopped) return;
      const changedSinceRead = !state || versionOf(state) !== file.version;
      if (changedSinceRead) {
        checkAgain = true;
        return;
      }
      newPath = await deps.move(file.path, folder);
    } catch (err) {
      skip(file, `it couldn't be moved. ${describeFileError(err)}`);
      return;
    }
    lastSeen.delete(file.path);
    waiting.delete(file.path);

    const newName = nameOf(newPath);
    const renamed = newName === file.name ? "" : ` as ${newName}`;
    log("moved", `Moved ${file.name} to /${folder}${renamed}`, folder);

    try {
      await deps.index(newPath, newName, file.text);
      log("indexed", `Indexed ${newName}`, folder);
    } catch (err) {
      const reason = describeError(err);
      log("failed", `${newName} was moved but couldn't be indexed, so chat can't find it. ${reason}`, folder);
    }
  }

  function stop() {
    stopped = true;
    clearTimeout(checkTimer);
    clearTimeout(retryTimer);
  }

  return { check, retry, stop };
}
