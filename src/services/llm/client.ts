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

async function retryWhenLimited<T>(request: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await request();
    } catch (err) {
      if (!(err instanceof RateLimitError)) throw err;
      const wait = err.waitMs ?? 5_000 * attempt;
      if (attempt >= MAX_TRIES || wait > MAX_WAIT_MS) throw new Error(`${err.message} Try again later.`);
      await new Promise((resolve) => setTimeout(resolve, wait));
    }
  }
}

/** Sends a request to the provider and model chosen for this job. */
export async function chat(job: Job, request: ChatRequest): Promise<ChatResult> {
  const provider = await requireProvider();
  const model = await getModel(provider, job);
  const config = await getConfig(provider);

  const result = await retryWhenLimited(() => provider.chat(request, model, config));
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
