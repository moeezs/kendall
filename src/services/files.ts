import { generateEmbedding } from "./ai";
import { execute, select } from "./database";

const PASSAGE_LENGTH = 900;
const OVERLAP = 120;
const MIN_SCORE = 0.25;
const KEYWORD_WEIGHT = 0.25;
const STOP_WORDS = new Set(
  "a about am an and any are as at be by can could d did do does for from had has have how i in is it its ll m many me much my of on or our re s should t that the their them there these they this to ve was we were what when where which who why will with would you your".split(
    " ",
  ),
);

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

/** Lower case, with accents composed, because macOS can store them apart in file names. */
function normalise(text: string): string {
  return text.normalize("NFC").toLowerCase();
}

/** For each text, how much of the query's wording it has, from 0 to 1. Rarer words count for more. */
function keywordShares(query: string, texts: string[]): number[] {
  const words = new Set(normalise(query).match(/[\p{L}\p{M}\p{N}]+/gu));
  const normalised = texts.map(normalise);
  const shares = texts.map(() => 0);
  let total = 0;
  for (const word of words) {
    if (STOP_WORDS.has(word)) continue;
    const whole = new RegExp(`(?<![\\p{L}\\p{M}\\p{N}])${word}(?![\\p{L}\\p{M}\\p{N}])`, "u");
    // includes() first, as it is far quicker than the regex and rules out most passages.
    const found = normalised.flatMap((text, i) => (text.includes(word) && whole.test(text) ? [i] : []));
    const rarity = Math.log((texts.length + 1) / (found.length + 1));
    total += rarity;
    for (const i of found) shares[i] += rarity;
  }
  return shares.map((share) => (total ? share / total : 0));
}

/** The passages that best match the query in meaning and wording, best match first. */
export async function searchPassages(query: string, limit: number): Promise<Passage[]> {
  const target = await generateEmbedding(query);
  const rows = await select<Passage & { embedding: string }>(
    `SELECT files.path, files.filename, passages.page, passages.content, passages.embedding
     FROM passages JOIN files ON files.id = passages.file_id`,
  );
  const shares = keywordShares(
    query,
    rows.map(({ filename, content }) => `${filename}\n${content}`),
  );

  return (
    rows
      // The dot product is the cosine similarity, because every embedding has length 1.
      .map(({ embedding, ...passage }, i) => ({
        passage,
        score:
          (JSON.parse(embedding) as number[]).reduce((sum, value, j) => sum + value * target[j], 0) +
          KEYWORD_WEIGHT * shares[i],
      }))
      .filter(({ score }) => score > MIN_SCORE)
      .sort((a, b) => b.score - a.score)
      .slice(0, limit)
      .map(({ passage }) => passage)
  );
}
