/** What the app uses an AI for. Each job can have its own model. */
export type Job = "sort" | "chat" | "documents";

export interface Message {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface ChatRequest {
  messages: Message[];
  /** Ask for a JSON object. The prompt must also say so. */
  json?: boolean;
  /** Upper limit for the answer. */
  maxTokens?: number;
}

export interface ChatResult {
  text: string;
  /** The answer hit the length limit, so its end is missing. */
  truncated: boolean;
}

export type LLMErrorKind =
  | "not_set_up"
  | "bad_key"
  | "rate_limited"
  | "too_long"
  | "model_missing"
  | "unreachable"
  | "other";

/** The only error callers see. React to `kind`; `message` can be shown as it is. */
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

/** One thing Settings asks for, such as a key or an address. */
export interface ProviderField {
  key: string;
  label: string;
  secret?: boolean;
  defaultValue?: string;
  placeholder?: string;
  help: string;
  link: { label: string; url: string };
}

/** Values for a provider's fields, by field key. */
export type ProviderConfig = Record<string, string>;

/**
 * Everything the app needs to know about an AI service. To add one, write a file in
 * `providers/` that exports a Provider and list it in `registry.ts`.
 */
export interface Provider {
  id: string;
  label: string;
  description: string;
  /** File contents stay on this Mac. Decides what the app says about privacy. */
  runsLocally: boolean;
  fields: ProviderField[];
  defaultModels: Record<Job, string>;
  /** The most tokens one request can use, counting the question and the answer. */
  maxRequestTokens: number;
  /** Resolves when the service can be used, and throws an LLMError that says why not. */
  check(config: ProviderConfig): Promise<void>;
  listModels(config: ProviderConfig): Promise<string[]>;
  chat(request: ChatRequest, model: string, config: ProviderConfig): Promise<ChatResult>;
}
