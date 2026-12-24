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

/** Any other AI problem is a plain Error. The message of both is shown to the user. */
export class RateLimitError extends Error {
  constructor(
    message: string,
    readonly waitMs?: number,
  ) {
    super(message);
  }
}

/** A saved value such as an API key, shown in Settings unless hidden. */
interface ProviderField {
  key: string;
  label: string;
  secret?: boolean;
  hidden?: boolean;
  defaultValue?: string;
  placeholder?: string;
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
  /** What is sent where, shown in Settings with the link. */
  note: string;
  link: { label: string; url: string };
  /** Shown when a local service doesn't answer. */
  offline?: { title: string; detail: string };
  /** Where to find models to download. */
  modelsUrl?: string;
  defaultModels: Record<Job, string>;
  /** Question and answer together. */
  maxRequestTokens: number;
  /** Throws if the service can't be used. */
  check(config: ProviderConfig): Promise<void>;
  listModels(config: ProviderConfig): Promise<string[]>;
  chat(request: ChatRequest, model: string, config: ProviderConfig): Promise<ChatResult>;
}
