import { useEffect, useRef, useState, type FormEvent } from "react";
import { Banner, Button, EmptyState, PageHeader, TextField } from "../components/ui";
import { count } from "../lib/dates";
import { describeError } from "../lib/errors";
import { getKendallHome } from "../lib/paths";
import { askFiles } from "../services/answers";
import { getMessages, saveAnswer, saveQuestion, type SavedMessage } from "../services/chats";
import { indexOldFiles, listFiles } from "../services/files";
import type { Provider } from "../services/llm";
import { Answer } from "./ask/answer";
import { PastChats } from "./ask/past-chats";

/** A reply that is on its way or failed holds its question as `content`. */
interface Message extends SavedMessage {
  state?: "asking" | "failed";
  /** What is happening, or what went wrong. */
  detail?: string;
  /** Whether a failed question was saved, so trying again doesn't save it twice. */
  saved?: boolean;
}

const SUGGESTIONS = ["When is my next assignment due?", "Summarise my lease", "What did I pay for hydro?"];

/** Replies being waited for, by chat. Kept here so they survive leaving the screen. */
const asking = new Map<string, Promise<Message>>();

const newChat = () => ({ id: crypto.randomUUID() as string, messages: [] as Message[] });

/** The reply being waited for takes its chat's id, so a reopened chat still receives it. */
const waitingReply = (chatId: string, question: string): Message => ({
  id: chatId,
  role: "ai",
  content: question,
  sources: [],
  state: "asking",
  detail: "Searching your files",
});

/** Saves the question and its answer. A failure comes back as the reply too. */
async function getReply(
  waiting: Message,
  history: Message[],
  saved: boolean,
  onReading: (filename: string) => void,
): Promise<Message> {
  const { id: chatId, content: question } = waiting;
  try {
    if (!saved) await saveQuestion(chatId, question);
    saved = true;
    const { answer, sources } = await askFiles(question, history, onReading);
    await saveAnswer(chatId, answer, sources);
    return { id: crypto.randomUUID(), role: "ai", content: answer, sources };
  } catch (err) {
    console.error("Failed to answer:", err);
    const detail = `${describeError(err)}${saved ? " Your question is saved." : ""}`;
    return { ...waiting, id: crypto.randomUUID(), state: "failed", detail, saved };
  }
}

interface AskProps {
  provider?: Provider;
  onOpenSettings: () => void;
}

export function Ask({ provider, onOpenSettings }: AskProps) {
  const [chat, setChat] = useState(newChat);
  const [showsPast, setShowsPast] = useState(false);
  const [question, setQuestion] = useState("");
  const [fileCount, setFileCount] = useState<number>();
  const [home, setHome] = useState("");
  const end = useRef<HTMLDivElement>(null);
  const isBusy = chat.messages.some((message) => message.state === "asking");
  const lastMessage = chat.messages[chat.messages.length - 1];

  useEffect(() => {
    Promise.all([listFiles(), getKendallHome()])
      .then(([files, folder]) => {
        setFileCount(files.length);
        setHome(folder);
      })
      .catch((err) => console.error("Failed to read the file list:", err));
    indexOldFiles().catch((err) => console.error("Failed to prepare older files for search:", err));
  }, []);

  useEffect(() => {
    if (lastMessage) end.current?.scrollIntoView({ block: "end" });
  }, [lastMessage, showsPast]);

  /** Does nothing if another chat is shown by now. */
  function setReply(chatId: string, reply: Message) {
    setChat((shown) =>
      shown.id === chatId
        ? { id: chatId, messages: shown.messages.map((message) => (message.id === chatId ? reply : message)) }
        : shown,
    );
  }

  async function ask(text: string, failed?: Message) {
    const chatId = chat.id;
    if (!provider || !text.trim() || asking.has(chatId)) return;

    let history = chat.messages.filter((message) => !message.state);
    if (failed) history = history.slice(0, history.map((message) => message.content).lastIndexOf(text));
    const waiting = waitingReply(chatId, text);
    const messages: Message[] = failed
      ? chat.messages.map((message) => (message === failed ? waiting : message))
      : [...chat.messages, { id: crypto.randomUUID(), role: "user", content: text, sources: [] }, waiting];
    setChat({ id: chatId, messages });
    if (!failed) setQuestion("");

    const reply = getReply(waiting, history, failed?.saved ?? false, (filename) =>
      setReply(chatId, { ...waiting, detail: `Reading ${filename}` }),
    );
    asking.set(chatId, reply);
    setReply(chatId, await reply);
    asking.delete(chatId);
  }

  async function openChat(chatId: string) {
    const messages: Message[] = await getMessages(chatId);
    const last = messages[messages.length - 1];
    const reply = asking.get(chatId);
    if (last?.role === "user") {
      const waiting = waitingReply(chatId, last.content);
      messages.push(
        reply
          ? waiting
          : { ...waiting, id: crypto.randomUUID(), state: "failed", detail: "Your question is saved.", saved: true },
      );
    }
    setChat({ id: chatId, messages });
    setShowsPast(false);
    reply?.then((answered) => setReply(chatId, answered));
  }

  function startChat() {
    setChat(newChat());
    setShowsPast(false);
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    ask(question);
  }

  if (showsPast) {
    return (
      <PastChats
        onOpen={openChat}
        onNewChat={startChat}
        onDeleted={(chatId) => {
          if (chatId === chat.id) setChat(newChat());
        }}
      />
    );
  }

  return (
    <>
      <PageHeader title="Ask" detail="Answers come from your own files.">
        <Button onClick={() => setShowsPast(true)}>Past chats</Button>
        <Button onClick={startChat}>New chat</Button>
      </PageHeader>

      {chat.messages.length > 0 && (
        <div className="flex min-h-140 flex-col gap-5">
          {chat.messages.map((message) => {
            if (message.role === "user") {
              return (
                <p
                  key={message.id}
                  className="max-w-4/5 self-end rounded-card bg-selected px-4 py-3 whitespace-pre-wrap wrap-anywhere"
                >
                  {message.content}
                </p>
              );
            }
            if (message.state === "asking") {
              return (
                <div key={message.id} role="status" className="font-semibold text-muted">
                  {message.detail}
                </div>
              );
            }
            if (message.state === "failed") {
              return (
                <Banner key={message.id} title="That question didn't go through" detail={message.detail!}>
                  <Button disabled={!provider || isBusy} onClick={() => ask(message.content, message)}>
                    Try again
                  </Button>
                </Banner>
              );
            }
            return <Answer key={message.id} text={message.content} sources={message.sources} home={home} />;
          })}
        </div>
      )}

      {chat.messages.length === 0 && fileCount === 0 && (
        <EmptyState
          icon="chat"
          title="No files to search yet"
          detail="Add files in the Inbox first, then ask about them here."
        />
      )}
      {chat.messages.length === 0 && !!fileCount && (
        <EmptyState
          icon="chat"
          title={`${count(fileCount, "file")} ready to search`}
          detail="Try one of these, or type your own question."
        >
          {SUGGESTIONS.map((suggestion) => (
            <Button key={suggestion} disabled={!provider} onClick={() => ask(suggestion)}>
              {suggestion}
            </Button>
          ))}
        </EmptyState>
      )}

      <div className={`sticky -bottom-12 -mb-12 bg-page pb-12 ${chat.messages.length ? "pt-5" : "pt-6"}`}>
        <form onSubmit={submit}>
          <TextField
            id="question"
            label="Ask about your files"
            placeholder="What did the lease say about pets?"
            value={question}
            onChange={(event) => setQuestion(event.target.value)}
            action={
              <Button type="submit" variant="primary" disabled={!provider || isBusy}>
                Ask
              </Button>
            }
          />
        </form>
        <ProviderNote provider={provider} onOpenSettings={onOpenSettings} />
      </div>
      <div ref={end} />
    </>
  );
}

function ProviderNote({ provider, onOpenSettings }: AskProps) {
  const link = (label: string) => (
    <button type="button" onClick={onOpenSettings} className="text-accent underline hover:text-ink">
      {label}
    </button>
  );

  return (
    <p className="mt-2 text-small text-muted">
      {!provider && <>AI needs to be set up before you can ask. {link("Open Settings")}</>}
      {provider?.runsLocally && "Using a local model. Your question and files stay on this Mac."}
      {provider && !provider.runsLocally && (
        <>
          Using {provider.label}. Your question and short excerpts are sent. {link("Use a local model instead")}
        </>
      )}
    </p>
  );
}
