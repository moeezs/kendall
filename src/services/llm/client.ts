import { getConfig, getModel, getProvider } from "./config";
import { RateLimitError, type ChatRequest, type ChatResult, type Job, type Provider } from "./types";

const MAX_TRIES = 3;
const MAX_WAIT_MS = 65_000;
const CHARS_PER_TOKEN = 3.5;

export const estimateTokens = (text: string) => Math.ceil(text.length / CHARS_PER_TOKEN);

async function requireProvider(): Promise<Provider> {
  const provider = await getProvider();
  if (!provider) throw new Error("Set up AI in Settings first.");
  return provider;
}

export async function maxRequestTokens(): Promise<number> {
  return (await requireProvider()).maxRequestTokens;
}

export interface WaitControl {
  /** Stops before the next request, or during a wait. */
  signal?: AbortSignal;
  /** Called with the wait when the service is rate limiting, and with nothing when the wait is over. */
  onWait?: (ms?: number) => void;
}

function sleep(ms: number, signal?: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => {
      clearTimeout(timer);
      reject(signal.reason);
    });
  });
}

async function retryWhenLimited<T>(request: () => Promise<T>, { signal, onWait }: WaitControl): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    signal?.throwIfAborted();
    try {
      return await request();
    } catch (err) {
      if (!(err instanceof RateLimitError)) throw err;
      const wait = err.waitMs ?? 5_000 * attempt;
      if (attempt >= MAX_TRIES || wait > MAX_WAIT_MS) {
        throw new RateLimitError(`${err.message} Try again later.`, wait);
      }
      onWait?.(wait);
      await sleep(wait, signal);
      onWait?.();
    }
  }
}

/** Sends a request to the provider and model chosen for this job. */
export async function chat(job: Job, request: ChatRequest, control: WaitControl = {}): Promise<ChatResult> {
  const provider = await requireProvider();
  const model = await getModel(provider, job);
  const config = await getConfig(provider);

  const result = await retryWhenLimited(() => provider.chat(request, model, config), control);
  const withoutThinking = result.text.replace(/^\s*<think>[\s\S]*?<\/think>/i, "");
  const text = withoutThinking.trim();
  if (!text) throw new Error(`${provider.label} sent an empty answer. Try again.`);
  return { ...result, text };
}

/** Ignores anything the AI wrote around the object, such as a code fence. */
export function parseJsonObject<T>(text: string): T {
  try {
    return JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1));
  } catch {
    throw new Error("The AI's answer couldn't be understood.");
  }
}
