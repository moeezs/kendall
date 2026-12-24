import type { Source, Turn } from "./answers";
import { execute, select } from "./database";

export interface ChatSummary {
  id: string;
  title: string;
  questions: number;
  lastUsed: string;
}

export interface SavedMessage extends Turn {
  id: string;
  sources: Source[];
}

const TITLE_LENGTH = 40;

export function listChats() {
  return select<ChatSummary>(
    `SELECT chats.id, chats.title, COUNT(CASE WHEN messages.role = 'user' THEN 1 END) AS questions,
       COALESCE(MAX(messages.created_at), chats.created_at) AS lastUsed
     FROM chats LEFT JOIN messages ON messages.chat_id = chats.id
     WHERE chats.id != 'telegram-bot'
     GROUP BY chats.id ORDER BY lastUsed DESC`,
  );
}

/** Older versions saved only the paths of the sources. */
function parseSources(saved: string | null): Source[] {
  const sources: (Source | string)[] = saved ? JSON.parse(saved) : [];
  return sources.map((source) =>
    typeof source === "string" ? { path: source, filename: source.split("/").pop()!, page: null, quote: "" } : source,
  );
}

export async function getMessages(chatId: string): Promise<SavedMessage[]> {
  const rows = await select<Turn & { id: number; sources: string | null }>(
    "SELECT id, role, content, sources FROM messages WHERE chat_id = $1 ORDER BY id",
    [chatId],
  );
  return rows.map((row) => ({ ...row, id: String(row.id), sources: parseSources(row.sources) }));
}

function addMessage(chatId: string, { role, content }: Turn, sources: Source[] = []) {
  return execute("INSERT INTO messages (chat_id, role, content, sources) VALUES ($1, $2, $3, $4)", [
    chatId,
    role,
    content,
    JSON.stringify(sources),
  ]);
}

/** The first question creates the chat and names it. */
export async function saveQuestion(chatId: string, question: string) {
  const title = question.length > TITLE_LENGTH ? `${question.slice(0, TITLE_LENGTH).trimEnd()}…` : question;
  await execute("INSERT OR IGNORE INTO chats (id, title) VALUES ($1, $2)", [chatId, title]);
  await addMessage(chatId, { role: "user", content: question });
}

export function saveAnswer(chatId: string, answer: string, sources: Source[]) {
  return addMessage(chatId, { role: "ai", content: answer }, sources);
}

export async function deleteChat(chatId: string) {
  await execute("DELETE FROM messages WHERE chat_id = $1", [chatId]);
  await execute("DELETE FROM chats WHERE id = $1", [chatId]);
}
