import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DatabaseSync } from "node:sqlite";

const load = vi.fn();
vi.mock("@tauri-apps/plugin-sql", () => ({ default: { load } }));

const sqlite = process.getBuiltinModule?.("node:sqlite");

/** A real in-memory SQLite database behind the plugin's interface. */
function wrap(db: DatabaseSync) {
  return {
    execute: async (sql: string) => db.exec(sql),
    select: async (sql: string) => db.prepare(sql).all(),
  };
}

async function freshGetDb() {
  vi.resetModules();
  return (await import("./database")).getDb;
}

beforeEach(() => void load.mockReset());

describe.skipIf(!sqlite)("getDb", () => {
  const open = (setup = "") => {
    const db = new sqlite!.DatabaseSync(":memory:");
    if (setup) db.exec(setup);
    load.mockResolvedValue(wrap(db));
    return db;
  };
  const base = `
    CREATE TABLE files (id INTEGER PRIMARY KEY AUTOINCREMENT, path TEXT UNIQUE NOT NULL, filename TEXT NOT NULL, content TEXT, embedding TEXT, created_at DATETIME);
    CREATE TABLE projects (id TEXT PRIMARY KEY, name TEXT NOT NULL, description TEXT, created_at DATETIME);
    INSERT INTO files (id, path, filename) VALUES (7, '/k/a.txt', 'a.txt');
    INSERT INTO projects (id, name) VALUES ('p', 'P');`;
  const links = (db: DatabaseSync) =>
    db
      .prepare("SELECT project_id, file_id FROM project_files")
      .all()
      .map((r) => ({ ...r }));

  it("opens once for concurrent callers", async () => {
    open();
    const getDb = await freshGetDb();
    const [a, b] = await Promise.all([getDb(), getDb()]);
    expect(a).toBe(b);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("can be retried after a failure, without losing project links", async () => {
    const db = open(`${base}
      CREATE TABLE project_files (project_id TEXT NOT NULL, file_id INTEGER NOT NULL, PRIMARY KEY (project_id, file_id));
      INSERT INTO project_files VALUES ('p', 7);`);
    const good = wrap(db);
    load.mockResolvedValueOnce({
      ...good,
      select: async () => {
        throw "database is locked";
      },
    });
    const getDb = await freshGetDb();
    await expect(getDb()).rejects.toBe("database is locked");
    await getDb();
    expect(links(db)).toEqual([{ project_id: "p", file_id: 7 }]);
  });

  it("copies links from a table that stored file paths", async () => {
    const db = open(`${base}
      CREATE TABLE project_files (id INTEGER PRIMARY KEY, project_id TEXT, file_path TEXT);
      INSERT INTO project_files (project_id, file_path) VALUES ('p', '/k/a.txt'), ('p', '/k/gone.txt');`);
    await (
      await freshGetDb()
    )();
    expect(links(db)).toEqual([{ project_id: "p", file_id: 7 }]);
  });

  it("keeps old rows it can't match", async () => {
    const db = open(`${base}
      CREATE TABLE project_files (project_id TEXT, label TEXT);
      INSERT INTO project_files VALUES ('p', 'x');`);
    await (
      await freshGetDb()
    )();
    await (
      await freshGetDb()
    )();
    expect(links(db)).toEqual([]);
    expect(db.prepare("SELECT label FROM project_files_legacy").all()).toHaveLength(1);
  });
});
