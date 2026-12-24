// Keep these rules in step with nameProblem in ../../src/lib/names.ts.
/** Returns why a project name can't be used, or null if it is safe. */
export function nameProblem(name) {
  const n = typeof name === "string" ? name.trim() : "";
  if (!n) return "Enter a name.";
  if (n.length > 100) return "Use 100 characters or fewer.";
  if (/[/\\:]/.test(n)) return "Names can't contain / \\ or :";
  if (n.startsWith(".")) return "Names can't start with a dot.";
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(n))
    return "Names can't contain control characters.";
  return null;
}
