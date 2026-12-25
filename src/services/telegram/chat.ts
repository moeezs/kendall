import { sleep } from "../../lib/abort";
import { callTelegram, downloadFile, Unreachable } from "./api";

const MAX_LENGTH = 4096;
const TYPING_INTERVAL = 4_000;
const RETRY_DELAYS = [1_000, 3_000, 10_000, 30_000];

export interface FileButton {
  text: string;
  callback_data: string;
}

function cutPoint(text: string, max: number): number {
  const head = text.slice(0, max + 1);
  for (const separator of ["\n\n", "\n"]) {
    const at = head.lastIndexOf(separator);
    if (at > 0 && at <= max) return at;
  }
  // Don't cut an emoji or other surrogate pair in half.
  const last = text.charCodeAt(max - 1);
  return last >= 0xd800 && last <= 0xdbff ? max - 1 : max;
}

/** Splits on paragraphs, then lines, then anywhere. No part is blank or over `max`. */
export function splitMessage(text: string, max = MAX_LENGTH): string[] {
  const parts: string[] = [];
  let rest = text;
  while (rest.length > max) {
    const at = cutPoint(rest, max);
    parts.push(rest.slice(0, at));
    rest = rest.slice(at).replace(/^\n+/, "");
  }
  return [...parts, rest].filter((part) => part.trim());
}

export type Chat = ReturnType<typeof createChat>;

/** The private chat with the owner. Sends nothing once `signal` has aborted. */
export function createChat(token: string, ownerId: number, signal: AbortSignal, retryDelays = RETRY_DELAYS) {
  const chat_id = String(ownerId);
  const call = (method: string, params: Record<string, string> | FormData) =>
    callTelegram(token, method, params, signal);

  /** Rides out a short loss of connection. */
  async function retrying<T>(work: () => Promise<T>): Promise<T> {
    for (const delay of retryDelays) {
      try {
        return await work();
      } catch (err) {
        if (!(err instanceof Unreachable)) throw err;
        await sleep(delay, signal);
      }
    }
    return work();
  }

  async function say(text: string, buttons: FileButton[] = []) {
    const parts = splitMessage(text);
    for (const [i, part] of parts.entries()) {
      const params: Record<string, string> = { chat_id, text: part };
      if (buttons.length > 0 && i === parts.length - 1) {
        params.reply_markup = JSON.stringify({ inline_keyboard: buttons.map((button) => [button]) });
      }
      await retrying(() => call("sendMessage", params));
    }
  }

  async function sendFile(name: string, data: BlobPart) {
    const form = new FormData();
    form.append("chat_id", chat_id);
    form.append("document", new Blob([data]), name);
    await retrying(() => call("sendDocument", form));
  }

  async function whileTyping(work: () => Promise<void>) {
    const type = () => void call("sendChatAction", { chat_id, action: "typing" }).catch(() => {});
    type();
    const timer = setInterval(type, TYPING_INTERVAL);
    try {
      await work();
    } finally {
      clearInterval(timer);
    }
  }

  const download = (fileId: string) => retrying(() => downloadFile(token, fileId, signal));

  return { signal, call, say, sendFile, whileTyping, download };
}
