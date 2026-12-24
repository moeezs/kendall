import { useEffect, useRef, useState } from "react";
import { revealItemInDir } from "@tauri-apps/plugin-opener";
import kendallLogo from "../assets/kendall-eyes.svg";
import { describeError } from "../lib/errors";
import { askFiles, type ChatMessage } from "../services/answers";
import { addMessage, createChat, getMessages } from "../services/database";
import { getProvider } from "../services/llm";

interface ChatSectionProps {
  activeChatId: string | null;
  setActiveChatId: (id: string) => void;
}

export function ChatSection({ activeChatId, setActiveChatId }: ChatSectionProps) {
  const [query, setQuery] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [isTyping, setIsTyping] = useState(false);
  const [runsLocally, setRunsLocally] = useState(false);
  const shownChatId = useRef<string | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    getProvider()
      .then((provider) => setRunsLocally(provider?.runsLocally ?? false))
      .catch(() => {});
  }, []);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, isTyping]);

  useEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    textarea.style.height = "auto";
    textarea.style.height = `${textarea.scrollHeight}px`;
  }, [query]);

  useEffect(() => {
    if (shownChatId.current === activeChatId) return;
    shownChatId.current = activeChatId;
    setMessages([]);
    if (activeChatId) loadMessages(activeChatId);
  }, [activeChatId]);

  async function loadMessages(chatId: string) {
    try {
      const saved = await getMessages(chatId);
      if (shownChatId.current === chatId) setMessages(saved);
    } catch (err) {
      console.error("Failed to load messages:", err);
      showError(chatId, `Couldn't load this chat: ${describeError(err)}`);
    }
  }

  function showMessage(chatId: string | null, message: ChatMessage) {
    if (shownChatId.current === chatId) setMessages((prev) => [...prev, message]);
  }

  function showError(chatId: string | null, text: string) {
    showMessage(chatId, { role: "ai", content: `❌ ${text}`, isError: true });
  }

  async function startChat(question: string) {
    const id = crypto.randomUUID();
    await createChat(id, question.slice(0, 30) + "...");
    shownChatId.current = id;
    setActiveChatId(id);
    return id;
  }

  async function ask() {
    if (!query.trim() || isTyping) return;

    let chatId = activeChatId;
    showMessage(chatId, { role: "user", content: query });
    setQuery("");
    setIsTyping(true);

    try {
      chatId ??= await startChat(query);
      await addMessage(chatId, "user", query);
      const { answer, sourcePaths } = await askFiles(query, messages);
      showMessage(chatId, { role: "ai", content: answer, sources: sourcePaths });
      await addMessage(chatId, "ai", answer, sourcePaths);
    } catch (err) {
      console.error("Failed to answer:", err);
      showError(chatId, `Something went wrong: ${describeError(err)}`);
    } finally {
      setIsTyping(false);
    }
  }

  return (
    <main className="flex-1 flex flex-col bg-[#18181b] overflow-hidden -mx-8 -mb-20">
      <div className="flex-1 overflow-y-auto px-6 pt-24 pb-32">
        <div className="max-w-4xl mx-auto space-y-12">
          {messages.length === 0 && (
            <div className="pt-10 pb-4 flex flex-col items-center justify-center opacity-70 mt-20">
              <h1 className="text-3xl font-extrabold tracking-tighter mb-2 text-[#e7e5e5]">Kendall</h1>
              <p className="text-[#acabab] text-center max-w-lg leading-relaxed">
                Ask about your documents. Your files and their index are stored on this Mac.
              </p>
            </div>
          )}

          {messages.map((message, i) =>
            message.role === "user" ? (
              <UserMessage key={i} content={message.content} />
            ) : (
              <KendallMessage key={i} content={message.content} sources={message.sources ?? []} />
            ),
          )}

          {isTyping && (
            <div className="flex items-center gap-2 pb-2">
              <img src={kendallLogo} alt="Kendall" className="w-6 h-6 rounded-md animate-pulse" />
              <span className="text-xs font-semibold text-[#adc6ff]">Kendall is thinking...</span>
            </div>
          )}

          <div ref={messagesEndRef} />
        </div>
      </div>

      <div className="absolute bottom-0 w-full p-6 bg-[#18181b]/80 backdrop-blur-md">
        <div className="max-w-4xl mx-auto">
          {activeChatId === "telegram-bot" ? (
            <div className="bg-[#202022] rounded-xl p-4 text-center border border-[#474848]/30">
              <p className="text-xs text-[#acabab]">
                <span className="material-symbols-outlined text-sm align-middle mr-1">smart_toy</span>
                This is a Telegram conversation. Reply via Telegram to continue.
              </p>
            </div>
          ) : (
            <div className="flex items-end gap-2 bg-[#202022] rounded-xl px-4 py-3 shadow-2xl transition-all border border-[#474848]/30 focus-within:border-[#adc6ff]/50">
              <textarea
                ref={textareaRef}
                className="flex-1 bg-transparent border-none text-[#e7e5e5] placeholder:text-[#acabab] text-sm py-2 resize-none max-h-48 outline-none"
                placeholder="Ask Kendall about your documents..."
                rows={1}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    ask();
                  }
                }}
              />
              <button
                onClick={ask}
                disabled={isTyping || !query.trim()}
                className="mb-1 flex items-center justify-center h-8 w-8 bg-[#18181b] border border-[#2b2c2c] text-[#adc6ff] rounded-sm hover:border-[#adc6ff]/50 hover:bg-[#2b2c2c] transition-all disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
              >
                <span className="material-symbols-outlined text-[18px] font-medium">arrow_upward</span>
              </button>
            </div>
          )}
        </div>
        <p className="text-center text-[10px] text-[#acabab] mt-3 opacity-60">
          {runsLocally
            ? "Your files, their index and this chat stay on this Mac."
            : "Your files and their index are stored on this Mac. Your question, recent messages in this chat and short excerpts from your files are sent to the AI provider."}
        </p>
      </div>
    </main>
  );
}

function UserMessage({ content }: { content: string }) {
  return (
    <div className="flex flex-col items-end">
      <div className="flex flex-col items-end">
        <div className="bg-[#202022] px-5 py-4 rounded-2xl rounded-tr-none max-w-[85%] shadow-sm">
          <p className="text-sm leading-relaxed text-[#e7e5e5] whitespace-pre-wrap">{content}</p>
        </div>
      </div>
    </div>
  );
}

function KendallMessage({ content, sources }: { content: string; sources: string[] }) {
  return (
    <div className="flex flex-col items-start">
      <div className="flex flex-col items-start gap-4">
        <div className="flex items-center gap-2 mb-2">
          <img src={kendallLogo} alt="Kendall" className="w-6 h-6 rounded-md" />
          <span className="text-xs font-semibold text-[#adc6ff]">Kendall</span>
        </div>

        <div className="space-y-4 max-w-[90%]">
          <p className="text-sm leading-7 text-[#e7e5e5] whitespace-pre-wrap">{content}</p>

          {sources.length > 0 && (
            <div className="pt-4 space-y-2">
              <p className="text-[10px] font-bold text-[#acabab] uppercase tracking-widest">Sources & Citations</p>
              <div className="flex flex-wrap gap-2">
                {sources.map((source) => (
                  <div
                    key={source}
                    onClick={() => revealItemInDir(source)}
                    className="flex items-center gap-2 px-3 py-1.5 bg-[#191a1a] rounded-lg border border-[#474848]/30 hover:bg-[#2b2c2c] hover:border-[#adc6ff]/50 cursor-pointer transition-colors group"
                  >
                    <span className="material-symbols-outlined text-xs text-[#acabab] group-hover:text-[#adc6ff]">
                      {sourceIcon(source)}
                    </span>
                    <span className="text-[11px] text-[#acabab] truncate max-w-50" title={source}>
                      {source.split("/").pop()}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function sourceIcon(path: string): string {
  if (/\.pdf$/i.test(path)) return "description";
  if (/\.(csv|xlsx)$/i.test(path)) return "table_chart";
  if (/\.(png|jpe?g|svg)$/i.test(path)) return "image";
  return "article";
}
