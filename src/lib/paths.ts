import { desktopDir, join } from "@tauri-apps/api/path";
import { exists, mkdir } from "@tauri-apps/plugin-fs";
import { getSetting } from "../services/settings";
import { allowKendallHome } from "./native";

export async function getKendallHome(): Promise<string> {
  const configured = await getSetting("kendall_home");
  return configured || join(await desktopDir(), "kendall");
}

export async function kendallPath(...segments: string[]): Promise<string> {
  return join(await getKendallHome(), ...segments);
}

export async function getDumpPath(): Promise<string> {
  return kendallPath("Dump");
}

/** Must run before the app touches any file, because it is what grants access to the home folder. */
export async function ensureKendallDirs(): Promise<void> {
  await allowKendallHome(await getSetting("kendall_home"));
  const dump = await getDumpPath();
  if (!(await exists(dump))) await mkdir(dump);
}
