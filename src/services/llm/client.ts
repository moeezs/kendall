import { getConfig, getModel, getProvider } from "./config";
import { LLMError, type ChatRequest, type ChatResult, type Job, type Provider } from "./types";

const MAX_TRIES = 3;
const MAX_WAIT_MS = 65_000;

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

const CHARS_PER_TOKEN = 3.5;

export const estimateTokens = (text: string) => Math.ceil(text.length / CHARS_PER_TOKEN);

async function requireProvider(): Promise<Provider> {
  const provider = await getProvider();
  if (!provider) throw new LLMError("not_set_up", "Set up AI in Settings first.");
  return provider;
}

export async function maxRequestTokens(): Promise<number> {
  return (await requireProvider()).maxRequestTokens;
}

const lastRequests = new Map<string, Promise<unknown>>();

/** Runs requests to the same model one at a time, so they don't hit its usage limit together. */
function runInTurn<T>(model: string, request: () => Promise<T>): Promise<T> {
  const previous = lastRequests.get(model) ?? Promise.resolve();
  const result = previous.then(request);
  lastRequests.set(
    model,
    result.catch(() => {}),
  );
  return result;
}

function describeWait(ms: number): string {
  const minutes = Math.ceil(ms / 60_000);
  if (minutes < 60) return `about ${minutes} minute${minutes === 1 ? "" : "s"}`;
  const hours = Math.round(minutes / 60);
  return `about ${hours} hour${hours === 1 ? "" : "s"}`;
}

function removeThinking(text: string): string {
  return text.replace(/^\s*<think>[\s\S]*?<\/think>/i, "").trim();
}

async function retryWhenLimited<T>(request: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await request();
    } catch (err) {
      if (!(err instanceof LLMError) || err.kind !== "rate_limited") throw err;
      const wait = err.retryAfterMs ?? 5_000 * attempt;
      if (attempt >= MAX_TRIES || wait > MAX_WAIT_MS) {
        throw new LLMError(err.kind, `${err.message} Try again in ${describeWait(wait)}.`, wait);
      }
      await sleep(wait);
    }
  }
}

/** Sends a request to the provider and model chosen for this job. */
export async function chat(job: Job, request: ChatRequest): Promise<ChatResult> {
  const provider = await requireProvider();
  const model = await getModel(provider, job);
  const config = await getConfig(provider);

  return runInTurn(`${provider.id}/${model}`, () =>
    retryWhenLimited(async () => {
      const result = await provider.chat(request, model, config);
      const text = removeThinking(result.text);
      if (!text) throw new LLMError("other", `${provider.label} sent an empty answer. Try again.`);
      return { ...result, text };
    }),
  );
}

export function parseJsonObject(text: string): Record<string, unknown> {
  const withoutCodeFence = text
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "");
  let value: unknown;
  try {
    value = JSON.parse(withoutCodeFence);
  } catch {
    value = null;
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new LLMError("other", "The AI's answer couldn't be understood.");
  }
  return value as Record<string, unknown>;
}
