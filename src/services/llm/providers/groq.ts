import { requestJson } from "../http";
import { LLMError, type Provider, type ProviderConfig } from "../types";

const BASE_URL = "https://api.groq.com/openai/v1";
const NOT_CHAT_MODELS = /whisper|tts|orpheus|guard|safeguard|compound/i;

function connection(config: ProviderConfig) {
  const key = config.api_key?.trim();
  if (!key) throw new LLMError("not_set_up", "Add your Groq API key in Settings.");
  return {
    service: "Groq",
    headers: { Authorization: `Bearer ${key}` },
    unreachable: "Kendall couldn't reach Groq. Check your internet connection.",
  };
}

export const groq: Provider = {
  id: "groq",
  label: "Groq",
  description: "Fast, runs in the cloud. Needs a free API key.",
  runsLocally: false,
  fields: [
    {
      key: "api_key",
      label: "Groq API key",
      secret: true,
      placeholder: "gsk_...",
      help: "Stored on this Mac and sent only to Groq.",
      link: { label: "Get a free key", url: "https://console.groq.com/keys" },
    },
  ],
  defaultModels: {
    sort: "openai/gpt-oss-20b",
    chat: "openai/gpt-oss-20b",
    documents: "openai/gpt-oss-120b",
  },
  // The free plan allows 8,000 tokens a minute.
  maxRequestTokens: 7500,

  async check(config) {
    await this.listModels(config);
  },

  async listModels(config) {
    const { data } = await requestJson<{ data?: { id: string; active?: boolean }[] }>({
      ...connection(config),
      url: `${BASE_URL}/models`,
      timeoutMs: 15_000,
    });
    return (data ?? [])
      .filter((model) => model.active !== false && !NOT_CHAT_MODELS.test(model.id))
      .map((model) => model.id)
      .sort();
  },

  async chat({ messages, json, maxTokens }, model, config) {
    const data = await requestJson<{
      choices?: { message?: { content?: string | null }; finish_reason?: string }[];
    }>({
      ...connection(config),
      url: `${BASE_URL}/chat/completions`,
      timeoutMs: 90_000,
      body: {
        model,
        messages,
        max_completion_tokens: maxTokens,
        response_format: json ? { type: "json_object" } : undefined,
        // These models think before answering, which uses up the token limit.
        reasoning_effort: model.startsWith("openai/gpt-oss") ? "low" : undefined,
      },
    });
    const choice = data.choices?.[0];
    return { text: choice?.message?.content ?? "", truncated: choice?.finish_reason === "length" };
  },
};
