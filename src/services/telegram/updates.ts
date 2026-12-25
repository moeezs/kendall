import { sleep } from "../../lib/abort";
import { callTelegram, TelegramError, Unreachable, type Update } from "./api";

const POLL_SECONDS = 25;
const MAX_BACKOFF = 30_000;
const CONFLICT_DELAY = 3_000;
const MAX_CONFLICTS = 3;

/**
 * Yields updates one at a time and rides out lost connections. Asking for the next one tells
 * Telegram that the last one is done with. Only ends by throwing.
 */
export async function* receiveUpdates(
  token: string,
  signal: AbortSignal,
  onStatus: (status: "on" | "offline") => void = () => {},
): AsyncGenerator<Update> {
  let offset = 0;
  let failures = 0;
  let conflicts = 0;
  let connected = false;

  while (true) {
    let updates: Update[];
    try {
      if (!connected) await callTelegram(token, "deleteWebhook", {}, signal);
      const params = {
        offset: String(offset),
        limit: "1",
        // The first answer comes at once, to show that it works.
        timeout: String(connected ? POLL_SECONDS : 0),
        allowed_updates: '["message","callback_query"]',
      };
      updates = await callTelegram(token, "getUpdates", params, signal, (POLL_SECONDS + 10) * 1000);
    } catch (err) {
      if (err instanceof Unreachable) {
        connected = false;
        onStatus("offline");
        await sleep(Math.min(MAX_BACKOFF, 1000 * 2 ** failures++), signal);
      } else if (err instanceof TelegramError && err.code === 409 && conflicts++ < MAX_CONFLICTS) {
        // Our own last poll can still be open on Telegram's side for a moment.
        await sleep(CONFLICT_DELAY, signal);
      } else throw err;
      continue;
    }
    connected = true;
    failures = 0;
    conflicts = 0;
    onStatus("on");
    for (const update of updates) {
      offset = update.update_id + 1;
      yield update;
    }
  }
}
