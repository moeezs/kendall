import Database from "@tauri-apps/plugin-sql";

export interface FileInfo {
  id: number;
  path: string;
  filename: string;
  content_length: number | null;
}

export interface IndexedFile {
  id: number;
  path: string;
  filename: string;
  content: string | null;
  embedding: string;
}

export interface Project {
  id: string;
  name: string;
}

type Role = "user" | "ai";

interface StoredMessage {
  role: Role;
  content: string;
  sources: string | null;
}

export interface Chat {
  id: string;
  title: string;
  created_at: string;
}

const TABLES = [
  `CREATE TABLE IF NOT EXISTS files (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    path TEXT UNIQUE NOT NULL,
    filename TEXT NOT NULL,
    content TEXT,
    embedding TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE TABLE IF NOT EXISTS chats (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    chat_id TEXT NOT NULL,
    role TEXT NOT NULL,
    content TEXT NOT NULL,
    sources TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(chat_id) REFERENCES chats(id) ON DELETE CASCADE
  )`,
  `CREATE TABLE IF NOT EXISTS projects (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT DEFAULT '',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE TABLE IF NOT EXISTS project_files (
    project_id TEXT NOT NULL,
    file_id INTEGER NOT NULL,
    PRIMARY KEY (project_id, file_id),
    FOREIGN KEY(project_id) REFERENCES projects(id) ON DELETE CASCADE,
    FOREIGN KEY(file_id) REFERENCES files(id) ON DELETE CASCADE
  )`,
  `CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  )`,
];

let dbPromise: Promise<Database> | null = null;

async function openDb(): Promise<Database> {
  const db = await Database.load("sqlite:kendall.db");
  for (const table of TABLES) await db.execute(table);
  return db;
}

function getDb(): Promise<Database> {
  dbPromise ??= openDb().catch((err) => {
    dbPromise = null;
    throw err;
  });
  return dbPromise;
}

export async function select<Row>(query: string, values?: unknown[]): Promise<Row[]> {
  return (await getDb()).select<Row[]>(query, values);
}

export async function execute(query: string, values?: unknown[]): Promise<void> {
  await (await getDb()).execute(query, values);
}

export async function saveFileRecord(path: string, filename: string, content: string, embedding: number[]) {
  await execute(
    `INSERT INTO files (path, filename, content, embedding)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT(path) DO UPDATE SET
        content=excluded.content,
        embedding=excluded.embedding,
        created_at=CURRENT_TIMESTAMP`,
    [path, filename, content, JSON.stringify(embedding)],
  );
}

export function getAllFiles() {
  return select<IndexedFile>("SELECT * FROM files WHERE embedding IS NOT NULL");
}

export function getAllFilesMetadata() {
  return select<FileInfo>(
    "SELECT id, path, filename, length(content) as content_length FROM files WHERE embedding IS NOT NULL",
  );
}

export function deleteFileRecord(id: number) {
  return execute("DELETE FROM files WHERE id = $1", [id]);
}

export function createChat(id: string, title: string) {
  return execute("INSERT INTO chats (id, title) VALUES ($1, $2)", [id, title]);
}

export function addMessage(chatId: string, role: Role, content: string, sources?: string[]) {
  return execute("INSERT INTO messages (chat_id, role, content, sources) VALUES ($1, $2, $3, $4)", [
    chatId,
    role,
    content,
    sources ? JSON.stringify(sources) : null,
  ]);
}

export function getChats() {
  return select<Chat>("SELECT * FROM chats ORDER BY created_at DESC");
}

export async function getMessages(chatId: string) {
  const messages = await select<StoredMessage>(
    "SELECT role, content, sources FROM messages WHERE chat_id = $1 ORDER BY id ASC",
    [chatId],
  );
  return messages.map(({ role, content, sources }) => ({
    role,
    content,
    sources: sources ? (JSON.parse(sources) as string[]) : undefined,
  }));
}

export async function deleteChat(chatId: string) {
  await execute("DELETE FROM messages WHERE chat_id = $1", [chatId]);
  await execute("DELETE FROM chats WHERE id = $1", [chatId]);
}

export function createProject(id: string, name: string) {
  return execute("INSERT INTO projects (id, name) VALUES ($1, $2)", [id, name]);
}

export function getProjects() {
  return select<Project>("SELECT * FROM projects ORDER BY created_at DESC");
}

export async function deleteProject(id: string) {
  await execute("DELETE FROM project_files WHERE project_id = $1", [id]);
  await execute("DELETE FROM projects WHERE id = $1", [id]);
}

export function getProjectFiles(projectId: string) {
  return select<FileInfo>(
    `SELECT f.id, f.path, f.filename, length(f.content) as content_length
     FROM project_files pf
     JOIN files f ON pf.file_id = f.id
     WHERE pf.project_id = $1`,
    [projectId],
  );
}

export function getProjectFileContents(projectId: string) {
  return select<Pick<IndexedFile, "filename" | "content">>(
    `SELECT f.filename, f.content
     FROM project_files pf
     JOIN files f ON pf.file_id = f.id
     WHERE pf.project_id = $1`,
    [projectId],
  );
}

export function addProjectFile(projectId: string, fileId: number) {
  return execute("INSERT OR IGNORE INTO project_files (project_id, file_id) VALUES ($1, $2)", [projectId, fileId]);
}

export function removeProjectFile(projectId: string, fileId: number) {
  return execute("DELETE FROM project_files WHERE project_id = $1 AND file_id = $2", [projectId, fileId]);
}
