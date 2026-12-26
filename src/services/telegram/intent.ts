import type { SavedMessage } from "../chats";
import { chat, parseJsonObject } from "../llm";

const MAX_TURNS = 6;
const MAX_TURN_LENGTH = 600;

export type Intent =
  | { action: "ask" }
  | { action: "talk"; reply: string }
  /** `details` says what to write, or which file or document to send. */
  | { action: "write" | "send"; details: string }
  | { action: "change"; document: string; details: string };

const PROMPT = `You are Kendall, a friendly assistant in a Telegram chat. The owner's files are on their Mac. You can answer questions from those files, write new documents and send them here as Word and PDF, and send files that are already on the Mac.

Decide what the owner's last message asks for. Reply with ONLY a JSON object, one of:
{"action": "ask"} for anything to answer here in the chat: a question, or to explain or sum up something, including from their files. Use this if unsure.
{"action": "write", "details": "..."} to create a document, essay, letter, report, PDF or Word file. The writer can't see this chat, so "details" must say everything it needs: the kind of document, the topic, and all wishes from earlier messages.
{"action": "change", "document": "...", "details": "..."} to change a document you wrote, such as making it shorter or funnier. "document" is its exact name from the list of documents you wrote, and "details" is only what to change.
{"action": "send", "details": "..."} to send something that already exists: a file on the Mac, or a document you wrote, also when it is wanted as a PDF or Word file. "details" is its exact name if this chat has it, and otherwise what the owner called it.
{"action": "talk", "reply": "..."} for a greeting, thanks or small talk, or a question about what you can do. "reply" is your short answer.

Go by what the owner says to do. "Summarize my contract" is "ask", "write a summary of my contract" is "write", and "send my contract" is "send".
"It" means what your last answer was about, which is the file named under that answer if there is one.
The list has only documents you wrote. When the owner wants a file of their own, such as "my contract", keep their words in "details", even if the list has a document about it.

If an earlier message of yours says you can't create or send files, that was wrong.

Example: after "Write an essay about bees" and an answer that didn't write it, "make it a pdf and send it" means {"action": "write", "details": "An essay about bees"}. If "Life of Bees" is in the list, it means {"action": "send", "details": "Life of Bees"}.`;

/** `documents` are the names of the documents Kendall wrote, newest first. */
export async function readIntent(
  message: string,
  history: Pick<SavedMessage, "role" | "content" | "sources">[],
  documents: string[],
  signal: AbortSignal,
): Promise<Intent> {
  const turns = history.slice(-MAX_TURNS).map(({ role, content, sources }) => {
    const files = [...new Set(sources.map((source) => source.filename))].join(", ");
    const text = content.slice(0, MAX_TURN_LENGTH);
    return `${role === "user" ? "Owner" : "You"}: ${text}${files && `\n(from the file ${files})`}`;
  });
  const list = documents.map((name) => `- ${name}`).join("\n") || "(none yet)";
  const prompt = `Documents you wrote, newest first:
${list}

The chat so far:
${turns.join("\n\n") || "(nothing yet)"}

The owner's last message:
${message}`;
  const { text } = await chat(
    "chat",
    {
      messages: [
        { role: "system", content: PROMPT },
        { role: "user", content: prompt },
      ],
      json: true,
      maxTokens: 800,
    },
    { signal },
  );
  return toIntent(text, message);
}

/** An answer that can't be used counts as a question. */
function toIntent(text: string, message: string): Intent {
  try {
    const { action, details, reply, document } = parseJsonObject<Record<string, unknown>>(text);
    if (action === "talk" && typeof reply === "string" && reply.trim()) return { action, reply };
    const wish = typeof details === "string" && details.trim() ? details : message;
    if (action === "write" || action === "send") return { action, details: wish };
    if (action === "change") return { action, document: String(document), details: wish };
  } catch {
    // Small local models sometimes write something else.
  }
  return { action: "ask" };
}
