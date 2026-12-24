import "./App.css";
import { useEffect, useState } from "react";
import { watch, readDir, stat } from "@tauri-apps/plugin-fs";
import { join } from "@tauri-apps/api/path";
import { extractTextFromFile } from "./services/parser";
import { generateEmbedding } from "./services/ai";
import { saveFileRecord, getDb } from "./services/database";
import { categorizeBatch } from "./services/rag";
import { createSortQueue, toDumpPath, type SortEvent } from "./services/sortQueue";
import { getKendallHome, getDumpPath, ensureKendallDirs } from "./lib/paths";
import { moveIntoFolder } from "./lib/native";
import { describeFileError } from "./lib/errors";
import { onAIChanged } from "./services/llm";
import { NavBar } from "@/components/ui/navbar";
import { Home, MessageCircle, Briefcase, Database, Settings } from "lucide-react";
import { HomeSection, type WatchStatus } from "@/components/home";
import { ChatSection } from "@/components/chat";
import { WorkSection } from "@/components/work";
import { DbSection } from "@/components/db";
import { SettingsSection } from "@/components/settings";
import { OnboardingWizard } from "@/components/onboarding";
import { initSettings } from "./services/settings";

export interface SystemLog {
  action: string;
  path: string;
  time: string;
  icon: string;
  color: string;
}

const SORT_LOG_STYLE: Record<SortEvent["kind"], { icon: string; color: string }> = {
  detected: { icon: "description", color: "text-gray-400" },
  moved: { icon: "move_item", color: "text-[#adc6ff]" },
  indexed: { icon: "database", color: "text-green-400" },
  left: { icon: "info", color: "text-gray-400" },
  failed: { icon: "error", color: "text-red-400" },
};

/** Folders in the Kendall home, read from disk. */
async function readHomeFolders(): Promise<string[]> {
  const entries = await readDir(await getKendallHome());
  return entries
    .filter(entry => entry.isDirectory && entry.name !== "Dump" && !entry.name.startsWith("."))
    .map(entry => entry.name);
}

function App() {
  // Directory UI states
  const [activeFolders, setActiveFolders] = useState<string[]>([]);
  
  // App-wide logs
  const [logs, setLogs] = useState<SystemLog[]>([]);
  const [watchStatus, setWatchStatus] = useState<WatchStatus>("starting");

  // Tab UI
  const [activeTab, setActiveTab] = useState("Home");
  const [activeChatId, setActiveChatId] = useState<string | null>(null);

  const navItems = [
      { name: 'Home', url: '#', icon: Home },
      { name: 'Chat', url: '#', icon: MessageCircle },
      { name: 'Work', url: '#', icon: Briefcase },
      { name: 'DB', url: '#', icon: Database },
      { name: 'Settings', url: '#', icon: Settings },
  ];

  // ── Onboarding state ──
  const [onboardingComplete, setOnboardingComplete] = useState<boolean | null>(null);

  useEffect(() => {
    async function checkOnboarding() {
      try {
        await initSettings();
        const db = await getDb();
        const rows = await db.select<{ value: string }[]>(
          "SELECT value FROM settings WHERE key = 'onboarding_complete'",
        );
        setOnboardingComplete(rows.length > 0 && rows[0].value === "true");
      } catch (err) {
        console.error("Failed to check onboarding state:", err);
        setOnboardingComplete(false);
      }
    }
    checkOnboarding();
  }, []); // only run once on mount

  useEffect(() => {
    if (!onboardingComplete) return; // Don't start watching until onboarding done

    let cancelled = false;
    let unwatch: (() => void) | undefined;

    const addLog = (action: string, path: string, icon: string, color: string) => {
      const time = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      setLogs(prev => [{ action, path, time, icon, color }, ...prev]);
    };

    const refreshFolders = async () => {
      try {
        const folders = await readHomeFolders();
        if (!cancelled) setActiveFolders(folders);
      } catch (err) {
        console.error("Failed to read directories:", err);
      }
    };

    const queue = createSortQueue({
      listDump: async () => {
        const dumpPath = await getDumpPath();
        const entries = await readDir(dumpPath);
        return Promise.all(entries.map(entry => join(dumpPath, entry.name)));
      },
      listFolders: readHomeFolders,
      stat: async (path) => {
        const info = await stat(path);
        return { size: info.size, mtime: info.mtime?.getTime() ?? null, isDirectory: info.isDirectory };
      },
      readText: extractTextFromFile,
      classify: categorizeBatch,
      move: moveIntoFolder,
      index: async (path, fileName, text) => {
        // A photo or scan can have no text; its name still makes it findable.
        const vector = await generateEmbedding(text || fileName);
        await saveFileRecord(path, fileName, text, vector);
      },
      log: ({ kind, message, folder }) => {
        const { icon, color } = SORT_LOG_STYLE[kind];
        addLog(message, `/${folder}`, icon, color);
      },
      onMoved: refreshFolders,
    });

    const stopListening = onAIChanged(() => queue.retry());

    const start = async () => {
      setWatchStatus("starting");
      try {
        await ensureKendallDirs();
        await refreshFolders();
        const dumpPath = await getDumpPath();
        if (cancelled) return;

        const stopWatching = await watch(dumpPath, (event) => {
          if (typeof event.type === "object" && "access" in event.type) return;
          for (const eventPath of event.paths) {
            const path = toDumpPath(dumpPath, eventPath);
            if (path) queue.add(path);
          }
        });
        // The app may have unmounted while watch() was starting
        if (cancelled) {
          stopWatching();
          return;
        }
        unwatch = stopWatching;
        setWatchStatus("active");
        addLog("Started watching for new files", "/Dump", "visibility", "text-[#adc6ff]");
      } catch (err) {
        console.error("Failed to start watching:", err);
        if (cancelled) return;
        setWatchStatus("failed");
        addLog(
          `Couldn't watch Dump, so new files won't be sorted until Kendall restarts. ${describeFileError(err)}`,
          "/Dump", "error", "text-red-400",
        );
      }
      // The watcher starts first so nothing is missed; the queue ignores duplicates.
      await queue.scan();
    };
    start().catch(err => console.error("Startup error:", err));

    return () => {
      cancelled = true;
      queue.stop();
      stopListening();
      try {
        unwatch?.();
      } catch (e) {
        console.warn("Unwatch err:", e);
      }
    };
  }, [onboardingComplete]);

  // Loading screen
  if (onboardingComplete === null) {
    return (
      <div className="h-screen w-screen bg-[#18181b] flex items-center justify-center">
        <div className="flex flex-col items-center gap-4">
          <img src="/kendall.svg" alt="Kendall" className="h-16 w-16" />
          <p className="text-[#acabab] text-sm animate-pulse">Loading...</p>
        </div>
      </div>
    );
  }

  // Onboarding wizard
  if (!onboardingComplete) {
    return (
      <OnboardingWizard onComplete={() => setOnboardingComplete(true)} />
    );
  }

  // Normal app
  return (
    <div className="bg-[#18181b] text-[#e7e5e5] h-screen w-screen overflow-hidden flex flex-col font-sans selection:bg-[#adc6ff]/30">
      <NavBar items={navItems} activeTab={activeTab} setActiveTab={setActiveTab} />
      
      <div className="pt-20 px-8 flex-1 flex gap-10 overflow-hidden">
        {activeTab === "Home" && <HomeSection watchStatus={watchStatus} logs={logs} setLogs={setLogs} activeFolders={activeFolders} setActiveFolders={setActiveFolders} />}
        {activeTab === "Chat" && <ChatSection activeChatId={activeChatId} setActiveChatId={setActiveChatId} />}
        {activeTab === "Work" && <WorkSection />}
        {activeTab === "DB" && <DbSection onOpenChat={(id) => { setActiveChatId(id); setActiveTab("Chat"); }} onChatDeleted={(id) => setActiveChatId(current => current === id ? null : current)} />}
        {activeTab === "Settings" && <SettingsSection />}
      </div>
    </div>
  );
}

export default App;