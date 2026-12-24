import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const store = vi.hoisted(() => new Map<string, string>());
vi.mock("../settings", () => ({
  getSetting: async (key: string) => store.get(key) ?? "",
  setSetting: async (key: string, value: string) => void store.set(key, value),
}));

import { chat, onAIChanged, PROVIDERS, saveConfig, saveModel, saveProvider, type Provider } from ".";
import { parseWait } from "./http";

const fetchMock = vi.fn();
const reply = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(typeof body === "string" ? body : JSON.stringify(body), { status, headers });
const sent = (call = 0) => JSON.parse(fetchMock.mock.calls[call][1].body);

/** A successful chat answer and model list, in each provider's own format. */
const FORMATS: Record<
  string,
  { config: Record<string, string>; answer: (t: string, cut?: boolean) => unknown; models: unknown }
> = {
  groq: {
    config: { api_key: "test-key" },
    answer: (t, cut) => ({ choices: [{ message: { content: t }, finish_reason: cut ? "length" : "stop" }] }),
    models: { data: [{ id: "model-a" }, { id: "whisper-large-v3" }] },
  },
  ollama: {
    config: { url: "http://localhost:11434/" },
    answer: (t, cut) => ({ message: { content: t }, done_reason: cut ? "length" : "stop" }),
    models: { models: [{ name: "model-a:latest" }] },
  },
};

const use = async (provider: Provider) => {
  await saveConfig(provider, FORMATS[provider.id].config);
  await saveProvider(provider);
};
const ask = (json = false) => chat("chat", { messages: [{ role: "user", content: "hi" }], json, maxTokens: 50 });

beforeEach(() => {
  store.clear();
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => void vi.useRealTimers());

describe.each(PROVIDERS)("$label", (provider) => {
  const { answer, models, config } = FORMATS[provider.id];

  it("answers, and says when an answer was cut off", async () => {
    await use(provider);
    fetchMock.mockResolvedValueOnce(reply(answer("hello"))).mockResolvedValueOnce(reply(answer("hel", true)));
    expect(await ask()).toEqual({ text: "hello", truncated: false });
    expect((await ask()).truncated).toBe(true);
    expect(sent().model).toBe(provider.defaultModels.chat);
  });

  it("asks for JSON only when told to", async () => {
    await use(provider);
    fetchMock.mockImplementation(async () => reply(answer("{}")));
    await ask(true);
    await ask(false);
    expect(JSON.stringify(sent(0))).toMatch(/json/);
    expect(JSON.stringify(sent(1))).not.toMatch(/json/);
  });

  it("lists the models that can chat", async () => {
    fetchMock.mockResolvedValue(reply(models));
    expect(await provider.listModels(config)).toEqual(["model-a"]);
  });

  it("uses the model chosen for a job", async () => {
    await use(provider);
    await saveModel(provider, "chat", "custom");
    fetchMock.mockResolvedValue(reply(answer("ok")));
    await ask();
    expect(sent().model).toBe("custom");
  });

  it.each([
    [401, "bad_key"],
    [404, "model_missing"],
    [413, "too_long"],
    [500, "unreachable"],
    [400, "other"],
  ])("turns status %i into %s", async (status, kind) => {
    await use(provider);
    fetchMock.mockResolvedValue(reply({ error: { message: "x" } }, status));
    await expect(ask()).rejects.toMatchObject({ kind });
  });

  it("reports a lost connection, an empty answer and an unreadable one", async () => {
    await use(provider);
    fetchMock.mockRejectedValueOnce(new TypeError("Load failed"));
    await expect(ask()).rejects.toMatchObject({ kind: "unreachable" });
    fetchMock.mockResolvedValueOnce(reply(answer("")));
    await expect(ask()).rejects.toMatchObject({ kind: "other" });
    fetchMock.mockResolvedValueOnce(reply("<html>"));
    await expect(ask()).rejects.toMatchObject({ kind: "other" });
  });
});

describe("shared behaviour", () => {
  const [groq, ollama] = PROVIDERS;
  const ok = FORMATS.groq.answer("ok");

  it("needs a provider and a key", async () => {
    await expect(ask()).rejects.toMatchObject({ kind: "not_set_up" });
    await saveProvider(groq);
    await expect(ask()).rejects.toMatchObject({ kind: "not_set_up" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("waits as long as the service asks, then tries again", async () => {
    vi.useFakeTimers();
    await use(groq);
    fetchMock
      .mockResolvedValueOnce(reply({ error: { message: "Please try again in 7.5s." } }, 429))
      .mockResolvedValueOnce(reply(ok));
    const result = ask();
    await vi.advanceTimersByTimeAsync(7_400);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(200);
    expect((await result).text).toBe("ok");
  });

  it("doesn't sit through a long limit", async () => {
    await use(groq);
    fetchMock.mockResolvedValue(reply({ error: { message: "try again in 2h" } }, 429));
    await expect(ask()).rejects.toMatchObject({ kind: "rate_limited", message: expect.stringContaining("2 hours") });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("sends one request at a time to a model, and carries on after a failure", async () => {
    await use(groq);
    let open = 0;
    let most = 0;
    fetchMock.mockImplementation(async () => {
      most = Math.max(most, ++open);
      await new Promise((r) => setTimeout(r, 5));
      open--;
      return fetchMock.mock.calls.length === 1 ? reply({}, 500) : reply(ok);
    });
    const results = await Promise.allSettled([ask(), ask(), ask()]);
    expect(results.map((r) => r.status)).toEqual(["rejected", "fulfilled", "fulfilled"]);
    expect(most).toBe(1);
  });

  it("hides a local model's thinking", async () => {
    await use(ollama);
    fetchMock.mockResolvedValue(reply(FORMATS.ollama.answer("<think>hmm</think>\nYes")));
    expect((await ask()).text).toBe("Yes");
  });

  it("tells listeners when settings change", async () => {
    const listener = vi.fn();
    const stop = onAIChanged(listener);
    await saveProvider(groq);
    stop();
    await saveProvider(ollama);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("reads waits in every form", () => {
    expect(parseWait("try again in 7.66s.")).toBe(7660);
    expect(parseWait("try again in 2m59.5s")).toBe(179_500);
    expect(parseWait("try again in 340ms")).toBe(340);
    expect(parseWait("slow down")).toBeUndefined();
  });
});
