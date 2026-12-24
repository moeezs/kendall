import { parseSavedDate } from "../lib/dates";
import { execute, select } from "./database";

export interface Move {
  id: number;
  name: string;
  /** What the file is, such as "Utility bill". */
  kind: string;
  folder: string;
  /** Where the file is now. */
  path: string;
  undone: boolean;
  createdAt: Date;
}

type SavedMove = Omit<Move, "undone" | "createdAt"> & { undone: number; created_at: string };

/** Newest first. */
export async function listMoves(): Promise<Move[]> {
  const rows = await select<SavedMove>("SELECT * FROM moves ORDER BY created_at DESC, id DESC");
  return rows.map(({ undone, created_at, ...move }) => ({
    ...move,
    undone: undone === 1,
    createdAt: parseSavedDate(created_at),
  }));
}

export function addMove({ name, kind, folder, path }: Pick<Move, "name" | "kind" | "folder" | "path">) {
  return execute("INSERT INTO moves (name, kind, folder, path) VALUES ($1, $2, $3, $4)", [name, kind, folder, path]);
}

export function updateMove(id: number, path: string, undone: boolean) {
  return execute("UPDATE moves SET path = $2, name = $3, undone = $4 WHERE id = $1", [
    id,
    path,
    path.split("/").pop(),
    undone ? 1 : 0,
  ]);
}

/** Lets a new file of this name be sorted, once the undone one has left Dump. An empty path marks it. */
export function forgetUndone(name: string) {
  return execute("UPDATE moves SET path = '' WHERE undone = 1 AND name = $1", [name]);
}
