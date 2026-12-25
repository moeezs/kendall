import { invoke } from "@tauri-apps/api/core";

/** Creates the folder if needed and lets the app use it. An empty string means ~/Desktop/kendall. */
export function allowKendallHome(home: string): Promise<void> {
  return invoke("allow_kendall_home", { home });
}

/** Returns the new path, which has a number added if the name was taken. */
export function moveIntoFolder(source: string, folder: string): Promise<string> {
  return invoke("move_into_folder", { source, folder });
}

/** While on, closing the window hides it and Kendall stays in the menu bar. */
export function keepRunning(on: boolean): Promise<void> {
  return invoke("keep_running", { on });
}

export function trashProject(name: string): Promise<void> {
  return invoke("trash_project", { name });
}

/** Copies a file into Dump and leaves the original where it is. Returns the new path. */
export function copyIntoDump(source: string): Promise<string> {
  return invoke("copy_into_dump", { source });
}

/** Moves a filed file back into Dump. Returns the new path. */
export function returnToDump(source: string): Promise<string> {
  return invoke("return_to_dump", { source });
}

/** Moves the whole Kendall folder into `parent`. Returns its new path. */
export function moveKendallHome(parent: string): Promise<string> {
  return invoke("move_kendall_home", { parent });
}
