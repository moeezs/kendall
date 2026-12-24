import { useCallback, useEffect, useState, type FormEvent } from "react";
import { exists, mkdir } from "@tauri-apps/plugin-fs";
import { openPath } from "@tauri-apps/plugin-opener";
import {
  Banner,
  Button,
  Card,
  Dialog,
  EmptyState,
  FolderLabel,
  PageHeader,
  Row,
  TextField,
  Toggle,
} from "../components/ui";
import type { Filing } from "../hooks/useFiling";
import { describeDay, parseSavedDate } from "../lib/dates";
import { describeFileError } from "../lib/errors";
import { nameProblem, RESERVED_FOLDERS } from "../lib/names";
import { getKendallHome, kendallPath } from "../lib/paths";
import { folderOf, listFiles, type FileInfo } from "../services/files";

type ListedFile = FileInfo & { folder: string };

interface Problem {
  title: string;
  detail: string;
}

export function Files({ filing }: { filing: Filing }) {
  const [files, setFiles] = useState<ListedFile[]>();
  const [search, setSearch] = useState("");
  const [folder, setFolder] = useState<string>();
  const [isAdding, setIsAdding] = useState(false);
  const [problem, setProblem] = useState<Problem>();

  const load = useCallback(async () => {
    try {
      const home = await getKendallHome();
      setFiles((await listFiles()).map((file) => ({ ...file, folder: folderOf(file.path, home) })));
      setProblem(undefined);
    } catch (err) {
      console.error("Failed to list the files:", err);
      setProblem({ title: "Kendall couldn't load your files", detail: "Quit Kendall, open it again and come back." });
    }
  }, []);

  useEffect(() => void load(), [load, filing.filedToday]);

  async function open(file: ListedFile) {
    setProblem(undefined);
    try {
      await openPath(file.path);
    } catch (err) {
      console.error("Failed to open the file:", err);
      setProblem({
        title: `Kendall couldn't open ${file.filename}`,
        detail: "It may have been moved or deleted. Look for it in Finder.",
      });
    }
  }

  const query = search.trim().toLowerCase();
  const shown = files?.filter(
    (file) =>
      (!folder || file.folder.split("/")[0] === folder) &&
      `${file.filename}\n${file.folder}`.toLowerCase().includes(query),
  );

  return (
    <>
      <PageHeader title="Files" detail="Everything Kendall has read and can search.">
        <Button onClick={() => setIsAdding(true)}>New folder</Button>
      </PageHeader>
      {problem && <Banner {...problem} />}
      <TextField
        id="file-search"
        label="Search files"
        placeholder="Name or folder"
        value={search}
        onChange={(event) => setSearch(event.target.value)}
      />
      <div className="mt-3.5 mb-5 flex flex-wrap gap-2">
        <Toggle pressed={!folder} onClick={() => setFolder(undefined)}>
          All
        </Toggle>
        {filing.folders.map((name) => (
          <Toggle key={name} pressed={folder === name} onClick={() => setFolder(name)}>
            {name}
          </Toggle>
        ))}
      </div>

      {shown && shown.length > 0 && (
        <Card>
          {shown.map((file) => (
            <Row
              key={file.id}
              icon="file"
              name={file.filename}
              detail={`Added ${describeDay(parseSavedDate(file.created_at))}`}
            >
              <FolderLabel name={file.folder} />
              <Button aria-label={`Open ${file.filename}`} onClick={() => open(file)}>
                Open
              </Button>
            </Row>
          ))}
        </Card>
      )}
      {files && shown?.length === 0 && (
        <EmptyState
          icon="folder"
          title={files.length ? "No files match" : "No files yet"}
          detail={files.length ? "Try another name or folder." : "Add files in the Inbox and they will be listed here."}
        />
      )}

      {isAdding && <NewFolder onClose={() => setIsAdding(false)} onCreated={filing.refreshFolders} />}
    </>
  );
}

function NewFolder({ onClose, onCreated }: { onClose: () => void; onCreated: () => Promise<void> }) {
  const [name, setName] = useState("");
  const [error, setError] = useState<string>();

  async function create(event: FormEvent) {
    event.preventDefault();
    const trimmed = name.trim();
    const invalid = nameProblem(trimmed);
    if (invalid) return setError(invalid);
    if (RESERVED_FOLDERS.some((reserved) => reserved.toLowerCase() === trimmed.toLowerCase())) {
      return setError("Kendall uses that name. Choose another.");
    }
    try {
      const path = await kendallPath(trimmed);
      if (await exists(path)) return setError("A folder with that name already exists.");
      await mkdir(path);
      await onCreated();
      onClose();
    } catch (err) {
      console.error("Failed to create the folder:", err);
      setError(`Couldn't create the folder. ${describeFileError(err)}`);
    }
  }

  return (
    <form onSubmit={create} noValidate>
      <Dialog
        title="New folder"
        detail="Give it a name you'll recognise."
        onClose={onClose}
        action={
          <Button type="submit" variant="primary">
            Create
          </Button>
        }
      >
        <TextField
          id="folder-name"
          label="Name"
          value={name}
          error={error}
          onChange={(event) => {
            setName(event.target.value);
            setError(undefined);
          }}
        />
      </Dialog>
    </form>
  );
}
