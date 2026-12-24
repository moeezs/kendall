import { randomBytes } from "crypto";

export const CONFIRMATION_TTL_MS = 10 * 60 * 1000;

/** Pending project deletions, held in memory so a restart cancels them all. */
export function createConfirmations({ ttlMs = CONFIRMATION_TTL_MS, now = Date.now } = {}) {
  const pending = new Map();
  return {
    /** Returns the token for a new request, replacing any older one for the project. */
    create(project) {
      for (const [token, entry] of pending)
        if (entry.id === project.id || entry.expiresAt <= now()) pending.delete(token);
      const token = randomBytes(12).toString("hex");
      pending.set(token, { id: project.id, name: project.name, expiresAt: now() + ttlMs });
      return token;
    },
    /** Uses up a token. Returns { id, name }, or null if it is unknown, used or expired. */
    take(token) {
      const entry = pending.get(token);
      pending.delete(token);
      if (!entry || entry.expiresAt <= now()) return null;
      return { id: entry.id, name: entry.name };
    },
  };
}
