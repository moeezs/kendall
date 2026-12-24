import { useEffect, useState, type FormEvent } from "react";
import { Button, Dialog, TextField } from "../../components/ui";
import { describeError } from "../../lib/errors";
import { listFiles, type FileInfo } from "../../services/files";
import { addProjectFile } from "../../services/projects";

export const folderOf = (path: string) => path.split("/").slice(-2)[0];

interface AddFilesDialogProps {
  projectId: string;
  added: FileInfo[];
  onClose: () => void;
  onAdded: () => void;
}

export function AddFilesDialog({ projectId, added, onClose, onAdded }: AddFilesDialogProps) {
  const [files, setFiles] = useState<FileInfo[]>();
  const [search, setSearch] = useState("");
  const [chosen, setChosen] = useState<ReadonlySet<number>>(new Set());
  const [error, setError] = useState("");

  useEffect(() => {
    listFiles()
      .then(setFiles)
      .catch((err) => setError(describeError(err)));
  }, []);

  const available = files?.filter((file) => !added.some((other) => other.id === file.id)) ?? [];
  const query = search.trim().toLowerCase();
  const shown = available.filter((file) => `${file.filename} ${folderOf(file.path)}`.toLowerCase().includes(query));

  function toggle(id: number) {
    const next = new Set(chosen);
    if (!next.delete(id)) next.add(id);
    setChosen(next);
  }

  async function add(event: FormEvent) {
    event.preventDefault();
    try {
      for (const id of chosen) await addProjectFile(projectId, id);
      onAdded();
    } catch (err) {
      setError(describeError(err));
    }
  }

  return (
    <form onSubmit={add}>
      <Dialog
        title="Add files"
        detail="Choose from the files Kendall has filed."
        onClose={onClose}
        action={
          <Button type="submit" variant="primary" disabled={chosen.size === 0}>
            Add
          </Button>
        }
      >
        <TextField id="file-search" label="Search files" value={search} onChange={(e) => setSearch(e.target.value)} />
        <div className="mt-3 max-h-[40vh] overflow-y-auto">
          {shown.map((file) => (
            <label key={file.id} className="flex min-h-11 items-center gap-3 py-1.5">
              <input
                type="checkbox"
                className="size-4.5 flex-none accent-accent"
                checked={chosen.has(file.id)}
                onChange={() => toggle(file.id)}
              />
              <span className="min-w-0 wrap-anywhere">
                <span className="block font-semibold">{file.filename}</span>
                <span className="block text-small text-muted">{folderOf(file.path)}</span>
              </span>
            </label>
          ))}
          {files && shown.length === 0 && (
            <p className="text-muted">{available.length ? "No files match." : "There are no more files to add."}</p>
          )}
        </div>
        {error && (
          <p role="alert" className="mt-2 text-small text-danger">
            The files couldn't be added. {error}
          </p>
        )}
      </Dialog>
    </form>
  );
}
