import { useState } from "react";
import { mkdir } from "@tauri-apps/plugin-fs";
import { describeError } from "../../lib/errors";
import { nameProblem } from "../../lib/names";
import { trashProject } from "../../lib/native";
import { kendallPath } from "../../lib/paths";
import { createProject, deleteProject, getProjects, type Project } from "../../services/database";

function isSameFolder(a: string, b: string): boolean {
  const normalize = (name: string) => name.trim().normalize("NFC").toLowerCase();
  return normalize(a) === normalize(b);
}

function whyFolderStays(project: Project, projects: Project[]): string | null {
  if (nameProblem(project.name)) {
    return "Its name isn't a valid folder name, so nothing on disk is touched.";
  }
  if (projects.some((other) => other.id !== project.id && isSameFolder(other.name, project.name))) {
    return "Another project uses the same folder, so the folder stays.";
  }
  return null;
}

interface NewProjectDialogProps {
  onClose: () => void;
  onCreated: (id: string) => void;
}

export function NewProjectDialog({ onClose, onCreated }: NewProjectDialogProps) {
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState(false);

  async function create() {
    if (isCreating) return;
    const projectName = name.trim();
    const problem = nameProblem(projectName);
    if (problem) return setError(problem);

    setIsCreating(true);
    try {
      const existing = await getProjects();
      if (existing.some((project) => isSameFolder(project.name, projectName))) {
        return setError("A project with that name already exists.");
      }
      await mkdir(await kendallPath("Projects", projectName), { recursive: true });
      const id = crypto.randomUUID();
      await createProject(id, projectName);
      onCreated(id);
    } catch (err) {
      setError(`Couldn't create the project: ${describeError(err)}`);
    } finally {
      setIsCreating(false);
    }
  }

  return (
    <div className="fixed inset-0 z-100 flex items-center justify-center bg-black/50 backdrop-blur-sm">
      <div className="bg-[#18181b] border border-[#474848]/30 rounded-xl p-6 w-full max-w-sm shadow-2xl">
        <h3 className="text-lg font-bold text-[#e7e5e5] mb-4">New Project</h3>
        <input
          type="text"
          autoFocus
          placeholder="Project name"
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            setError(null);
          }}
          onKeyDown={(e) => e.key === "Enter" && create()}
          className="w-full bg-[#202022] border border-[#474848]/30 rounded-lg p-3 text-[#e7e5e5] placeholder:text-[#acabab] focus:outline-none focus:border-[#adc6ff] transition-colors mb-6"
        />
        {error && <p className="text-xs text-red-400 bg-red-500/10 px-3 py-2 rounded-lg mb-4">{error}</p>}
        <div className="flex items-center justify-end gap-3">
          <button
            onClick={onClose}
            className="px-4 py-2 text-sm font-semibold text-[#acabab] hover:text-[#e7e5e5] transition-colors cursor-pointer"
          >
            Cancel
          </button>
          <button
            onClick={create}
            disabled={isCreating}
            className="px-4 py-2 bg-[#adc6ff] text-[#003d87] text-sm font-bold rounded-lg hover:bg-[#97b9ff] transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
          >
            Create
          </button>
        </div>
      </div>
    </div>
  );
}

interface DeleteProjectDialogProps {
  project: Project;
  projects: Project[];
  onClose: () => void;
  onDeleted: () => void;
}

export function DeleteProjectDialog({ project, projects, onClose, onDeleted }: DeleteProjectDialogProps) {
  const [error, setError] = useState<string | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  async function confirmDelete() {
    if (isDeleting) return;
    setIsDeleting(true);
    setError(null);
    try {
      const latestProjects = await getProjects();
      if (!whyFolderStays(project, latestProjects)) await trashProject(project.name);
      await deleteProject(project.id);
      onDeleted();
    } catch (err) {
      setError(`The project wasn't deleted. ${describeError(err)}`);
      setIsDeleting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-100 flex items-center justify-center bg-black/50 backdrop-blur-sm">
      <div className="bg-[#18181b] border border-[#474848]/30 rounded-xl p-6 w-full max-w-sm shadow-2xl">
        <h3 className="text-lg font-bold text-[#e7e5e5] mb-4 break-words">Delete “{project.name}”?</h3>
        <p className="text-sm text-[#acabab] mb-6">
          {whyFolderStays(project, projects) ?? "Its folder goes to the Trash."} Files linked to it stay where they are.
        </p>
        {error && <p className="text-xs text-red-400 bg-red-500/10 px-3 py-2 rounded-lg mb-4">{error}</p>}
        <div className="flex items-center justify-end gap-3">
          <button
            onClick={onClose}
            disabled={isDeleting}
            className="px-4 py-2 text-sm font-semibold text-[#acabab] hover:text-[#e7e5e5] transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
          >
            Cancel
          </button>
          <button
            onClick={confirmDelete}
            disabled={isDeleting}
            className="px-4 py-2 bg-[#adc6ff] text-[#003d87] text-sm font-bold rounded-lg hover:bg-[#97b9ff] transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
          >
            {isDeleting ? "Deleting…" : "Delete"}
          </button>
        </div>
      </div>
    </div>
  );
}
