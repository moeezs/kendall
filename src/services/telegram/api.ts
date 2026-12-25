import { sleep } from "../../lib/abort";

const REQUEST_TIMEOUT = 30_000;
const FILE_TIMEOUT = 5 * 60_000;
const MAX_WAIT = 60;

/** Telegram answered, but refused. */
export class TelegramError extends Error {
  constructor(
    readonly code: number,
    description: string,
  ) {
    super(describe(code, description));
  }
}

/** No useful answer, so trying again later can help. */
export class Unreachable extends Error {}

interface User {
  id: number;
}

interface TelegramFile {
  file_id: string;
  file_size?: number;
}

export interface TelegramMessage {
  /** In seconds. */
  date: number;
  from?: User;
  chat: { type: string };
  text?: string;
  document?: TelegramFile & { file_name?: string };
  /** The same photo in several sizes, largest last. */
  photo?: TelegramFile[];
}

export interface Update {
  update_id: number;
  message?: TelegramMessage;
  callback_query?: { id: string; from: User; data?: string; message?: { chat: { type: string } } };
}

type Reply =
  | { ok: true; result: unknown }
  | { ok: false; error_code: number; description: string; parameters?: { retry_after?: number } };

function describe(code: number, description: string): string {
  if (code === 401 || code === 404) return "Telegram didn't accept this token. Copy it again from BotFather.";
  if (code === 403) return "Your bot can't message you. Open it in Telegram and press Start.";
  if (code === 409) return "This bot is already running somewhere else. Stop it there first.";
  return `Telegram said: ${description}`;
}

/** Errors never mention the address, because it holds the token. */
async function request<T>(
  url: string,
  init: RequestInit,
  read: (response: Response) => Promise<T>,
  signal: AbortSignal,
  timeoutMs: number,
): Promise<T> {
  signal.throwIfAborted();
  // AbortSignal.any would do this, but macOS 13 doesn't have it.
  const controller = new AbortController();
  const abort = () => controller.abort();
  const timer = setTimeout(abort, timeoutMs);
  signal.addEventListener("abort", abort);
  try {
    return await read(await fetch(url, { ...init, signal: controller.signal }));
  } catch {
    signal.throwIfAborted();
    throw new Unreachable("Telegram can't be reached. Check your internet connection.");
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", abort);
  }
}

/** Sends nothing once `signal` has aborted. */
export async function callTelegram<T>(
  token: string,
  method: string,
  params: Record<string, string> | FormData,
  signal: AbortSignal,
  timeoutMs = params instanceof FormData ? FILE_TIMEOUT : REQUEST_TIMEOUT,
): Promise<T> {
  // Telegram refuses the CORS check that a JSON body would cause.
  const body = params instanceof FormData ? params : new URLSearchParams(params);
  const url = `https://api.telegram.org/bot${token}/${method}`;
  while (true) {
    const reply: Reply = await request(url, { method: "POST", body }, (res) => res.json(), signal, timeoutMs);
    if (reply.ok) return reply.result as T;
    const wait = reply.parameters?.retry_after ?? 0;
    if (reply.error_code >= 500 || wait > MAX_WAIT) throw new Unreachable("Telegram is busy. Try again later.");
    if (!wait) throw new TelegramError(reply.error_code, reply.description);
    await sleep(wait * 1000, signal);
  }
}

export async function downloadFile(token: string, fileId: string, signal: AbortSignal): Promise<Uint8Array> {
  const { file_path } = await callTelegram<{ file_path: string }>(token, "getFile", { file_id: fileId }, signal);
  const read = async (response: Response) => {
    if (!response.ok) throw new Error();
    return new Uint8Array(await response.arrayBuffer());
  };
  return request(`https://api.telegram.org/file/bot${token}/${file_path}`, {}, read, signal, FILE_TIMEOUT);
}
