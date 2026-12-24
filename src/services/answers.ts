import { getAllFiles, type IndexedFile } from "./database";
import { chat, type Message } from "./llm";
import { searchFiles } from "./search";

const MAX_SOURCES = 3;
const MAX_EXCERPT = 1500;
const MAX_HISTORY = 10;

export interface ChatMessage {
  role: "user" | "ai";
  content: string;
  sources?: string[];
  isError?: boolean;
}

const systemPrompt = (fileCount: number) =>
  `You are Kendall, a concise and friendly personal assistant with access to ${fileCount} indexed local files from the user's system.

Rules:
- Be brief and conversational. Avoid long essays or bullet-point dumps.
- When asked about the user's data, use the file context provided in the message to answer accurately.
- If the provided context is NOT relevant to the question, do NOT cite it. Just answer naturally or say you couldn't find it.
- ONLY reference files you actually used to form your answer.
- Always end your response with exactly this line (no exceptions): USED_SOURCES: <comma-separated filenames you cited> or USED_SOURCES: NONE`;

function buildQuestion(question: string, files: IndexedFile[]): string {
  if (files.length === 0) return question;
  const excerpts = files
    .map((file) => `[Source: ${file.filename}]\n${(file.content ?? "").slice(0, MAX_EXCERPT)}`)
    .join("\n\n---\n\n");
  return `Context from my files:\n${excerpts}\n\nQuestion: ${question}`;
}

function toMessage({ role, content }: ChatMessage): Message {
  return { role: role === "user" ? "user" : "assistant", content: content.slice(0, MAX_EXCERPT) };
}

export async function askFiles(question: string, history: ChatMessage[] = []) {
  const files = await searchFiles(question, MAX_SOURCES);
  const { length: fileCount } = await getAllFiles();

  const recentMessages = history.filter((message) => !message.isError).slice(-MAX_HISTORY);

  const { text } = await chat("chat", {
    messages: [
      { role: "system", content: systemPrompt(fileCount) },
      ...recentMessages.map(toMessage),
      { role: "user", content: buildQuestion(question, files) },
    ],
    maxTokens: 1500,
  });

  const sourcesLine = /\n?USED_SOURCES:(.*)/i;
  const cited = text.match(sourcesLine)?.[1] ?? "";
  return {
    answer: text.replace(sourcesLine, "").trim(),
    sourcePaths: files.filter((file) => cited.includes(file.filename)).map((file) => file.path),
  };
}
