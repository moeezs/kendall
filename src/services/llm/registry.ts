import { groq } from "./providers/groq";
import { ollama } from "./providers/ollama";
import type { Provider } from "./types";

/** Every AI service the app offers, in the order Settings shows them. */
export const PROVIDERS: Provider[] = [groq, ollama];

export function findProvider(id: string): Provider | undefined {
  return PROVIDERS.find((p) => p.id === id);
}
