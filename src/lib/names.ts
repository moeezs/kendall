/** Returns why a project or folder name can't be used, or null if it is safe. */
export function nameProblem(name: string): string | null {
  const n = name.trim();
  if (!n) return "Enter a name.";
  if (n.length > 100) return "Use 100 characters or fewer.";
  if (/[/\\:]/.test(n)) return "Names can't contain / \\ or :";
  if (n.startsWith(".")) return "Names can't start with a dot.";
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(n)) return "Names can't contain control characters.";
  return null;
}

/** Folders inside the Kendall home that files must never be sorted into. */
export const RESERVED_FOLDERS = ["Dump", "Projects", "Kendall"];

/** Maps a folder suggested by the AI to a real one. Anything unknown goes to Misc. */
export function pickFolder(suggested: unknown, folders: string[]): string {
  if (typeof suggested !== "string") return "Misc";
  const key = suggested.trim().normalize("NFC").toLowerCase();
  const hit = folders.find(
    (f) => !RESERVED_FOLDERS.includes(f) && f.normalize("NFC").toLowerCase() === key,
  );
  return hit ?? "Misc";
}
