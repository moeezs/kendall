import { LLMError } from "./types";

/** Reads waits such as "7.66s", "2m59.5s" or "1h2m" from an error message. */
export function parseWait(message: string): number | undefined {
  const match = message.match(/try again in ((?:[\d.]+(?:ms|h|m|s))+)/i);
  if (!match) return undefined;
  const unit: Record<string, number> = { ms: 1, s: 1000, m: 60_000, h: 3_600_000 };
  let total = 0;
  for (const [, amount, name] of match[1].matchAll(/([\d.]+)(ms|h|m|s)/gi)) {
    total += parseFloat(amount) * unit[name.toLowerCase()];
  }
  return Math.ceil(total);
}

interface JsonRequest {
  url: string;
  service: string;
  headers?: Record<string, string>;
  body?: unknown;
  timeoutMs: number;
  unreachable: string;
}

/** Sends a request and turns every failure into an LLMError. */
export async function requestJson<T>({ url, service, headers, body, timeoutMs, unreachable }: JsonRequest): Promise<T> {
  const signal = AbortSignal.timeout(timeoutMs);
  let response: Response;
  let text: string;
  try {
    response = await fetch(url, {
      method: body === undefined ? "GET" : "POST",
      headers: body === undefined ? headers : { "Content-Type": "application/json", ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal,
    });
    text = await response.text();
  } catch {
    throw new LLMError("unreachable", signal.aborted ? `${service} took too long to answer.` : unreachable);
  }

  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    data = null;
  }
  if (!response.ok) throw toError(service, response, data);
  if (data === null) throw new LLMError("other", `${service} sent an answer Kendall couldn't read.`);
  return data as T;
}

function toError(service: string, response: Response, data: unknown): LLMError {
  const error = (data as { error?: unknown } | null)?.error;
  const detail =
    typeof error === "string" ? error : ((error as { message?: string } | undefined)?.message ?? "");

  switch (response.status) {
    case 401:
    case 403:
      return new LLMError("bad_key", `${service} didn't accept this API key. Check that you copied all of it.`);
    case 404:
      return new LLMError("model_missing", `${service} doesn't have this model. Choose another one in Settings.`);
    case 413:
      return new LLMError("too_long", `That's too much text for ${service} to read at once.`);
    case 429: {
      const header = Number(response.headers.get("retry-after"));
      const wait = parseWait(detail) ?? (header > 0 ? header * 1000 : undefined);
      return new LLMError("rate_limited", `${service}'s usage limit was reached.`, wait);
    }
  }
  if (response.status >= 500) return new LLMError("unreachable", `${service} is having problems right now.`);
  if (/context.*(length|window)|too (long|large)|reduce the length/i.test(detail)) {
    return new LLMError("too_long", `That's too much text for ${service} to read at once.`);
  }
  return new LLMError("other", detail ? `${service} said: ${detail}` : `${service} couldn't answer (${response.status}).`);
}
