import { generateEmbedding } from "./ai";
import { execute, select } from "./database";

const PASSAGE_LENGTH = 900;
const OVERLAP = 120;
const MIN_SIMILARITY = 0.25;

export interface FileInfo {
  id: number;
  path: string;
  filename: string;
  created_at: string;
}

export interface Passage {
  path: string;
  filename: string;
  /** Unknown for files without pages. */
  page: number | null;
  content: string;
}

interface Page {
  page: number | null;
  text: string;
}

export function listFiles() {
  return select<FileInfo>("SELECT id, path, filename, created_at FROM files ORDER BY created_at DESC, id DESC");
}

/** Call after moving a file, so it stays searchable. */
export function updateFilePath(oldPath: string, newPath: string) {
  return execute("UPDATE files SET path = $2, filename = $3 WHERE path = $1", [
    oldPath,
    newPath,
    newPath.split("/").pop(),
  ]);
}

/** The folder a file is in, relative to the Kendall folder when it is inside it. */
export function folderOf(path: string, home: string): string {
  const parts = (path.startsWith(`${home}/`) ? path.slice(home.length + 1) : path).split("/").slice(0, -1);
  return path.startsWith(`${home}/`) ? parts.join("/") || "Kendall" : (parts.pop() ?? "");
}

/** Where to end a passage: after a sentence or paragraph if possible, otherwise between words. */
function breakPoint(text: string): number {
  const secondHalf = text.slice(text.length / 2);
  const ends = [...secondHalf.matchAll(/[.!?]["')\]]?\s|\n\s*\n/g)];
  const last = ends.pop() ?? [...secondHalf.matchAll(/\s/g)].pop();
  return last ? text.length / 2 + last.index + last[0].length : text.length;
}

export function splitPassages(text: string): string[] {
  const passages: string[] = [];
  let rest = text.trim();
  while (rest.length > PASSAGE_LENGTH) {
    const end = Math.floor(breakPoint(rest.slice(0, PASSAGE_LENGTH)));
    passages.push(rest.slice(0, end).trim());
    const overlapStart = rest.indexOf(" ", end - OVERLAP) + 1;
    rest = rest.slice(overlapStart > 0 && overlapStart < end ? overlapStart : end).trim();
  }
  if (rest) passages.push(rest);
  return passages;
}

async function embedPages(filename: string, pages: Page[]) {
  let pieces = pages.flatMap(({ page, text }) => splitPassages(text).map((content) => ({ page, content })));
  if (pieces.length === 0) pieces = [{ page: null, content: filename }];

  const passages = [];
  for (const piece of pieces) passages.push({ ...piece, embedding: await generateEmbedding(piece.content) });
  return passages;
}

/** All passages go in with one insert, so a file never ends up with only some of them. */
async function replacePassages(fileId: number, passages: Awaited<ReturnType<typeof embedPages>>) {
  await execute("DELETE FROM passages WHERE file_id = $1", [fileId]);
  await execute(
    `INSERT INTO passages (file_id, page, content, embedding)
     SELECT $1, value ->> 'page', value ->> 'content', value -> 'embedding' FROM json_each($2)`,
    [fileId, JSON.stringify(passages)],
  );
}

/** Saves the text of a filed file and makes it searchable. */
export async function indexFile(path: string, pages: string[]): Promise<void> {
  const filename = path.split("/").pop()!;
  const isPdf = /\.pdf$/i.test(filename);
  const passages = await embedPages(
    filename,
    pages.map((text, i) => ({ page: isPdf ? i + 1 : null, text })),
  );

  await execute(
    `INSERT INTO files (path, filename, content) VALUES ($1, $2, $3)
     ON CONFLICT(path) DO UPDATE SET filename = excluded.filename, content = excluded.content`,
    [path, filename, pages.join("\n")],
  );
  const [{ id }] = await select<{ id: number }>("SELECT id FROM files WHERE path = $1", [path]);
  await replacePassages(id, passages);
}

async function indexSavedText() {
  const files = await select<{ id: number; filename: string; content: string | null }>(
    "SELECT id, filename, content FROM files WHERE id NOT IN (SELECT file_id FROM passages)",
  );
  for (const file of files) {
    await replacePassages(file.id, await embedPages(file.filename, [{ page: null, text: file.content ?? "" }]));
  }
}

let indexingOldFiles: Promise<void> | undefined;

/** Makes files saved by an older version searchable. Runs once at a time. */
export function indexOldFiles(): Promise<void> {
  indexingOldFiles ??= indexSavedText().finally(() => (indexingOldFiles = undefined));
  return indexingOldFiles;
}

/** The passages closest in meaning to the query, best match first. */
export async function searchPassages(query: string, limit: number): Promise<Passage[]> {
  const target = await generateEmbedding(query);
  const rows = await select<Passage & { embedding: string }>(
    `SELECT files.path, files.filename, passages.page, passages.content, passages.embedding
     FROM passages JOIN files ON files.id = passages.file_id`,
  );

  return (
    rows
      // Cosine similarity, because every embedding has length 1.
      .map(({ embedding, ...passage }) => ({
        passage,
        score: (JSON.parse(embedding) as number[]).reduce((sum, value, i) => sum + value * target[i], 0),
      }))
      .filter(({ score }) => score > MIN_SIMILARITY)
      .sort((a, b) => b.score - a.score)
      .slice(0, limit)
      .map(({ passage }) => passage)
  );
}
