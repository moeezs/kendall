import { mkdir } from "@tauri-apps/plugin-fs";
import { parseSavedDate } from "../lib/dates";
import { nameProblem, safeName } from "../lib/names";
import { trashProject } from "../lib/native";
import { kendallPath } from "../lib/paths";
import { execute, select } from "./database";
import type { Draft, SourceFile } from "./documents";
import { saveDocx } from "./exportDocument";
import type { FileInfo } from "./files";

export interface Project {
  id: string;
  name: string;
}

export interface ProjectSummary extends Project {
  files: number;
  /** When the draft last changed, if there is one. */
  edited?: Date;
}

export interface SavedDraft extends Draft {
  id: number;
  savedAt: Date;
}

export async function listProjects(): Promise<ProjectSummary[]> {
  const rows = await select<Project & { files: number; edited: string | null }>(
    `SELECT p.id, p.name,
       (SELECT COUNT(*) FROM project_files pf JOIN files f ON f.id = pf.file_id WHERE pf.project_id = p.id) AS files,
       (SELECT MAX(created_at) FROM drafts d WHERE d.project_id = p.id) AS edited
     FROM projects p
     ORDER BY p.created_at DESC`,
  );
  return rows.map(({ edited, ...project }) => ({ ...project, edited: edited ? parseSavedDate(edited) : undefined }));
}

const isSameName = (a: string, b: string) =>
  a.trim().normalize("NFC").toLowerCase() === b.trim().normalize("NFC").toLowerCase();

export async function createProject(name: string): Promise<Project> {
  const project = { id: crypto.randomUUID(), name: name.trim() };
  if ((await listProjects()).some((other) => isSameName(other.name, project.name))) {
    throw new Error("A project with that name already exists.");
  }
  await mkdir(await kendallPath("Projects", project.name), { recursive: true });
  await execute("INSERT INTO projects (id, name) VALUES ($1, $2)", [project.id, project.name]);
  return project;
}

/** Makes the title a valid name, with a number if it is taken. */
export async function createProjectFor(title: string): Promise<Project> {
  const projects = await listProjects();
  let name = safeName(title);
  for (let number = 2; projects.some((other) => isSameName(other.name, name)); number++) {
    name = `${safeName(title)} (${number})`;
  }
  return createProject(name);
}

/** Why deleting the project must leave the disk alone, if it must. */
export function keptFolderReason(project: Project, projects: Project[]): string | null {
  if (nameProblem(project.name)) return "Its name isn't a valid folder name, so nothing on disk is touched.";
  const isShared = projects.some((other) => other.id !== project.id && isSameName(other.name, project.name));
  return isShared ? "Another project uses the same folder, so the folder stays." : null;
}

export async function deleteProject(project: Project): Promise<void> {
  if (!keptFolderReason(project, await listProjects())) {
    // Drafts live in the app, so the latest one is put in the folder to reach the Trash with it.
    const [draft] = await listDrafts(project.id);
    if (draft?.sections.some((section) => section.text)) await saveDocx(project.name, draft);
    await trashProject(project.name);
  }
  await execute("DELETE FROM drafts WHERE project_id = $1", [project.id]);
  await execute("DELETE FROM project_files WHERE project_id = $1", [project.id]);
  await execute("DELETE FROM projects WHERE id = $1", [project.id]);
}

export function listProjectFiles(projectId: string) {
  return select<FileInfo>(
    `SELECT f.id, f.path, f.filename, f.created_at
     FROM project_files pf
     JOIN files f ON pf.file_id = f.id
     WHERE pf.project_id = $1
     ORDER BY f.filename`,
    [projectId],
  );
}

export async function getSources(projectId: string): Promise<SourceFile[]> {
  return select<SourceFile>(
    `SELECT f.filename, COALESCE(f.content, '') AS content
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

/** Every version, newest first. */
export async function listDrafts(projectId: string): Promise<SavedDraft[]> {
  const rows = await select<{ id: number; title: string; sections: string; created_at: string }>(
    "SELECT id, title, sections, created_at FROM drafts WHERE project_id = $1 ORDER BY id DESC",
    [projectId],
  );
  return rows.map((row) => ({
    id: row.id,
    title: row.title,
    sections: JSON.parse(row.sections),
    savedAt: parseSavedDate(row.created_at),
  }));
}

/** Saves a new version and returns its id. */
export async function addDraft(projectId: string, draft: Draft): Promise<number> {
  await execute("INSERT INTO drafts (project_id, title, sections) VALUES ($1, $2, $3)", [
    projectId,
    draft.title,
    JSON.stringify(draft.sections),
  ]);
  const [{ id }] = await select<{ id: number }>("SELECT MAX(id) AS id FROM drafts WHERE project_id = $1", [projectId]);
  return id;
}

export function updateDraft(id: number, draft: Draft) {
  return execute("UPDATE drafts SET title = $2, sections = $3, created_at = CURRENT_TIMESTAMP WHERE id = $1", [
    id,
    draft.title,
    JSON.stringify(draft.sections),
  ]);
}
