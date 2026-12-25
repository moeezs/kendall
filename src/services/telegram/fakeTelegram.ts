import { vi } from "vitest";
import type { Update } from "./api";

export const TOKEN = "123456:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";
export const OWNER = 7;

interface Call {
  method: string;
  params: Record<string, string>;
  file?: File;
}

type Failure = { error_code: number; description?: string; parameters?: { retry_after: number } };
type Answer = Failure | "offline" | undefined;

/** Stands in for fetch and keeps updates until they are confirmed, like Telegram does. */
export function createFakeTelegram() {
  const calls: Call[] = [];
  let updates: Update[] = [];
  let wake = () => {};
  let polls = 0;
  const fake = {
    calls,
    mostPolls: 0,
    openPolls: () => polls,
    /** Makes calls fail while it returns something. */
    fail: (_method: string): Answer => undefined,
    sent: () => calls.filter((call) => call.method === "sendMessage").map((call) => call.params.text),
    files: () => calls.filter((call) => call.method === "sendDocument").map((call) => call.file!.name),
    push(...next: Update[]) {
      updates.push(...next);
      wake();
    },
  };

  async function waitForUpdate(seconds: number, signal: AbortSignal) {
    polls++;
    fake.mostPolls = Math.max(fake.mostPolls, polls);
    try {
      await new Promise<void>((resolve, reject) => {
        wake = resolve;
        setTimeout(resolve, seconds * 1000);
        signal.addEventListener("abort", () => reject(signal.reason));
      });
    } finally {
      polls--;
    }
  }

  async function answer(method: string, params: Record<string, string>, signal: AbortSignal) {
    if (method === "getFile") return { file_path: "documents/file_1" };
    if (method === "getMe") return { first_name: "Kendall", username: "kendall_bot" };
    if (method !== "getUpdates") return true;
    updates = updates.filter((update) => update.update_id >= Number(params.offset));
    if (updates.length === 0 && params.timeout !== "0") await waitForUpdate(Number(params.timeout), signal);
    return updates.slice(0, Number(params.limit));
  }

  const fetch = vi.fn(async (url: string, init: RequestInit) => {
    const signal = init.signal!;
    signal.throwIfAborted();
    if (url.includes("/file/bot")) return new Response("contents");
    const method = url.split("/").pop()!;
    const { document, ...params } = Object.fromEntries(init.body as FormData);
    calls.push({ method, params: params as Call["params"], file: document as File });
    const failure = fake.fail(method);
    if (failure === "offline") throw new TypeError(`Failed to fetch ${url}`);
    if (failure) return Response.json({ ok: false, description: "", ...failure });
    return Response.json({ ok: true, result: await answer(method, params as Call["params"], signal) });
  });
  return { fake, fetch };
}
