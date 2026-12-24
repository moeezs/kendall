import { groq } from "./providers/groq";
import { ollama } from "./providers/ollama";
import type { Provider } from "./types";

export const PROVIDERS: Provider[] = [groq, ollama];

export function findProvider(id: string): Provider | undefined {
  return PROVIDERS.find((provider) => provider.id === id);
}
