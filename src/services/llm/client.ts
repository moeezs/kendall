import { getConfig, getModel, getProvider } from "./config";
import { LLMError, type ChatRequest, type ChatResult, type Job, type Provider } from "./types";

const MAX_TRIES = 3;
/** Longer waits are reported instead, so nothing hangs for minutes. */
const MAX_WAIT_MS = 65_000;

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Rough, and on the high side for English. */
export const estimateTokens = (text: string) => Math.ceil(text.length / 3.5);

async function requireProvider(): Promise<Provider> {
  const provider = await getProvider();
  if (!provider) throw new LLMError("not_set_up", "Set up AI in Settings first.");
  return provider;
}

/** The most tokens one request can use with the current provider, question and answer together. */
export async function maxRequestTokens(): Promise<number> {
  return (await requireProvider()).maxRequestTokens;
}

/** Requests to one model run one at a time, so a limit slows them down instead of failing them. */
const lanes = new Map<string, Promise<unknown>>();

function inLane<T>(lane: string, run: () => Promise<T>): Promise<T> {
  const result = (lanes.get(lane) ?? Promise.resolve()).then(run, run);
  lanes.set(lane, result.catch(() => {}));
  return result;
}

function describeWait(ms: number): string {
  const minutes = Math.ceil(ms / 60_000);
  if (minutes < 60) return `about ${minutes} minute${minutes === 1 ? "" : "s"}`;
  const hours = Math.round(minutes / 60);
  return `about ${hours} hour${hours === 1 ? "" : "s"}`;
}

/** Sends a request to the provider and model chosen for this job. */
export async function chat(job: Job, request: ChatRequest): Promise<ChatResult> {
  const provider = await requireProvider();
  const model = await getModel(provider, job);
  const config = await getConfig(provider);

  return inLane(`${provider.id}/${model}`, async () => {
    for (let attempt = 1; ; attempt++) {
      try {
        const result = await provider.chat(request, model, config);
        // Some local models print their thinking first.
        const text = result.text.replace(/^\s*<think>[\s\S]*?<\/think>/i, "").trim();
        if (!text) throw new LLMError("other", `${provider.label} sent an empty answer. Try again.`);
        return { ...result, text };
      } catch (err) {
        if (!(err instanceof LLMError) || err.kind !== "rate_limited") throw err;
        const wait = err.retryAfterMs ?? 5_000 * attempt;
        if (attempt >= MAX_TRIES || wait > MAX_WAIT_MS) {
          throw new LLMError(err.kind, `${err.message} Try again in ${describeWait(wait)}.`, wait);
        }
        await sleep(wait);
      }
    }
  });
}

/** Reads a JSON object from an answer, allowing for code fences around it. */
export function parseJsonObject(text: string): Record<string, unknown> {
  const body = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  let value: unknown;
  try {
    value = JSON.parse(body);
  } catch {
    value = null;
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new LLMError("other", "The AI's answer couldn't be understood.");
  }
  return value as Record<string, unknown>;
}
