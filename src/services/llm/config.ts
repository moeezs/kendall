import { getSetting, setSetting } from "../settings";
import { PROVIDERS } from "./registry";
import type { Job, Provider, ProviderConfig } from "./types";

const fieldKey = (provider: Provider, field: string) => `llm.${provider.id}.${field}`;
const modelKey = (provider: Provider, job: Job) => `llm.${provider.id}.model.${job}`;

export async function getProvider(): Promise<Provider | undefined> {
  const id = await getSetting("llm.provider");
  return PROVIDERS.find((provider) => provider.id === id);
}

export async function getConfig(provider: Provider): Promise<ProviderConfig> {
  const config: ProviderConfig = {};
  for (const field of provider.fields) {
    config[field.key] = (await getSetting(fieldKey(provider, field.key))) || field.defaultValue || "";
  }
  return config;
}

export async function getModel(provider: Provider, job: Job): Promise<string> {
  return (await getSetting(modelKey(provider, job))) || provider.defaultModels[job];
}

const listeners = new Set<() => void>();

/** Returns a function that removes the listener. */
export function onAIChanged(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

const notifyListeners = () => listeners.forEach((listener) => listener());

export async function saveProvider(provider: Provider): Promise<void> {
  await setSetting("llm.provider", provider.id);
  notifyListeners();
}

export async function saveConfig(provider: Provider, config: ProviderConfig): Promise<void> {
  for (const field of provider.fields) {
    await setSetting(fieldKey(provider, field.key), (config[field.key] ?? "").trim());
  }
  notifyListeners();
}

export async function saveModel(provider: Provider, job: Job, model: string): Promise<void> {
  await setSetting(modelKey(provider, job), model);
  notifyListeners();
}
