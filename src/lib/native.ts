import { invoke } from "@tauri-apps/api/core";

/** Creates the folder if needed and lets the app use it. An empty string means ~/Desktop/kendall. */
export function allowKendallHome(home: string): Promise<void> {
  return invoke("allow_kendall_home", { home });
}

/** Returns the new path, which has a number added if the name was taken. */
export function moveIntoFolder(source: string, folder: string): Promise<string> {
  return invoke("move_into_folder", { source, folder });
}

export function trashProject(name: string): Promise<void> {
  return invoke("trash_project", { name });
}
