import { count } from "../lib/dates";
import { listFiles, searchPassages, type Passage } from "./files";
import { chat, type Message, type WaitControl } from "./llm";

const MAX_PASSAGES = 6;
const MAX_HISTORY = 10;
const MAX_HISTORY_LENGTH = 1500;

export interface Source {
  path: string;
  filename: string;
  page: number | null;
  /** Copied from the file. Empty if there is none to show. */
  quote: string;
}

export interface Turn {
  role: "user" | "ai";
  content: string;
}

const systemPrompt = (fileCount: number) =>
  `You are Kendall, a concise and friendly personal assistant with access to ${fileCount} indexed local files from the user's system.

Rules:
- Be brief and conversational. Avoid long essays or bullet-point dumps.
- When asked about the user's data, use the file context provided in the message to answer accurately.
- If the provided context is NOT relevant to the question, do NOT cite it. Just answer naturally. If the question is about something in their files and the context doesn't have it, answer with only NOT_FOUND.
- ONLY cite passages you actually used to form your answer. Don't mention passage numbers in the answer itself.
- Always end your response with USED_SOURCES: NONE, or with USED_SOURCES: followed by one line for each passage you used, giving its number and a short quote copied exactly from it, like this:
USED_SOURCES:
[2] "the exact words from passage 2"`;

function buildQuestion(question: string, passages: Passage[]): string {
  if (passages.length === 0) return question;
  const context = passages
    .map(({ filename, page, content }, i) => `[${i + 1}] ${filename}${page ? `, page ${page}` : ""}\n${content}`)
    .join("\n\n---\n\n");
  return `Context from my files:\n${context}\n\nQuestion: ${question}`;
}

function toMessage({ role, content }: Turn): Message {
  return { role: role === "user" ? "user" : "assistant", content: content.slice(0, MAX_HISTORY_LENGTH) };
}

/** The passage's own words that match the AI's quote, ignoring case and spacing. */
function findQuote(quote: string, passage: string): string {
  const words = quote
    .trim()
    .split(/\s+/)
    .map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  return quote.trim() ? (passage.match(new RegExp(words.join("\\s+"), "i"))?.[0] ?? "") : "";
}

function citedSources(cited: string, passages: Passage[]): Source[] {
  const sources = new Map<number, Source>();
  for (const [, number, quote = ""] of cited.matchAll(/\[(\d+)\](?:[\s:-]*["“](.*?)["”](?=\s*(?:$|[,;[])))?/gm)) {
    const passage = passages[Number(number) - 1];
    if (!passage || sources.has(Number(number))) continue;
    const { path, filename, page, content } = passage;
    sources.set(Number(number), { path, filename, page, quote: findQuote(quote, content) });
  }
  return [...sources.values()];
}

/** `history` is the earlier turns of this chat, without failed ones. */
export async function askFiles(
  question: string,
  history: Turn[] = [],
  onReading?: (filename: string) => void,
  control?: WaitControl,
) {
  const passages = await searchPassages(question, MAX_PASSAGES);
  const { length: fileCount } = await listFiles();
  const notFound = {
    answer: `I couldn't find that in your files. Kendall searched ${count(fileCount, "file")}.`,
    sources: [] as Source[],
  };
  // A follow-up such as "and when?" can match nothing, so only a first question stops here.
  if (passages.length === 0 && history.length === 0) return notFound;
  if (passages[0]) onReading?.(passages[0].filename);

  const messages: Message[] = [
    { role: "system", content: systemPrompt(fileCount) },
    ...history.slice(-MAX_HISTORY).map(toMessage),
    { role: "user", content: buildQuestion(question, passages) },
  ];
  const { text } = await chat("chat", { messages, maxTokens: 1500 }, control);

  const [answer, cited = ""] = text.split(/\**USED_SOURCES:?\**/i);
  if (answer.includes("NOT_FOUND")) return notFound;
  return { answer: answer.trim(), sources: citedSources(cited, passages) };
}
