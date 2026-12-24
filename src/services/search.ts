import { generateEmbedding } from "./ai";
import { getAllFiles, type IndexedFile } from "./database";

const MIN_SIMILARITY = 0.25;

function cosineSimilarity(a: number[], b: number[]): number {
  let dot = 0;
  let lengthA = 0;
  let lengthB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    lengthA += a[i] * a[i];
    lengthB += b[i] * b[i];
  }
  if (lengthA === 0 || lengthB === 0) return 0;
  return dot / Math.sqrt(lengthA * lengthB);
}

function parseEmbedding(file: IndexedFile): number[] {
  try {
    return JSON.parse(file.embedding);
  } catch {
    console.error("Unreadable embedding for file:", file.filename);
    return [];
  }
}

/** The indexed files closest in meaning to the query, best match first. */
export async function searchFiles(query: string, limit: number): Promise<IndexedFile[]> {
  const queryEmbedding = await generateEmbedding(query);
  const files = await getAllFiles();

  return files
    .map((file) => ({ file, score: cosineSimilarity(queryEmbedding, parseEmbedding(file)) }))
    .filter(({ score }) => score > MIN_SIMILARITY)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(({ file }) => file);
}
