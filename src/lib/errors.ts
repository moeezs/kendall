/** Turns anything thrown or rejected into a readable message. Tauri rejects with plain strings. */
export function describeError(err: unknown, fallback = "Something went wrong."): string {
  if (typeof err === "string") return err.trim() || fallback;
  if (err && typeof err === "object" && "message" in err) {
    const { message } = err as { message: unknown };
    if (typeof message === "string" && message.trim()) return message.trim();
  }
  return fallback;
}

export function isMissingFileError(err: unknown): boolean {
  return /no such file|os error 2\b/i.test(describeError(err, ""));
}

/** describeError for file operations, with the common system errors in plain words. */
export function describeFileError(err: unknown): string {
  const message = describeError(err, "The file couldn't be read.");
  if (isMissingFileError(message)) return "The file is no longer there.";
  if (/forbidden path|not allowed|permission denied|not permitted|os error (1|13)\b/i.test(message)) {
    return "Kendall doesn't have permission to use it.";
  }
  return message;
}
