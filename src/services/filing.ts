import { getProvider } from "./llm";
import { getSetting } from "./settings";
import type { SorterView } from "./sorter";

const listeners = new Map<string, (news: string) => void>();

/** False while filing is paused or no AI is chosen. */
export async function canSort(): Promise<boolean> {
  return (await getSetting("filing.paused")) !== "true" && (await getProvider()) !== undefined;
}

/** Calls back once, when the file at this path in Dump was filed or needs the person. */
export function onOutcome(path: string, listener: (news: string) => void) {
  listeners.set(path, listener);
}

/** Files that left Dump some other way won't have news, but a later one with the same name could. */
export function forgetMissing(pathsInDump: string[]) {
  for (const path of listeners.keys()) if (!pathsInDump.includes(path)) listeners.delete(path);
}

function tell(path: string, news: string) {
  const listener = listeners.get(path);
  listeners.delete(path);
  listener?.(news);
}

export function tellFiled(path: string, newPath: string, folder: string) {
  tell(path, `Filed ${newPath.split("/").pop()} in ${folder}.`);
}

export function tellView({ needsChoice, failed }: SorterView) {
  for (const { path, name } of needsChoice) tell(path, `${name} needs a folder. Pick one in Kendall's Inbox.`);
  for (const { path, name, detail } of failed) {
    tell(path, `${name} is still in Dump. ${detail.replace(/\.?$/, ".")}`);
  }
}
