import { useEffect, useRef, useState } from "react";
import { join } from "@tauri-apps/api/path";
import { exists, readDir, stat, watch } from "@tauri-apps/plugin-fs";
import { count, isToday } from "../lib/dates";
import { describeFileError } from "../lib/errors";
import { copyIntoDump, moveIntoFolder, returnToDump } from "../lib/native";
import { ensureKendallDirs, getDumpPath, getKendallHome } from "../lib/paths";
import { categorizeFiles } from "../services/categorize";
import { canSort, forgetMissing, tellFiled, tellView } from "../services/filing";
import { indexFile, updateFilePath } from "../services/files";
import { getProvider, onAIChanged } from "../services/llm";
import { RateLimitError } from "../services/llm/types";
import { addMove, forgetUndone, listMoves, updateMove, type Move } from "../services/moves";
import { extractPages } from "../services/parser";
import { getSetting, setSetting } from "../services/settings";
import { createSorter, type FileState, type SorterView } from "../services/sorter";

export interface DumpFile {
  path: string;
  name: string;
  /** One line shown under the name. */
  detail: string;
  /** Shown on the right, such as "Reading". Only for files in progress. */
  status?: string;
  /** False if trying again can't help, such as an unsupported type. */
  canRetry?: boolean;
  /** A folder dropped into Dump, which can't be filed. */
  isFolder?: boolean;
}

/** Everything the screens need to show and control filing. */
export interface Filing {
  status: "starting" | "watching" | "paused" | "failed";
  /** Why filing is held up, such as a usage limit. */
  problem?: { title: string; detail: string; canRetry: boolean };
  folders: string[];
  needsChoice: DumpFile[];
  inProgress: DumpFile[];
  waiting: DumpFile[];
  failed: DumpFile[];
  filedToday: Move[];
  /** "always" asks before every move, "unsure" only when the AI isn't sure. */
  askBefore: "unsure" | "always";

  addFiles(paths: string[]): Promise<void>;
  fileInto(path: string, folder: string): Promise<void>;
  retry(path?: string): void;
  undo(move: Move): Promise<void>;
  redo(move: Move): Promise<void>;
  undoAll(): Promise<void>;
  setPaused(paused: boolean): Promise<void>;
  setAskBefore(value: "unsure" | "always"): Promise<void>;
  /** Call after folders change on disk. */
  refreshFolders(): Promise<void>;
}

type Problem = NonNullable<Filing["problem"]>;

const EMPTY_VIEW: SorterView = { needsChoice: [], inProgress: [], waiting: [], failed: [], unindexed: [] };

const nameOf = (path: string) => path.split("/").pop() ?? "";

async function listFolders(): Promise<string[]> {
  const entries = await readDir(await getKendallHome());
  return entries
    .filter((entry) => entry.isDirectory && !["Dump", "Projects"].includes(entry.name) && !entry.name.startsWith("."))
    .map((entry) => entry.name)
    .sort((a, b) => a.localeCompare(b));
}

async function listDump(): Promise<string[]> {
  const dumpPath = await getDumpPath();
  const entries = await readDir(dumpPath);
  const paths = await Promise.all(entries.map((entry) => join(dumpPath, entry.name)));
  forgetMissing(paths);
  return paths;
}

async function readFileState(path: string): Promise<FileState | null> {
  if (!(await exists(path))) return null;
  const { size, mtime, isDirectory } = await stat(path);
  return { size, mtime: mtime?.getTime() ?? null, isDirectory };
}

function describeWait(until: number): string {
  const seconds = Math.max(1, Math.ceil((until - Date.now()) / 1000));
  return seconds < 120 ? count(seconds, "second") : count(Math.ceil(seconds / 60), "minute");
}

function describeProblem(view: SorterView, label: string, paused: boolean): Problem | undefined {
  if (view.aiProblem && view.waiting.length > 0 && !paused) {
    const { error, retryAt } = view.aiProblem;
    const isBusy = error instanceof RateLimitError;
    const amount = view.waiting.length;
    const files = `${count(amount, "file")} ${amount === 1 ? "is" : "are"} waiting.`;
    const again = `Kendall will try again in ${describeWait(retryAt)}.`;
    return {
      title: isBusy ? `${label} is busy` : `Kendall couldn't use ${label}`,
      detail: [isBusy ? "" : (error as Error).message, files, again].filter(Boolean).join(" "),
      canRetry: true,
    };
  }
  if (view.dumpProblem) {
    return { title: "Kendall couldn't check Dump", detail: `${view.dumpProblem} It will try again.`, canRetry: true };
  }
  if (view.unindexed.length > 0) {
    return {
      title: `Chat can't find ${view.unindexed.join(", ")} yet`,
      detail: "Filing worked, but the text couldn't be saved for search.",
      canRetry: true,
    };
  }
}

/** Watches the Dump folder and files what arrives while `enabled`. */
export function useFiling(enabled: boolean): Filing {
  const [view, setView] = useState(EMPTY_VIEW);
  const [folders, setFolders] = useState<string[]>([]);
  const [home, setHome] = useState("");
  const [moves, setMoves] = useState<Move[]>([]);
  const [watching, setWatching] = useState<"starting" | "watching" | "failed">("starting");
  const [paused, setPausedState] = useState(false);
  const [askBefore, setAskBeforeState] = useState<Filing["askBefore"]>("unsure");
  const [providerLabel, setProviderLabel] = useState("the AI");
  const [notice, setNotice] = useState<Problem>();
  const [, setSecond] = useState(0);
  const sorter = useRef<ReturnType<typeof createSorter>>(null);
  const busyMoves = useRef(new Set<number>());

  function report(title: string, err: unknown) {
    console.error(title, err);
    setNotice({ title, detail: describeFileError(err), canRetry: false });
  }

  async function refreshMoves() {
    try {
      setMoves(await listMoves());
    } catch (err) {
      report("Kendall couldn't list what it filed", err);
    }
  }

  async function refreshFolders() {
    try {
      // A new home restarts the watcher below.
      setHome(await getKendallHome());
      setFolders(await listFolders());
    } catch (err) {
      report("Kendall couldn't read your folders", err);
    }
  }

  useEffect(() => {
    async function load() {
      setPausedState((await getSetting("filing.paused")) === "true");
      setAskBeforeState((await getSetting("filing.ask")) === "always" ? "always" : "unsure");
    }
    load().catch((err) => report("Kendall couldn't read your settings", err));
  }, []);

  useEffect(() => {
    if (!enabled) return;
    getKendallHome()
      .then(setHome)
      .catch((err) => report("Kendall couldn't find your folder", err));
  }, [enabled]);

  useEffect(() => {
    if (!enabled || !home) return;
    setView(EMPTY_VIEW);
    setWatching("starting");
    setNotice(undefined);

    let cancelled = false;
    let stopWatching: (() => void) | undefined;
    const current = createSorter({
      listDump,
      listFolders,
      stat: readFileState,
      read: extractPages,
      canSort,
      alwaysAsk: async () => (await getSetting("filing.ask")) === "always",
      classify: categorizeFiles,
      move: async (path, folder) => {
        const newPath = await moveIntoFolder(path, folder);
        tellFiled(path, newPath, folder);
        return newPath;
      },
      record: async (path, folder, kind) => {
        setNotice(undefined);
        try {
          await addMove({ name: nameOf(path), kind, folder, path });
        } catch (err) {
          report(`${nameOf(path)} is in ${folder}, but Kendall can't undo that move`, err);
        }
        await refreshMoves();
        await refreshFolders();
      },
      index: indexFile,
      listUndone: async () => (await listMoves()).filter((move) => move.undone && move.path),
      forgetUndone,
      show: (next) => {
        setView(next);
        tellView(next);
      },
    });
    sorter.current = current;

    const readProvider = () =>
      getProvider()
        .then((provider) => setProviderLabel(provider?.label ?? "the AI"))
        .catch((err) => console.error("Failed to read the AI settings:", err));
    readProvider();
    const stopListening = onAIChanged(() => {
      readProvider();
      current.retry();
    });

    async function watchDump() {
      await ensureKendallDirs();
      await refreshFolders();
      await refreshMoves();
      const dumpPath = await getDumpPath();
      if (cancelled) return;

      const unwatch = await watch(dumpPath, current.check);
      if (cancelled) return unwatch();

      stopWatching = unwatch;
      setWatching("watching");
    }

    async function start() {
      try {
        await watchDump();
      } catch (err) {
        console.error("Failed to start watching:", err);
        if (cancelled) return;
        setWatching("failed");
        setNotice({
          title: "Kendall can't watch Dump",
          detail: `${describeFileError(err)} Restart Kendall to file new files.`,
          canRetry: false,
        });
      }
      current.check();
    }
    start();

    return () => {
      cancelled = true;
      current.stop();
      stopListening();
      stopWatching?.();
    };
  }, [enabled, home]);

  const isCountingDown = view.aiProblem !== undefined;
  useEffect(() => {
    if (!isCountingDown) return;
    const timer = setInterval(() => setSecond((second) => second + 1), 1000);
    return () => clearInterval(timer);
  }, [isCountingDown]);

  async function addFiles(paths: string[]) {
    setNotice(undefined);
    for (const path of paths) {
      try {
        await copyIntoDump(path);
      } catch (err) {
        report(`Kendall couldn't add ${nameOf(path)}`, err);
      }
    }
    sorter.current?.check();
  }

  /** Undo and Redo. Ignores a second click while the first is still moving the file. */
  async function moveAgain(move: Move, undone: boolean) {
    if (busyMoves.current.has(move.id)) return;
    busyMoves.current.add(move.id);
    setNotice(undefined);
    try {
      const path = undone ? await returnToDump(move.path) : await moveIntoFolder(move.path, move.folder);
      await updateMove(move.id, path, undone);
      await updateFilePath(move.path, path);
    } catch (err) {
      const title = `Kendall couldn't ${undone ? "undo" : "redo"} ${move.name}`;
      const isGone = !(await exists(move.path).catch(() => true));
      report(title, isGone || !move.path ? "It was moved or deleted." : err);
    }
    await refreshMoves();
    busyMoves.current.delete(move.id);
    sorter.current?.check();
  }

  const filedToday = moves.filter((move) => isToday(move.createdAt));

  return {
    status: paused && watching === "watching" ? "paused" : watching,
    problem: notice ?? describeProblem(view, providerLabel, paused),
    folders,
    needsChoice: view.needsChoice,
    inProgress: view.inProgress,
    waiting: view.waiting,
    failed: view.failed,
    filedToday,
    askBefore,
    addFiles,
    fileInto: async (path, folder) => sorter.current?.fileInto(path, folder),
    retry: (path) => {
      setNotice(undefined);
      sorter.current?.retry(path);
    },
    undo: (move) => moveAgain(move, true),
    redo: (move) => moveAgain(move, false),
    undoAll: async () => {
      for (const move of filedToday) if (!move.undone) await moveAgain(move, true);
    },
    setPaused: async (value) => {
      try {
        await setSetting("filing.paused", value ? "true" : "");
        setPausedState(value);
        if (value) await sorter.current?.pause();
        else sorter.current?.resume();
      } catch (err) {
        report("Kendall couldn't save that setting", err);
      }
    },
    setAskBefore: async (value) => {
      try {
        await setSetting("filing.ask", value === "always" ? "always" : "");
        setAskBeforeState(value);
      } catch (err) {
        report("Kendall couldn't save that setting", err);
      }
    },
    refreshFolders,
  };
}
