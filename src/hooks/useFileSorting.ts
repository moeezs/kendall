import { useEffect, useState } from "react";
import { join } from "@tauri-apps/api/path";
import { readDir, stat, watch } from "@tauri-apps/plugin-fs";
import { describeFileError } from "../lib/errors";
import { moveIntoFolder } from "../lib/native";
import { ensureKendallDirs, getDumpPath, getKendallHome } from "../lib/paths";
import { generateEmbedding } from "../services/ai";
import { categorizeFiles } from "../services/categorize";
import { saveFileRecord } from "../services/database";
import { onAIChanged } from "../services/llm";
import { extractTextFromFile } from "../services/parser";
import { createSortQueue, toDumpPath, type FileState, type SortEvent } from "../services/sortQueue";

export type WatchStatus = "starting" | "active" | "failed";

export interface SystemLog {
  action: string;
  path: string;
  time: string;
  icon: string;
  color: string;
}

const LOG_STYLES: Record<SortEvent["kind"], { icon: string; color: string }> = {
  detected: { icon: "description", color: "text-gray-400" },
  moved: { icon: "move_item", color: "text-[#adc6ff]" },
  indexed: { icon: "database", color: "text-green-400" },
  left: { icon: "info", color: "text-gray-400" },
  failed: { icon: "error", color: "text-red-400" },
};

async function listFolders(): Promise<string[]> {
  const entries = await readDir(await getKendallHome());
  return entries
    .filter((entry) => entry.isDirectory && entry.name !== "Dump" && !entry.name.startsWith("."))
    .map((entry) => entry.name);
}

async function listDump(): Promise<string[]> {
  const dumpPath = await getDumpPath();
  const entries = await readDir(dumpPath);
  return Promise.all(entries.map((entry) => join(dumpPath, entry.name)));
}

async function readFileState(path: string): Promise<FileState> {
  const { size, mtime, isDirectory } = await stat(path);
  return { size, mtime: mtime?.getTime() ?? null, isDirectory };
}

async function indexFile(path: string, fileName: string, text: string): Promise<void> {
  const embedding = await generateEmbedding(text || fileName);
  await saveFileRecord(path, fileName, text, embedding);
}

/** Watches the Dump folder and sorts new files while `enabled`. */
export function useFileSorting(enabled: boolean) {
  const [folders, setFolders] = useState<string[]>([]);
  const [logs, setLogs] = useState<SystemLog[]>([]);
  const [watchStatus, setWatchStatus] = useState<WatchStatus>("starting");

  useEffect(() => {
    if (!enabled) return;

    let cancelled = false;
    let stopWatching: (() => void) | undefined;

    function addLog(action: string, path: string, icon: string, color: string) {
      const time = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
      setLogs((previous) => [{ action, path, time, icon, color }, ...previous]);
    }

    async function refreshFolders() {
      try {
        const latest = await listFolders();
        if (!cancelled) setFolders(latest);
      } catch (err) {
        console.error("Failed to read directories:", err);
      }
    }

    const queue = createSortQueue({
      listDump,
      listFolders,
      stat: readFileState,
      readText: extractTextFromFile,
      classify: categorizeFiles,
      move: moveIntoFolder,
      index: indexFile,
      onMoved: refreshFolders,
      log: ({ kind, message, folder }) => {
        const { icon, color } = LOG_STYLES[kind];
        addLog(message, `/${folder}`, icon, color);
      },
    });
    const stopListening = onAIChanged(queue.retry);

    async function watchDump() {
      await ensureKendallDirs();
      await refreshFolders();
      const dumpPath = await getDumpPath();
      if (cancelled) return;

      const unwatch = await watch(dumpPath, (event) => {
        const isOnlyAccess = typeof event.type === "object" && "access" in event.type;
        if (isOnlyAccess) return;
        for (const eventPath of event.paths) {
          const path = toDumpPath(dumpPath, eventPath);
          if (path) queue.add(path);
        }
      });
      if (cancelled) return unwatch();

      stopWatching = unwatch;
      setWatchStatus("active");
      addLog("Started watching for new files", "/Dump", "visibility", "text-[#adc6ff]");
    }

    async function start() {
      setWatchStatus("starting");
      try {
        await watchDump();
      } catch (err) {
        console.error("Failed to start watching:", err);
        if (cancelled) return;
        setWatchStatus("failed");
        addLog(
          `Couldn't watch Dump, so new files won't be sorted until Kendall restarts. ${describeFileError(err)}`,
          "/Dump",
          "error",
          "text-red-400",
        );
      }
      // Scanning after the watcher starts means no file is missed in between.
      await queue.scan();
    }
    start();

    return () => {
      cancelled = true;
      queue.stop();
      stopListening();
      stopWatching?.();
    };
  }, [enabled]);

  return { folders, setFolders, logs, setLogs, watchStatus };
}
