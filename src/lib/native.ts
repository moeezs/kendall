import { invoke } from "@tauri-apps/api/core";
import { getSetting } from "../services/settings";

// Typed wrappers around the Rust commands. They reject with a plain string that
// can be shown to the user.

// Rust remembers the Kendall home after the first registration and refuses to
// switch until the app restarts, so later calls never send a home path.
let registered: { home: string; done: Promise<void> } | null = null;

/** Checks a folder, creates it if needed and makes it the Kendall home. "" means the default. */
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

/** Lets the app read and write inside the configured Kendall home. */
export async function allowKendallHome(): Promise<void> {
  await registerKendallHome(await getSetting("kendall_home"));
}

/** Moves a file from Dump into a folder of the Kendall home; returns the final path. */
export async function moveIntoFolder(source: string, folder: string): Promise<string> {
  await allowKendallHome();
  return invoke<string>("move_into_folder", { source, folder });
}

/** Moves a project's folder to the macOS Trash. Does nothing if it doesn't exist. */
export async function trashProject(name: string): Promise<void> {
  await allowKendallHome();
  await invoke("trash_project", { name });
}

/** Mirrors BotStatus in src-tauri/src/bot.rs. */
export type BotStatus =
  | "stopped"
  | "starting"
  | "running"
  | "failed"
  | "external"
  | "portInUse";

export function getBotStatus(): Promise<BotStatus> {
  return invoke<BotStatus>("bot_status");
}

export async function startBot(): Promise<void> {
  await invoke("start_bot");
}

export async function stopBot(): Promise<void> {
  await invoke("stop_bot");
}
