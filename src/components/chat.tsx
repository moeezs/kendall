import { useState, useRef, useEffect } from "react";
import { askFiles } from "../services/answers";
import { revealItemInDir } from "@tauri-apps/plugin-opener";
import { createChat, addMessage, getMessages } from "../services/database";
import { describeError } from "../lib/errors";
import { getProvider } from "../services/llm";
import kendallLogo from "../assets/kendall-eyes.svg";

export function ChatSection({
  activeChatId,
  setActiveChatId,
}: {
  activeChatId?: string | null;
  setActiveChatId?: (id: string | null) => void;
}) {
  const [query, setQuery] = useState("");
  const [messages, setMessages] = useState<
    { role: "user" | "ai"; content: string; sources?: string[]; isError?: boolean }[]
  >([]);
  const [isTyping, setIsTyping] = useState(false);
  const [chatId, setChatId] = useState<string | null>(activeChatId || null);
  const [runsLocally, setRunsLocally] = useState(false);
  const loadedChatIdRef = useRef<string | null>(null);
  const pendingRef = useRef(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const isTelegramChat = chatId === "telegram-bot";

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  };

  useEffect(() => {
    getProvider()
      .then((p) => setRunsLocally(p?.runsLocally ?? false))
      .catch(() => {});
  }, []);

  useEffect(() => {
    scrollToBottom();
  }, [messages, isTyping]);

  useEffect(() => {
    if (!activeChatId) {
      const openChatWasDeleted = loadedChatIdRef.current !== null;
      if (openChatWasDeleted) {
        loadedChatIdRef.current = null;
        setChatId(null);
        setMessages([]);
      }
      return;
    }
    if (activeChatId === loadedChatIdRef.current) return;

    loadedChatIdRef.current = activeChatId;
    setChatId(activeChatId);
    getMessages(activeChatId)
      .then((msgs) => {
        if (loadedChatIdRef.current !== activeChatId) return;
        setMessages(
          msgs.map((m) => ({
            role: m.role as "user" | "ai",
            content: m.content,
            sources: m.sources,
          })),
        );
      })
      .catch((err) => {
        console.error("Failed to load messages:", err);
        if (loadedChatIdRef.current === activeChatId) showError("Couldn't load this chat", err);
      });
  }, [activeChatId]);

  const showError = (what: string, err: unknown) => {
    setMessages((prev) => [
      ...prev,
      {
        role: "ai",
        content: `❌ ${what}: ${describeError(err)}`,
        isError: true,
      },
    ]);
  };

  const handleAsk = async () => {
    const question = query;
    if (!question.trim() || pendingRef.current) return;

    pendingRef.current = true;
    const history = messages;
    setMessages((prev) => [...prev, { role: "user", content: question }]);
    setQuery("");
    setIsTyping(true);

    let failure = "Couldn't save your question";
    try {
      let currentChatId = chatId;
      if (!currentChatId) {
        failure = "Couldn't start a new chat";
        currentChatId = crypto.randomUUID();
        await createChat(currentChatId, question.slice(0, 30) + "...");
        loadedChatIdRef.current = currentChatId;
        setChatId(currentChatId);
        if (setActiveChatId) setActiveChatId(currentChatId);
        failure = "Couldn't save your question";
      }
      await addMessage(currentChatId, "user", question);

      failure = "Couldn't get an answer";
      const response = await askFiles(question, history);

      setMessages((prev) => [
        ...prev,
        {
          role: "ai",
          content: response.answer,
          sources: response.sourcePaths,
        },
      ]);
      failure = "Couldn't save this answer";
      await addMessage(currentChatId, "ai", response.answer, response.sourcePaths);
    } catch (err) {
      console.error(failure, err);
      showError(failure, err);
    } finally {
      pendingRef.current = false;
      setIsTyping(false);
    }
  };

  const getSourceIcon = (source: string) => {
    const ext = source.split(".").pop()?.toLowerCase();
    if (["pdf"].includes(ext || "")) return "description";
    if (["csv", "xlsx"].includes(ext || "")) return "table_chart";
    if (["png", "jpg", "jpeg", "svg"].includes(ext || "")) return "image";
    return "article";
  };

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

          {messages.map((msg, i) => (
            <div key={i} className={`flex flex-col gap-4 ${msg.role === "user" ? "items-end" : "items-start"}`}>
              {msg.role === "user" ? (
                <div className="flex flex-col items-end gap-3 group">
                  <div className="bg-[#202022] px-5 py-4 rounded-2xl rounded-tr-none max-w-[85%] shadow-sm">
                    <p className="text-sm leading-relaxed text-[#e7e5e5] whitespace-pre-wrap">{msg.content}</p>
                  </div>
                </div>
              ) : (
                <div className="flex flex-col items-start gap-4">
                  <div className="flex items-center gap-2 mb-2">
                    <img src={kendallLogo} alt="Kendall" className="w-6 h-6 rounded-md" />
                    <span className="text-xs font-semibold text-[#adc6ff]">Kendall</span>
                  </div>

                  <div className="space-y-4 max-w-[90%]">
                    <p className="text-sm leading-7 text-[#e7e5e5] whitespace-pre-wrap">{msg.content}</p>

                    {msg.sources && msg.sources.length > 0 && (
                      <div className="pt-4 space-y-2">
                        <p className="text-[10px] font-bold text-[#acabab] uppercase tracking-widest">
                          Sources & Citations
                        </p>
                        <div className="flex flex-wrap gap-2">
                          {msg.sources.map((source, idx) => (
                            <div
                              key={idx}
                              onClick={() => revealItemInDir(source)}
                              className="flex items-center gap-2 px-3 py-1.5 bg-[#191a1a] rounded-lg border border-[#474848]/30 hover:bg-[#2b2c2c] hover:border-[#adc6ff]/50 cursor-pointer transition-colors group"
                            >
                              <span className="material-symbols-outlined text-xs text-[#acabab] group-hover:text-[#adc6ff]">
                                {getSourceIcon(source)}
                              </span>
                              <span className="text-[11px] text-[#acabab] truncate max-w-50" title={source}>
                                {source.split(/[/\\]/).pop()}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          ))}

          {isTyping && (
            <div className="flex flex-col items-start gap-4">
              <div className="flex items-center gap-2 mb-2">
                <img src={kendallLogo} alt="Kendall" className="w-6 h-6 rounded-md animate-pulse" />
                <span className="text-xs font-semibold text-[#adc6ff]">Kendall is thinking...</span>
              </div>
            </div>
          )}

          <div ref={messagesEndRef} />
        </div>
      </div>

      <div className="absolute bottom-0 w-full p-6 bg-[#18181b]/80 backdrop-blur-md">
        <div className="max-w-4xl mx-auto relative group">
          {isTelegramChat ? (
            <div className="bg-[#202022] rounded-xl p-4 text-center border border-[#474848]/30">
              <p className="text-xs text-[#acabab]">
                <span className="material-symbols-outlined text-sm align-middle mr-1">smart_toy</span>
                This is a Telegram conversation. Reply via Telegram to continue.
              </p>
            </div>
          ) : (
            <div className="bg-[#202022] rounded-xl p-1 shadow-2xl transition-all border border-[#474848]/30 focus-within:border-[#adc6ff]/50">
              <div className="flex items-end gap-2 px-3 py-2">
                <textarea
                  className="flex-1 bg-transparent border-none focus:ring-0 text-[#e7e5e5] placeholder:text-[#acabab] text-sm py-2 resize-none max-h-48 outline-none"
                  placeholder="Ask Kendall about your documents..."
                  rows={1}
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    e.target.style.height = "auto";
                    e.target.style.height = `${Math.min(e.target.scrollHeight, 192)}px`;
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      if (isTyping) return;
                      handleAsk();
                      e.currentTarget.style.height = "auto";
                    }
                  }}
                />
                <button
                  onClick={handleAsk}
                  disabled={isTyping || !query.trim()}
                  className="mb-1 flex items-center justify-center h-8 w-8 bg-[#18181b] border border-[#2b2c2c] text-[#adc6ff] rounded-sm hover:border-[#adc6ff]/50 hover:bg-[#2b2c2c] transition-all disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                >
                  <span className="material-symbols-outlined text-[18px] font-medium">arrow_upward</span>
                </button>
              </div>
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
