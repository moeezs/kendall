import { RateLimitError } from "./types";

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
    throw new Error(signal.aborted ? `${service} took too long to answer.` : unreachable);
  }

  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    data = null;
  }
  if (!response.ok) throw toError(service, response, data);
  if (data === null) throw new Error(`${service} sent an answer Kendall couldn't read.`);
  return data as T;
}

function toError(service: string, { status }: Response, data: unknown): Error {
  const { error } = (data ?? {}) as { error?: string | { message?: string } };
  const detail = (typeof error === "string" ? error : error?.message) ?? "";

  if (status === 429) return new RateLimitError(`${service}'s usage limit was reached.`, parseWait(detail));
  if (status === 401 || status === 403) {
    return new Error(`${service} didn't accept this key. Copy it again from the ${service} console.`);
  }
  if (status === 404) return new Error(`${service} doesn't have this model. Choose another one in Settings.`);
  if (status >= 500) return new Error(`${service} is having problems right now.`);
  if (status === 413 || /context.*(length|window)|too (long|large)|reduce the length/i.test(detail)) {
    return new Error(`That's too much text for ${service} to read at once.`);
  }
  return new Error(detail ? `${service} said: ${detail}` : `${service} couldn't answer (${status}).`);
}
