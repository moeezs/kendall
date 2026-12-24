import { useEffect, useState } from "react";
import { revealItemInDir } from "@tauri-apps/plugin-opener";
import { fileIcon } from "../lib/utils";
import {
  deleteChat,
  deleteFileRecord,
  getAllFilesMetadata,
  getChats,
  type Chat,
  type FileInfo,
} from "../services/database";

const TABS = [
  { id: "files", label: "Embeddings" },
  { id: "chats", label: "Chats" },
] as const;

function parentFolder(path: string): string {
  return path.split("/").slice(-2, -1)[0] ?? "";
}

interface DbSectionProps {
  onOpenChat: (id: string) => void;
  onChatDeleted: (id: string) => void;
}

export function DbSection({ onOpenChat, onChatDeleted }: DbSectionProps) {
  const [activeTab, setActiveTab] = useState<"files" | "chats">("files");
  const [files, setFiles] = useState<FileInfo[]>([]);
  const [chats, setChats] = useState<Chat[]>([]);
  const [fileSearch, setFileSearch] = useState("");
  const [chatSearch, setChatSearch] = useState("");
  const [folder, setFolder] = useState("all");

  async function refresh() {
    try {
      if (activeTab === "files") setFiles(await getAllFilesMetadata());
      else setChats(await getChats());
    } catch (err) {
      console.error(`Failed to load ${activeTab}:`, err);
    }
  }

  useEffect(() => {
    refresh();
  }, [activeTab]);

  async function removeFile(id: number) {
    try {
      await deleteFileRecord(id);
    } catch (err) {
      console.error("Could not delete file:", err);
    }
    await refresh();
  }

  async function removeChat(id: string) {
    try {
      await deleteChat(id);
      onChatDeleted(id);
    } catch (err) {
      console.error("Could not delete chat:", err);
    }
    await refresh();
  }

  const folders = [...new Set(files.map((file) => parentFolder(file.path)))].filter(Boolean).sort();
  const fileQuery = fileSearch.trim().toLowerCase();
  const matchingFiles = files.filter(
    ({ path }) => path.toLowerCase().includes(fileQuery) && (folder === "all" || path.includes(`/${folder}/`)),
  );
  const chatQuery = chatSearch.trim().toLowerCase();
  const matchingChats = chats.filter((chat) => chat.title.toLowerCase().includes(chatQuery));

  return (
    <div className="flex-1 overflow-y-auto bg-[#18181b] text-[#e7e5e5] pb-12">
      <div className="flex items-center justify-between pt-4 mb-8">
        <div className="flex items-center gap-3">
          {TABS.map(({ id, label }) => (
            <button
              key={id}
              onClick={() => setActiveTab(id)}
              className={`px-4 py-2 text-sm font-bold rounded-full transition-colors cursor-pointer ${
                activeTab === id ? "bg-[#adc6ff]/10 text-[#adc6ff]" : "text-[#acabab] hover:text-[#e7e5e5]"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <button
          onClick={refresh}
          className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#acabab] hover:text-[#e7e5e5] bg-[#202022] hover:bg-[#28282a] rounded-full border border-[#474848]/20 transition-colors cursor-pointer"
        >
          <span className="material-symbols-outlined text-sm">refresh</span>
          Refresh
        </button>
      </div>

      {activeTab === "files" &&
        (files.length === 0 ? (
          <EmptyState icon="database" title="No files indexed yet." hint="Drop files into Dump to get started." />
        ) : (
          <div className="space-y-2">
            <div className="flex items-center gap-2 mb-3">
              <SearchBox placeholder="Search files..." value={fileSearch} onChange={setFileSearch} />
              <select
                value={folder}
                onChange={(e) => setFolder(e.target.value)}
                className="bg-[#202022] text-xs text-[#acabab] border border-[#474848]/20 rounded-lg px-3 h-9 outline-none cursor-pointer hover:text-[#e7e5e5] transition-colors appearance-none"
              >
                <option value="all">All folders</option>
                {folders.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
              <span className="text-[10px] text-[#acabab]/50 font-mono whitespace-nowrap">
                {matchingFiles.length}/{files.length}
              </span>
            </div>

            {matchingFiles.map((file) => (
              <div
                key={file.id}
                className="group flex items-center gap-3 bg-[#202022] rounded-lg px-4 py-2.5 border border-transparent hover:border-[#474848]/20 hover:bg-[#28282a] transition-all"
              >
                <span className="material-symbols-outlined text-[#acabab] group-hover:text-[#adc6ff] transition-colors text-base shrink-0">
                  {fileIcon(file.filename)}
                </span>
                <div className="min-w-0 flex-1 flex items-center gap-3">
                  <span className="text-sm font-medium text-[#e7e5e5] truncate">{file.filename}</span>
                  <span className="text-[10px] text-[#acabab]/30 shrink-0 bg-[#28282a] px-1.5 py-0.5 rounded">
                    {parentFolder(file.path)}
                  </span>
                  <span className="text-[10px] text-[#acabab]/40 font-mono shrink-0">
                    {(file.content_length || 0).toLocaleString()} chars
                  </span>
                </div>
                <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity shrink-0">
                  <button
                    onClick={() => revealItemInDir(file.path)}
                    className="flex items-center justify-center w-7 h-7 text-[#acabab] hover:text-[#adc6ff] rounded-md hover:bg-[#18181b] transition-colors cursor-pointer"
                    title="Reveal in Finder"
                  >
                    <span className="material-symbols-outlined text-[16px] leading-none">open_in_new</span>
                  </button>
                  <button
                    onClick={() => removeFile(file.id)}
                    className="flex items-center justify-center w-7 h-7 text-red-400/60 hover:text-red-400 rounded-md hover:bg-[#18181b] transition-colors cursor-pointer"
                    title="Delete"
                  >
                    <span className="material-symbols-outlined text-[16px] leading-none">delete</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        ))}

      {activeTab === "chats" &&
        (chats.length === 0 ? (
          <EmptyState icon="forum" title="No chat history yet." hint="Start a conversation in the Chat tab." />
        ) : (
          <div className="space-y-2">
            <div className="flex mb-3">
              <SearchBox
                placeholder="Search chats..."
                value={chatSearch}
                onChange={setChatSearch}
                count={matchingChats.length}
              />
            </div>

            {matchingChats.map((chat) => (
              <div
                key={chat.id}
                onClick={() => onOpenChat(chat.id)}
                className="group flex items-center gap-3 bg-[#202022] rounded-lg px-4 py-2.5 border border-transparent hover:border-[#474848]/20 hover:bg-[#28282a] transition-all cursor-pointer"
              >
                <span className="material-symbols-outlined text-[#acabab] group-hover:text-[#adc6ff] transition-colors text-base shrink-0">
                  {chat.id === "telegram-bot" ? "smart_toy" : "chat_bubble"}
                </span>
                <div className="min-w-0 flex-1 flex items-center gap-3">
                  <span className="text-sm font-medium text-[#e7e5e5] truncate">{chat.title}</span>
                  <span className="text-[10px] text-[#acabab]/40 shrink-0">
                    {new Date(chat.created_at).toLocaleDateString(undefined, { month: "short", day: "numeric" })}
                  </span>
                </div>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    removeChat(chat.id);
                  }}
                  className="flex items-center justify-center w-7 h-7 text-red-400/60 hover:text-red-400 rounded-md hover:bg-[#18181b] opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-all cursor-pointer shrink-0"
                  title="Delete"
                >
                  <span className="material-symbols-outlined text-[16px] leading-none">delete</span>
                </button>
              </div>
            ))}
          </div>
        ))}
    </div>
  );
}

function EmptyState({ icon, title, hint }: { icon: string; title: string; hint: string }) {
  return (
    <div className="flex flex-col items-center justify-center pt-24 opacity-60">
      <span className="material-symbols-outlined text-5xl text-[#acabab] mb-4">{icon}</span>
      <p className="text-[#acabab] text-sm">{title}</p>
      <p className="text-[#acabab]/50 text-xs mt-1">{hint}</p>
    </div>
  );
}

interface SearchBoxProps {
  placeholder: string;
  value: string;
  onChange: (value: string) => void;
  count?: number;
}

function SearchBox({ placeholder, value, onChange, count }: SearchBoxProps) {
  return (
    <div className="flex-1 flex items-center gap-2 border border-[#474848]/30 rounded-lg px-3 h-9">
      <span className="material-symbols-outlined text-sm text-[#acabab]">search</span>
      <input
        type="text"
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="flex-1 bg-transparent text-xs text-[#e7e5e5] placeholder:text-[#acabab]/50 outline-none caret-[#adc6ff] border-none"
      />
      {count !== undefined && <span className="text-[10px] text-[#acabab]/50 font-mono">{count}</span>}
    </div>
  );
}
