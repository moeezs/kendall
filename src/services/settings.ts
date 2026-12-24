import { getDb } from "./database";

/**
 * AI settings are stored as `llm.provider` and `llm.<provider>.<field>`, see services/llm/config.ts.
 * Older databases also hold `gemini_*`, `ollama_*` and `bot_*` rows, which only the Telegram bot reads.
 */
const DEFAULT_SETTINGS: Record<string, string> = {
  "llm.provider": "",
  kendall_home: "",
};

// Ensure the settings table exists and has defaults
export async function initSettings(): Promise<void> {
  const db = await getDb();
  await db.execute(`
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    )
  `);
  if ((await getSetting("llm.provider")) === "" && (await getSetting("provider")) === "ollama") {
    await adoptOllamaSettings();
  }
}

/** Carries over the choice of people who used Ollama before providers were modular. */
async function adoptOllamaSettings(): Promise<void> {
  const carry = async (from: string, to: string) => {
    const value = await getSetting(from);
    if (value) await setSetting(to, value);
  };
  await carry("ollama_url", "llm.ollama.url");
  await carry("autosort_ollama_model", "llm.ollama.model.sort");
  await carry("chat_ollama_model", "llm.ollama.model.chat");
  await carry("work_ollama_model", "llm.ollama.model.documents");
  await setSetting("llm.provider", "ollama");
}

export async function getSetting(key: string): Promise<string> {
  const db = await getDb();
  const rows = await db.select<{ value: string }[]>(
    "SELECT value FROM settings WHERE key = $1",
    [key],
  );
  return rows.length > 0 ? rows[0].value : DEFAULT_SETTINGS[key] || "";
}

export async function setSetting(key: string, value: string): Promise<void> {
  const db = await getDb();
  await db.execute(
    "INSERT OR REPLACE INTO settings (key, value) VALUES ($1, $2)",
    [key, value],
  );
}
