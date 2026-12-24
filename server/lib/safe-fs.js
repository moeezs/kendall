import fs from "fs";
import { randomBytes } from "crypto";
import { basename, dirname, extname, join, resolve } from "path";
import { nameProblem } from "./names.js";

const { O_WRONLY, O_CREAT, O_TRUNC, O_EXCL } = fs.constants;
const O_NOFOLLOW = fs.constants.O_NOFOLLOW || 0; // not available on Windows

function lstatOrNull(path) {
  try {
    return fs.lstatSync(path);
  } catch (err) {
    if (err.code === "ENOENT") return null;
    throw err;
  }
}

/** Joins a name to a folder, throwing unless the result is a direct child of it. */
function directChild(root, name) {
  const realRoot = fs.realpathSync(root);
  const child = resolve(realRoot, name);
  if (dirname(child) !== realRoot || basename(child) !== name)
    throw new Error("That path is outside its folder.");
  return child;
}

/**
 * Works out where a project lives without changing anything.
 * kind: "folder" | "missing" | "unsafe" (never touch the disk for this one).
 */
export function locateProject(projectsDir, name) {
  const problem = nameProblem(name);
  if (problem) return { kind: "unsafe", reason: problem };
  if (!fs.existsSync(projectsDir)) return { kind: "missing" };
  let path;
  try {
    path = directChild(projectsDir, name);
  } catch (err) {
    return { kind: "unsafe", reason: err.message };
  }
  const stat = lstatOrNull(path);
  if (!stat) return { kind: "missing", path };
  if (stat.isSymbolicLink())
    return { kind: "unsafe", reason: "The project folder is a symlink." };
  if (!stat.isDirectory())
    return { kind: "unsafe", reason: "The project path is not a folder." };
  return { kind: "folder", path };
}

/** Returns the project's folder, creating it if needed. Throws if it is unsafe. */
export function ensureProjectFolder(projectsDir, name) {
  fs.mkdirSync(projectsDir, { recursive: true });
  const found = locateProject(projectsDir, name);
  if (found.kind === "unsafe") throw new Error(found.reason);
  if (found.kind === "missing") fs.mkdirSync(found.path);
  return found.path;
}

/** Moves a path into the Trash without replacing anything. Returns the new path. */
export function moveToTrash(path, trashDir) {
  fs.mkdirSync(trashDir, { recursive: true });
  const name = basename(path);
  let target = join(trashDir, name);
  let free = false;
  try {
    free = lstatOrNull(target) === null;
  } catch {
    // macOS can refuse to let us look inside the Trash; use a unique name.
  }
  if (!free)
    target = join(trashDir, `${name} ${Date.now()}-${randomBytes(3).toString("hex")}`);
  fs.renameSync(path, target);
  return target;
}

/**
 * Trashes a project's folder, then removes its rows. If either step fails,
 * the folder and the rows are both left as they were and the error is thrown.
 */
export function deleteProject({ projectsDir, trashDir, name, removeRows }) {
  const found = locateProject(projectsDir, name);
  if (found.kind !== "folder") {
    removeRows();
    return { folder: found.kind, reason: found.reason };
  }
  const trashedTo = moveToTrash(found.path, trashDir);
  try {
    removeRows();
  } catch (err) {
    fs.renameSync(trashedTo, found.path);
    throw err;
  }
  return { folder: "trashed", trashedTo };
}

/** Turns any text into a plain file name with no path parts. */
export function safeFilename(name, fallback = "file") {
  const clean = String(name ?? "")
    .replace(/[^a-zA-Z0-9._\- ]/g, "_")
    .trim();
  if (/^[. ]*$/.test(clean)) return fallback; // "", ".", ".."
  const ext = extname(clean).slice(0, 20);
  return clean.slice(0, clean.length - extname(clean).length).slice(0, 120) + ext;
}

const DOCUMENT_EXT = /\.(txt|text|md|markdown|pdf|docx?|rtf|odt|html?)$/i;

/** "essay", "essay.txt" and "essay.pdf" all become "essay.pdf" for ext "pdf". */
export function withExtension(name, ext) {
  let stem = String(name ?? "").trim();
  while (DOCUMENT_EXT.test(stem)) stem = stem.replace(DOCUMENT_EXT, "").trim();
  return `${stem || "document"}.${ext}`;
}

/** Picks quick_generate's output format from the argument, then the file name. */
export function pickFormat(format, filename) {
  const known = ["txt", "pdf", "docx"];
  const asked = String(format ?? "").trim().toLowerCase().replace(/^\./, "");
  if (asked) return known.includes(asked) ? asked : "txt";
  const ext = extname(String(filename ?? "")).slice(1).toLowerCase();
  return known.includes(ext) ? ext : "txt";
}

function writeWithFlags(path, content, flags) {
  const fd = fs.openSync(path, flags, 0o644);
  try {
    fs.writeFileSync(fd, content);
  } finally {
    fs.closeSync(fd);
  }
}

/** Writes a file directly inside dir, replacing a file of that name but never following a symlink. */
export function writeFileIn(dir, filename, content) {
  const path = directChild(dir, safeFilename(filename));
  if (lstatOrNull(path)?.isSymbolicLink())
    throw new Error(`"${basename(path)}" is a symlink, so it was not written.`);
  writeWithFlags(path, content, O_WRONLY | O_CREAT | O_TRUNC | O_NOFOLLOW);
  return path;
}

/** Like writeFileIn, but picks "name (2).ext" and so on instead of replacing a file. */
export function writeNewFileIn(dir, filename, content, isTaken = () => false) {
  const safe = safeFilename(filename);
  const ext = extname(safe);
  const stem = safe.slice(0, safe.length - ext.length);
  for (let n = 1; n < 10000; n++) {
    const candidate = n === 1 ? safe : `${stem} (${n})${ext}`;
    if (isTaken(candidate)) continue;
    const path = directChild(dir, candidate);
    try {
      writeWithFlags(path, content, O_WRONLY | O_CREAT | O_EXCL);
      return path;
    } catch (err) {
      if (err.code !== "EEXIST") throw err;
    }
  }
  throw new Error(`Too many files named "${safe}".`);
}
