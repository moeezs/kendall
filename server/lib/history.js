/**
 * Loads the messages before `beforeId` as model turns. The window always starts
 * with a user turn, alternates roles, and skips blank rows.
 */
export function loadHistory(db, chatId, beforeId, maxTurns = 20) {
  const rows = db
    .prepare(
      `SELECT role, content FROM messages
       WHERE chat_id = ? AND id < ?
       ORDER BY id DESC
       LIMIT ?`,
    )
    .all(chatId, beforeId, maxTurns * 2)
    .reverse();

  const turns = [];
  for (const row of rows) {
    if (!row.content?.trim()) continue;
    const role = row.role === "ai" ? "model" : "user";
    const last = turns[turns.length - 1];
    if (!last && role === "model") continue;
    if (last?.role === role) last.parts[0].text += `\n\n${row.content}`;
    else turns.push({ role, parts: [{ text: row.content }] });
  }
  return turns;
}
