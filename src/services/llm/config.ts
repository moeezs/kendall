import { getSetting, setSetting } from "../settings";
import { findProvider } from "./registry";
import type { Job, Provider, ProviderConfig } from "./types";

const fieldKey = (provider: Provider, field: string) => `llm.${provider.id}.${field}`;
const modelKey = (provider: Provider, job: Job) => `llm.${provider.id}.model.${job}`;

/** The chosen provider, or undefined if AI hasn't been set up. */
export async function getProvider(): Promise<Provider | undefined> {
  return findProvider(await getSetting("llm.provider"));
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

/** Calls back whenever the AI settings change. Returns a function that stops it. */
export function onAIChanged(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

const changed = () => listeners.forEach((listener) => listener());

export async function saveProvider(provider: Provider): Promise<void> {
  await setSetting("llm.provider", provider.id);
  changed();
}

export async function saveConfig(provider: Provider, config: ProviderConfig): Promise<void> {
  for (const field of provider.fields) {
    await setSetting(fieldKey(provider, field.key), (config[field.key] ?? "").trim());
  }
  changed();
}

export async function saveModel(provider: Provider, job: Job, model: string): Promise<void> {
  await setSetting(modelKey(provider, job), model);
  changed();
}
