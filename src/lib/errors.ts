export function describeError(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

export function describeFileError(err: unknown): string {
  const message = describeError(err);
  const isPermissionProblem = /forbidden path|not allowed|permission denied|not permitted/i.test(message);
  return isPermissionProblem ? "Kendall doesn't have permission to use it." : message;
}
