import { join } from "@tauri-apps/api/path";
import { exists, mkdir, writeFile } from "@tauri-apps/plugin-fs";
import { safeFileName } from "./names";

/** Saves into the folder without replacing anything, and returns the path. The name gets a number if it is taken. */
export async function saveNewFile(folder: string, fileName: string, data: Uint8Array): Promise<string> {
  await mkdir(folder, { recursive: true });
  const extension = fileName.match(/\.[a-z0-9]{1,10}$/i)?.[0] ?? "";
  const name = safeFileName(fileName.slice(0, fileName.length - extension.length));

  let path = await join(folder, `${name}${extension}`);
  for (let number = 2; await exists(path); number++) {
    path = await join(folder, `${name} (${number})${extension}`);
  }
  await writeFile(path, data, { createNew: true });
  return path;
}
