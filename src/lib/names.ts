export function nameProblem(name: string): string | null {
  const trimmed = name.trim();
  if (!trimmed) return "Enter a name.";
  if (trimmed.length > 100) return "Use 100 characters or fewer.";
  if (/[/\\:]/.test(trimmed)) return "Names can't contain / \\ or :";
  if (trimmed.startsWith(".")) return "Names can't start with a dot.";
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(trimmed)) return "Names can't contain control characters.";
  return null;
}

export const RESERVED_FOLDERS = ["Dump", "Projects", "Kendall"];

/** Maps a folder suggested by the AI to a real one. Anything unknown goes to Misc. */
export function pickFolder(suggested: unknown, folders: string[]): string {
  if (typeof suggested !== "string") return "Misc";
  const key = suggested.trim().normalize("NFC").toLowerCase();
  const match = folders.find(
    (folder) => !RESERVED_FOLDERS.includes(folder) && folder.normalize("NFC").toLowerCase() === key,
  );
  return match ?? "Misc";
}
