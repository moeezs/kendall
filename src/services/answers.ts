import { buildHistory, type HistoryMessage } from "../lib/chatHistory";
import { getAllFiles, type IndexedFile } from "./database";
import { chat, type Message } from "./llm";
import { searchFiles } from "./search";

const MAX_SOURCES = 3;
const MAX_EXCERPT = 1500;

const systemPrompt = (
  fileCount: number,
) => `You are Kendall, a concise and friendly personal assistant with access to ${fileCount} indexed local files from the user's system.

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

function toMessage({ role, content }: HistoryMessage): Message {
  return { role: role === "user" ? "user" : "assistant", content: content.slice(0, MAX_EXCERPT) };
}

/** Separates the answer from the USED_SOURCES line that the prompt asks for. */
function splitSources(text: string): { answer: string; sources: string[] } {
  const match = text.match(/USED_SOURCES:\s*(.+)/i);
  if (!match) return { answer: text, sources: [] };

  const list = match[1].trim();
  const sources =
    list.toUpperCase() === "NONE"
      ? []
      : list
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean);
  return { answer: text.replace(/\n?USED_SOURCES:\s*.+/i, "").trim(), sources };
}

export async function askFiles(question: string, history: HistoryMessage[] = []) {
  const files = await searchFiles(question, MAX_SOURCES);
  const { length: fileCount } = await getAllFiles();

  const { text } = await chat("chat", {
    messages: [
      { role: "system", content: systemPrompt(fileCount) },
      ...buildHistory(history).map(toMessage),
      { role: "user", content: buildQuestion(question, files) },
    ],
    maxTokens: 1500,
  });

  const { answer, sources } = splitSources(text);
  const citedFiles = files.filter((file) =>
    sources.some((source) => file.filename.includes(source) || source.includes(file.filename)),
  );
  return { answer, sourcePaths: citedFiles.map((file) => file.path) };
}
