import { groq } from "./providers/groq";
import { ollama } from "./providers/ollama";
import type { Provider } from "./types";

export const PROVIDERS: Provider[] = [groq, ollama];
