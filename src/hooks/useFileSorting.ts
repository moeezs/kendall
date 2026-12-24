import { useEffect, useState } from "react";
import { join } from "@tauri-apps/api/path";
import { exists, readDir, stat, watch } from "@tauri-apps/plugin-fs";
import { describeFileError } from "../lib/errors";
import { moveIntoFolder } from "../lib/native";
import { ensureKendallDirs, getDumpPath, getKendallHome } from "../lib/paths";
import { generateEmbedding } from "../services/ai";
import { categorizeFiles } from "../services/categorize";
import { saveFileRecord } from "../services/database";
import { onAIChanged } from "../services/llm";
import { extractTextFromFile } from "../services/parser";
import { createSorter, type FileState } from "../services/sorter";

export type WatchStatus = "starting" | "active" | "failed";

export interface SystemLog {
  action: string;
  path: string;
  time: string;
  icon: string;
  color: string;
}

const LOG_STYLES = {
  watching: { icon: "visibility", color: "text-[#adc6ff]" },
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

async function readFileState(path: string): Promise<FileState | null> {
  if (!(await exists(path))) return null;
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

    function addLog(kind: keyof typeof LOG_STYLES, message: string, folder = "Dump") {
      const time = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
      const entry = { action: message, path: `/${folder}`, time, ...LOG_STYLES[kind] };
      setLogs((previous) => [entry, ...previous]);
    }

    async function refreshFolders() {
      try {
        const latest = await listFolders();
        if (!cancelled) setFolders(latest);
      } catch (err) {
        console.error("Failed to read directories:", err);
      }
    }

    const sorter = createSorter({
      listDump,
      listFolders,
      stat: readFileState,
      readText: extractTextFromFile,
      classify: categorizeFiles,
      move: moveIntoFolder,
      index: indexFile,
      log: ({ kind, message, folder }) => {
        addLog(kind, message, folder);
        if (kind === "moved") refreshFolders();
      },
    });
    const stopListening = onAIChanged(sorter.retry);

    async function watchDump() {
      await ensureKendallDirs();
      await refreshFolders();
      const dumpPath = await getDumpPath();
      if (cancelled) return;

      const unwatch = await watch(dumpPath, sorter.check);
      if (cancelled) return unwatch();

      stopWatching = unwatch;
      setWatchStatus("active");
      addLog("watching", "Started watching for new files");
    }

    async function start() {
      try {
        await watchDump();
      } catch (err) {
        console.error("Failed to start watching:", err);
        if (cancelled) return;
        setWatchStatus("failed");
        const reason = describeFileError(err);
        addLog("failed", `Couldn't watch Dump, so new files won't be sorted until Kendall restarts. ${reason}`);
      }
      sorter.check();
    }
    start();

    return () => {
      cancelled = true;
      sorter.stop();
      stopListening();
      stopWatching?.();
    };
  }, [enabled]);

  return { folders, setFolders, logs, setLogs, watchStatus };
}
