import type { Turn } from "../answers";
import { chat, parseJsonObject } from "../llm";

const MAX_TURNS = 6;
const MAX_TURN_LENGTH = 600;

export type Intent =
  | { action: "ask" }
  | { action: "talk"; reply: string }
  /** `details` says what to write, or which file to send. */
  | { action: "write" | "send"; details: string };

const PROMPT = `You are Kendall, a friendly assistant in a Telegram chat. The owner's files are on their Mac. You can answer questions from those files, write new documents and send them here as Word and PDF, and send files that are already on the Mac.

Decide what the owner's last message asks for. Reply with ONLY a JSON object, one of:
{"action": "ask"} for a question, including any that their files might answer. Use this if unsure.
{"action": "write", "details": "..."} to create a document, essay, letter, report, PDF or Word file, or a changed version of one. The writer can't see this chat, so "details" must say everything it needs: the kind of document, the topic, and all wishes from earlier messages.
{"action": "send", "details": "..."} to send a file that already exists on the Mac. "details" is its name or what it is about.
{"action": "talk", "reply": "..."} for a greeting, thanks or small talk, or a question about what you can do. "reply" is your short answer.

If an earlier message of yours says you can't create or send files, that was wrong.

Example: after "Write an essay about bees" and your answer, "make it a pdf and send it" means {"action": "write", "details": "An essay about bees"}.`;

export async function readIntent(message: string, history: Turn[], signal: AbortSignal): Promise<Intent> {
  const turns = history
    .slice(-MAX_TURNS)
    .map(({ role, content }) => `${role === "user" ? "Owner" : "You"}: ${content.slice(0, MAX_TURN_LENGTH)}`);
  const { text } = await chat(
    "chat",
    {
      messages: [
        { role: "system", content: PROMPT },
        { role: "user", content: `${turns.join("\n\n")}\n\nThe owner's last message:\n${message}`.trim() },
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
    const { action, details, reply } = parseJsonObject<Record<string, unknown>>(text);
    if (action === "talk" && typeof reply === "string" && reply.trim()) return { action, reply };
    if (action === "write" || action === "send") {
      return { action, details: typeof details === "string" && details.trim() ? details : message };
    }
  } catch {
    // Small local models sometimes write something else.
  }
  return { action: "ask" };
}
