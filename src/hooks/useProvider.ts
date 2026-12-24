import { useEffect, useState } from "react";
import { getProvider, onAIChanged, type Provider } from "../services/llm";

/** The chosen AI service, or undefined if there is none. */
export function useProvider(): Provider | undefined {
  const [provider, setProvider] = useState<Provider>();

  useEffect(() => {
    const refresh = () => {
      getProvider()
        .then(setProvider)
        .catch((err) => console.error("Failed to read the AI settings:", err));
    };
    refresh();
    return onAIChanged(refresh);
  }, []);

  return provider;
}
