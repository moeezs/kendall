import { exists, readFile, stat } from "@tauri-apps/plugin-fs";
import { describeError } from "../../lib/errors";
import { askFiles } from "../answers";
import { getMessages, saveAnswer, saveQuestion } from "../chats";
import { listFiles, searchPassages } from "../files";
import { getProvider } from "../llm";
import { getSetting, setSetting } from "../settings";
import type { TelegramMessage, Update } from "./api";
import type { Chat, FileButton } from "./chat";
import { readIntent, type Intent } from "./intent";
import { receiveFile } from "./receive";
import { writeInProject } from "./write";

const MAX_BUTTONS = 5;
const MAX_FOUND = 10;
const MAX_UPLOAD = 50 * 1024 * 1024;
const LAST_HANDLED = "telegram.handled";
export const CURRENT_CHAT = "telegram.chat";

export const HELP = `Ask me anything about your files.

Say "write an essay about bees" and you get a Word file and a PDF.
Say "send me my lease" and you get the file.
Send a file or photo and Kendall files it on your Mac.
/new starts a new chat.`;

export const COMMANDS = [
  { command: "write", description: "Write a document" },
  { command: "new", description: "Start a new chat" },
  { command: "help", description: "What Kendall can do" },
];

/** An update cut off by turning the bot off arrives again, and must not start over. */
export const markHandled = (updateId: number) => setSetting(LAST_HANDLED, String(updateId));

async function hasAI(chat: Chat): Promise<boolean> {
  if (await getProvider()) return true;
  await chat.say("Kendall has no AI set up yet. Open Kendall on your Mac and set one up in Settings.");
  return false;
}

async function currentChatId(): Promise<string> {
  const saved = await getSetting(CURRENT_CHAT);
  if (saved) return saved;
  const id = crypto.randomUUID();
  await setSetting(CURRENT_CHAT, id);
  return id;
}

async function buttonsFor(sources: { path: string }[]): Promise<FileButton[]> {
  const files = await listFiles();
  return [...new Set(sources.map((source) => source.path))]
    .flatMap((path) => files.find((file) => file.path === path) ?? [])
    .slice(0, MAX_BUTTONS)
    .map((file) => ({ text: `Send ${file.filename}`, callback_data: String(file.id) }));
}

/** Works out what a message asks for, does it, and keeps both sides in the chat. `/write` already says what it is. */
async function reply(message: string, chat: Chat, known?: Intent) {
  if (!(await hasAI(chat))) return;
  const chatId = await currentChatId();
  const messages = await getMessages(chatId);
  const history = messages.filter(({ role }, i) => role === "ai" || messages[i + 1]?.role === "ai");
  await saveQuestion(chatId, message);

  const intent = known ?? (await readIntent(message, history, chat.signal));
  if (intent.action === "write") {
    await saveAnswer(chatId, await writeInProject(intent.details, chat), []);
  } else if (intent.action === "send") {
    await saveAnswer(chatId, await findAndSend(intent.details, chat), []);
  } else if (intent.action === "talk") {
    await saveAnswer(chatId, intent.reply, []);
    await chat.say(intent.reply);
  } else {
    const { answer: text, sources } = await askFiles(message, history, undefined, { signal: chat.signal });
    const answer = text || "The AI gave no answer. Try asking in another way.";
    await saveAnswer(chatId, answer, sources);
    const from = new Set(sources.map(({ filename, page }) => `From: ${filename}${page ? `, page ${page}` : ""}`));
    await chat.say([answer, [...from].join("\n")].filter(Boolean).join("\n\n"), await buttonsFor(sources));
  }
}

/** Sends the file if only one fits, and otherwise asks which. Returns what it said. */
async function findAndSend(description: string, chat: Chat): Promise<string> {
  const named = (await listFiles()).filter(({ filename }) => description.toLowerCase().includes(filename.toLowerCase()));
  const buttons = await buttonsFor(named.length > 0 ? named : await searchPassages(description, MAX_FOUND));
  if (buttons.length === 1) {
    await sendSavedFile(buttons[0].callback_data, chat);
    return buttons[0].text.replace("Send", "Sent");
  }
  const text =
    buttons.length > 0 ? "Which one should I send?" : "I couldn't find that file. Only files Kendall has filed can be sent.";
  await chat.say(text, buttons);
  return text;
}

async function sendSavedFile(id: string | undefined, chat: Chat) {
  const file = (await listFiles()).find((other) => String(other.id) === id);
  if (!file || !(await exists(file.path))) return chat.say("That file isn't there any more.");
  if ((await stat(file.path)).size > MAX_UPLOAD) {
    return chat.say(`${file.filename} is over 50 MB, the most a bot can send. Open it on your Mac instead.`);
  }
  await chat.sendFile(file.filename, await readFile(file.path));
}

async function handleMessage(message: TelegramMessage, chat: Chat) {
  if (!message.text) return chat.say("Kendall can take questions, files and photos.");

  const [, command, text] = message.text.match(/^\/(\w+)(?:@\w+)?\s*([\s\S]*)$/) ?? [];
  if (!command) return reply(message.text, chat);
  if (command === "new") {
    await setSetting(CURRENT_CHAT, "");
    return chat.say("Started a new chat. The last one is under Past chats in Kendall.");
  }
  if (command === "write") {
    if (!text) return chat.say("Say what to write after the command, like this:\n/write a summary of my lease");
    return reply(message.text, chat, { action: "write", details: text });
  }
  await chat.say(HELP);
}

/** Answers the owner in their private chat, and ignores everyone else. A failure is told to the owner. */
export async function handleUpdate({ update_id, message, callback_query }: Update, ownerId: number, chat: Chat) {
  const from = message?.from ?? callback_query?.from;
  const place = message?.chat ?? callback_query?.message?.chat;
  if (from?.id !== ownerId || place?.type !== "private") return;

  try {
    if ((await getSetting(LAST_HANDLED)) === String(update_id)) return;
    chat.signal.throwIfAborted();
    // A file is only done with once it is saved, so turning off during the download doesn't lose it.
    const hasFile = message?.document || message?.photo;
    if (!hasFile) await markHandled(update_id);
    await chat.whileTyping(async () => {
      if (hasFile) return receiveFile(message!, chat, () => markHandled(update_id));
      if (message) return handleMessage(message, chat);
      await chat.call("answerCallbackQuery", { callback_query_id: callback_query!.id }).catch(() => {});
      await sendSavedFile(callback_query!.data, chat);
    });
  } catch (err) {
    chat.signal.throwIfAborted();
    console.error("Failed to answer on Telegram:", err);
    await chat.say(`That didn't work. ${describeError(err)}`);
  }
}
