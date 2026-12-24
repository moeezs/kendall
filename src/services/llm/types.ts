export type Job = "sort" | "chat" | "documents";

export interface Message {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface ChatRequest {
  messages: Message[];
  /** Ask for a JSON object. The prompt must also say so. */
  json?: boolean;
  maxTokens?: number;
}

export interface ChatResult {
  text: string;
  truncated: boolean;
}

export type LLMErrorKind =
  "not_set_up" | "bad_key" | "rate_limited" | "too_long" | "model_missing" | "unreachable" | "other";

/** Every AI problem arrives as this error. `message` is ready to show to the user. */
export class LLMError extends Error {
  readonly kind: LLMErrorKind;
  readonly retryAfterMs?: number;

  constructor(kind: LLMErrorKind, message: string, retryAfterMs?: number) {
    super(message);
    this.name = "LLMError";
    this.kind = kind;
    this.retryAfterMs = retryAfterMs;
  }
}

/** An input shown in Settings, such as an API key. */
export interface ProviderField {
  key: string;
  label: string;
  secret?: boolean;
  defaultValue?: string;
  placeholder?: string;
  help: string;
  link: { label: string; url: string };
}

export type ProviderConfig = Record<string, string>;

/**
 * To add an AI service, write a file in `providers/` that exports a Provider, then list it in
 * `registry.ts`.
 */
export interface Provider {
  id: string;
  label: string;
  description: string;
  runsLocally: boolean;
  fields: ProviderField[];
  defaultModels: Record<Job, string>;
  /** Question and answer together. */
  maxRequestTokens: number;
  /** Throws an LLMError if the service can't be used. */
  check(config: ProviderConfig): Promise<void>;
  listModels(config: ProviderConfig): Promise<string[]>;
  chat(request: ChatRequest, model: string, config: ProviderConfig): Promise<ChatResult>;
}
