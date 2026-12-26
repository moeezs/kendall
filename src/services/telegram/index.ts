import { untilAborted } from "../../lib/abort";
import { keepRunning } from "../../lib/native";
import { ensureKendallDirs } from "../../lib/paths";
import { getSetting, setSetting } from "../settings";
import { callTelegram, TelegramError, type Update } from "./api";
import { createChat } from "./chat";
import { COMMANDS, CURRENT_CHAT, handleUpdate, HELP, markHandled } from "./handle";
import { receiveUpdates } from "./updates";

export interface BotInfo {
  name: string;
  username: string;
}

/** off: turned off by the person. offline: retrying by itself. stopped, conflict, rejected: needs the person. */
export type BotStatus = "off" | "starting" | "on" | "offline" | "stopped" | "conflict" | "rejected";

/** `bot` is undefined until a phone is connected. `loaded` is false until the settings have been read. */
export interface TelegramState {
  loaded: boolean;
  bot?: BotInfo;
  status: BotStatus;
}

export class PairingExpired extends Error {}

interface Connection extends BotInfo {
  token: string;
  ownerId: number;
  on: boolean;
}

const CONNECTION = "telegram.bot";
const PAIRING_TIME = 10 * 60_000;
const CRASH_INTERVAL = 10 * 60_000;

let state: TelegramState = { loaded: false, status: "off" };
const listeners = new Set<() => void>();
let connection: Connection | undefined;
/** The only loop that asks Telegram for messages, whether to answer them or to pair a phone. */
let running: { controller: AbortController; ended: Promise<unknown> } | undefined;
let lastAction: Promise<unknown> = Promise.resolve();
let loading: Promise<void> | undefined;
let tests = new AbortController();

export function getTelegram(): TelegramState {
  return state;
}

export function onTelegramChanged(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

function setState(patch: Partial<TelegramState>) {
  state = { ...state, ...patch };
  listeners.forEach((listener) => listener());
}

/** Every action waits for the one before, so the last one called wins. */
function inOrder<T>(action: () => Promise<T>): Promise<T> {
  const result = lastAction.then(action);
  lastAction = result.catch(() => {});
  return result;
}

function setConnection(next?: Connection) {
  connection = next;
  setState({ bot: next && { name: next.name, username: next.username } });
}

async function save(next?: Connection) {
  await setSetting(CONNECTION, next ? JSON.stringify(next) : "");
  setConnection(next);
}

async function stayOpen(on: boolean) {
  await keepRunning(on).catch((err) => console.error("Failed to change the menu bar icon:", err));
}

async function stop() {
  running?.controller.abort();
  await running?.ended;
  running = undefined;
}

async function start(bot: Connection): Promise<AbortSignal> {
  await stop();
  setState({ status: "starting" });
  await stayOpen(true);
  const controller = new AbortController();
  running = { controller, ended: run(bot, controller.signal) };
  return controller.signal;
}

/** Answers until `signal` aborts or only the person can fix it. Never rejects. */
async function run(bot: Connection, signal: AbortSignal) {
  let lastCrash = -Infinity;
  while (true) {
    try {
      await answerUpdates(bot, signal);
    } catch (err) {
      if (signal.aborted) return;
      const code = err instanceof TelegramError ? err.code : undefined;
      if (code === 401 || code === 404) return setState({ status: "rejected" });
      if (code === 409) return setState({ status: "conflict" });
      console.error("The Telegram bot crashed:", err);
      if (Date.now() - lastCrash < CRASH_INTERVAL) return setState({ status: "stopped" });
      lastCrash = Date.now();
    }
  }
}

async function answerUpdates({ token, ownerId }: Connection, signal: AbortSignal) {
  const chat = createChat(token, ownerId, signal);
  chat.call("setMyCommands", { commands: JSON.stringify(COMMANDS) }).catch(() => {});
  for await (const update of receiveUpdates(token, signal, (status) => setState({ status }))) {
    try {
      await untilAborted(handleUpdate(update, ownerId, chat), signal);
    } catch (err) {
      signal.throwIfAborted();
      console.error("Failed to reply on Telegram:", err);
    }
  }
}

async function load() {
  const saved = await getSetting(CONNECTION);
  try {
    setConnection(saved ? JSON.parse(saved) : undefined);
  } catch {
    console.error("The saved Telegram bot can't be read, so it has to be set up again.");
  }
  if (connection?.on) {
    await ensureKendallDirs().catch((err) => console.error("Failed to open the Kendall folder:", err));
    await start(connection);
  }
  setState({ loaded: true });
}

/** Reads the saved settings and starts the bot if it was left on. Safe to call more than once. */
export function startTelegram(): Promise<void> {
  loading ??= inOrder(load).catch((err) => {
    loading = undefined;
    throw err;
  });
  return loading;
}

export function turnOn(): Promise<void> {
  return inOrder(async () => {
    if (!connection) throw new Error("Set up Telegram first.");
    if (["starting", "on", "offline"].includes(state.status)) return;
    await save({ ...connection, on: true });
    await start(connection);
  });
}

async function stopAnswering() {
  tests.abort(new Error("The test was stopped."));
  tests = new AbortController();
  await stop();
  setState({ status: "off" });
  await stayOpen(false);
}

/** Resolves once nothing more will be sent. */
export function turnOff(): Promise<void> {
  return inOrder(async () => {
    await stopAnswering();
    if (connection) await save({ ...connection, on: false });
  });
}

/** Stops the bot and forgets its token and owner. */
export function disconnect(): Promise<void> {
  return inOrder(async () => {
    await stopAnswering();
    await setSetting(CURRENT_CHAT, "");
    await save(undefined);
  });
}

/** Works while the bot is off too. Throws an Error with a readable message. */
export async function sendTest(): Promise<void> {
  if (!connection) throw new Error("Set up Telegram first.");
  const { token, ownerId } = connection;
  await createChat(token, ownerId, tests.signal, []).say("This is a test. Kendall can reach your phone.");
}

/** Throws an Error with a readable message. */
export async function checkToken(token: string): Promise<BotInfo> {
  const trimmed = token.trim();
  if (!/^\d+:[\w-]{30,}$/.test(trimmed)) {
    throw new Error("That doesn't look like a bot token. Copy all of it from BotFather's message.");
  }
  const { signal } = new AbortController();
  const me = await callTelegram<{ first_name: string; username: string }>(trimmed, "getMe", {}, signal);
  return { name: me.first_name, username: me.username };
}

export function newPairingCode(): string {
  return [...crypto.getRandomValues(new Uint8Array(16))].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function pairingLink(bot: BotInfo, code: string): string {
  return `https://t.me/${bot.username}?start=${code}`;
}

/** Resolves with the update that brought the code, from a private chat. */
async function waitForCode(token: string, code: string, signal: AbortSignal): Promise<Update> {
  for await (const update of receiveUpdates(token, signal)) {
    const { message } = update;
    if (message?.from && message.chat.type === "private" && message.text === `/start ${code}`) return update;
  }
  throw new Error("Pairing ended.");
}

/**
 * Resolves once a phone sent the code; the bot is then saved and on. Rejects with PairingExpired
 * after 10 minutes, or with a readable Error. Aborting rejects quietly.
 */
export async function pair(token: string, bot: BotInfo, code: string, signal: AbortSignal): Promise<void> {
  const controller = new AbortController();
  const abort = () => controller.abort();
  const timer = setTimeout(() => controller.abort(new PairingExpired("This code has expired.")), PAIRING_TIME);
  signal.addEventListener("abort", abort);
  if (signal.aborted) abort();
  try {
    // Wrapped in an object, so the actions after this one don't wait for the phone.
    const { phone } = await inOrder(async () => {
      controller.signal.throwIfAborted();
      if (connection) throw new Error("Disconnect the other bot first.");
      await stop();
      const phone = waitForCode(token, code, controller.signal);
      running = { controller, ended: phone.catch(() => {}) };
      return { phone };
    });
    const { update_id, message } = await phone;
    const ownerId = message!.from!.id;

    await inOrder(async () => {
      controller.signal.throwIfAborted();
      await markHandled(update_id);
      const next = { ...bot, token, ownerId, on: true };
      await save(next);
      if (controller.signal.aborted) {
        await save(undefined);
        controller.signal.throwIfAborted();
      }
      const answering = await start(next);
      // Not waited for, because the bot is connected even if this can't be sent.
      createChat(token, ownerId, answering)
        .say(`You're connected.\n\n${HELP}`)
        .catch((err) => {
          if (!answering.aborted) console.error("Failed to welcome the phone:", err);
        });
    });
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", abort);
  }
}
