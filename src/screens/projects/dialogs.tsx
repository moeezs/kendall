import { useState, type FormEvent } from "react";
import { Banner, Button, Dialog, TextField } from "../../components/ui";
import { describeError, describeFileError } from "../../lib/errors";
import { nameProblem } from "../../lib/names";
import {
  createProject,
  deleteProject,
  keptFolderReason,
  type Project,
  type ProjectSummary,
} from "../../services/projects";
import { discardJob } from "./writing";

export function NewProjectDialog({ onClose, onCreated }: { onClose: () => void; onCreated: (p: Project) => void }) {
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [isBusy, setIsBusy] = useState(false);

  async function create(event: FormEvent) {
    event.preventDefault();
    const problem = nameProblem(name);
    if (problem) return setError(problem);

    setIsBusy(true);
    try {
      onCreated(await createProject(name));
    } catch (err) {
      setError(describeFileError(err));
      setIsBusy(false);
    }
  }

  return (
    <form onSubmit={create}>
      <Dialog
        title="New project"
        detail="Give it a name you'll recognise."
        onClose={onClose}
        action={
          <Button type="submit" variant="primary" disabled={isBusy}>
            Create
          </Button>
        }
      >
        <TextField
          id="project-name"
          label="Name"
          autoFocus
          value={name}
          error={error}
          onChange={(e) => {
            setName(e.target.value);
            setError("");
          }}
        />
      </Dialog>
    </form>
  );
}

function describeDeletion(project: ProjectSummary, projects: Project[]): string {
  const kept = keptFolderReason(project, projects);
  const folder = kept ? `Its drafts are deleted. ${kept}` : "Its folder and drafts go to the Trash.";
  if (project.files === 0) return folder;
  if (project.files === 1) return `${folder} The 1 file in it stays where it is.`;
  return `${folder} The ${project.files} files in it stay where they are.`;
}

interface DeleteProjectDialogProps {
  project: ProjectSummary;
  projects: Project[];
  onClose: () => void;
  onDeleted: () => void;
}

export function DeleteProjectDialog({ project, projects, onClose, onDeleted }: DeleteProjectDialogProps) {
  const [error, setError] = useState("");
  const [isBusy, setIsBusy] = useState(false);

  async function confirm() {
    setIsBusy(true);
    setError("");
    discardJob(project.id);
    try {
      await deleteProject(project);
      onDeleted();
    } catch (err) {
      setError(describeError(err));
      setIsBusy(false);
    }
  }

  return (
    <Dialog
      title={`Delete ${project.name}?`}
      detail={describeDeletion(project, projects)}
      onClose={onClose}
      action={
        <Button variant="danger" disabled={isBusy} onClick={confirm}>
          Delete project
        </Button>
      }
    >
      {error && <Banner title="The project wasn't deleted" detail={error} />}
    </Dialog>
  );
}
