import { requestJson } from "../http";
import { LLMError, type Provider, type ProviderConfig } from "../types";

const DEFAULT_URL = "http://localhost:11434";
const CONTEXT_TOKENS = 8192;

function connection(config: ProviderConfig) {
  const base = (config.url?.trim() || DEFAULT_URL).replace(/\/+$/, "");
  return {
    base,
    service: "Ollama",
    unreachable: "Kendall can't find Ollama. Open Ollama, then try again.",
  };
}

export const ollama: Provider = {
  id: "ollama",
  label: "Local model",
  description: "Runs on this Mac with Ollama. Slower, works offline.",
  runsLocally: true,
  fields: [
    {
      key: "url",
      label: "Ollama address",
      defaultValue: DEFAULT_URL,
      placeholder: DEFAULT_URL,
      help: "Only change this if you moved Ollama.",
      link: { label: "Get Ollama", url: "https://ollama.com/download" },
    },
  ],
  defaultModels: { sort: "llama3.1", chat: "llama3.1", documents: "llama3.1" },
  maxRequestTokens: CONTEXT_TOKENS,

  async check(config) {
    const models = await this.listModels(config);
    if (models.length === 0) {
      throw new LLMError("model_missing", "Ollama is running but has no models yet. Download one in Ollama first.");
    }
  },

  async listModels(config) {
    const { base, ...rest } = connection(config);
    const { models } = await requestJson<{ models?: { name: string }[] }>({
      ...rest,
      url: `${base}/api/tags`,
      timeoutMs: 5_000,
    });
    return (models ?? []).map((m) => m.name.replace(/:latest$/, "")).sort();
  },

  async chat({ messages, json, maxTokens }, model, config) {
    const { base, ...rest } = connection(config);
    const data = await requestJson<{ message?: { content?: string }; done_reason?: string }>({
      ...rest,
      url: `${base}/api/chat`,
      // A local model can be slow, and has to load first.
      timeoutMs: 300_000,
      body: {
        model,
        messages,
        stream: false,
        format: json ? "json" : undefined,
        // Without num_ctx, Ollama can silently drop the start of a long prompt.
        options: { num_ctx: CONTEXT_TOKENS, num_predict: maxTokens },
      },
    });
    return { text: data.message?.content ?? "", truncated: data.done_reason === "length" };
  },
};
