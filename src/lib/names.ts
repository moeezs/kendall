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

// eslint-disable-next-line no-control-regex
const clean = (text: string) => text.replace(/[/\\:\u0000-\u001f\u007f]\s*/g, " ").replace(/^[\s.]+/, "");

/** Turns any text into a valid project name. Cut by character, so emoji stay whole. */
export function safeName(text: string): string {
  return [...clean(text)].slice(0, 50).join("").trim() || "Document";
}

/** Turns any text into a valid file name, with room for a number and an extension in the 255 bytes allowed. */
export function safeFileName(text: string): string {
  const characters = [...clean(text)];
  while (new TextEncoder().encode(characters.join("")).length > 240) characters.pop();
  return characters.join("").trim() || "Document";
}

export const RESERVED_FOLDERS = ["Dump", "Projects", "Kendall"];
