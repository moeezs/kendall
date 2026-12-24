import { invoke } from "@tauri-apps/api/core";
import { getSetting } from "../services/settings";

let registered: { home: string; done: Promise<void> } | null = null;

/** Can only be set once per launch. An empty string means the default folder. */
export function registerKendallHome(home: string): Promise<void> {
  if (registered?.home === home) return registered.done;
  const previous = registered;
  const entry = { home, done: invoke<void>("allow_kendall_home", { home }) };
  registered = entry;
  entry.done.catch(() => {
    if (registered === entry) registered = previous;
  });
  return entry.done;
}

export async function allowKendallHome(): Promise<void> {
  await registerKendallHome(await getSetting("kendall_home"));
}

/** Returns the new path, which has a number added if the name was taken. */
export async function moveIntoFolder(source: string, folder: string): Promise<string> {
  await allowKendallHome();
  return invoke<string>("move_into_folder", { source, folder });
}

export async function trashProject(name: string): Promise<void> {
  await allowKendallHome();
  await invoke("trash_project", { name });
}

export type BotStatus = "stopped" | "starting" | "running" | "failed" | "external" | "portInUse";

export function getBotStatus(): Promise<BotStatus> {
  return invoke<BotStatus>("bot_status");
}

export async function startBot(): Promise<void> {
  await invoke("start_bot");
}

export async function stopBot(): Promise<void> {
  await invoke("stop_bot");
}
