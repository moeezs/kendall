import { generateEmbedding } from "./ai";
import { getAllFiles, type IndexedFile } from "./database";

const MIN_SIMILARITY = 0.25;

/** Cosine similarity, because every embedding has length 1. */
function similarity(a: number[], b: number[]): number {
  return a.reduce((sum, value, i) => sum + value * b[i], 0);
}

/** The indexed files closest in meaning to the query, best match first. */
export async function searchFiles(query: string, limit: number): Promise<IndexedFile[]> {
  const queryEmbedding = await generateEmbedding(query);
  const files = await getAllFiles();

  return files
    .map((file) => ({ file, score: similarity(queryEmbedding, JSON.parse(file.embedding)) }))
    .filter(({ score }) => score > MIN_SIMILARITY)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(({ file }) => file);
}
