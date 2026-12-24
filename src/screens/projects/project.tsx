import { useCallback, useEffect, useState } from "react";
import { Banner, Button, Card, EmptyState, PageHeader, Row, Section } from "../../components/ui";
import { count, describeDay } from "../../lib/dates";
import { describeError, describeFileError } from "../../lib/errors";
import { exportDocx, exportPdf } from "../../services/exportDocument";
import type { FileInfo } from "../../services/files";
import type { Provider } from "../../services/llm";
import {
  addDraft,
  listDrafts,
  listProjectFiles,
  removeProjectFile,
  type Project,
  type SavedDraft,
} from "../../services/projects";
import { DraftArticle, PromptForm, RevisingNote, VersionsDialog, WritingRows } from "./draft";
import { AddFilesDialog, folderOf } from "./files";
import { discardJob, revise, stopWriting, useJobs, write } from "./writing";

interface ProjectPageProps {
  project: Project;
  provider?: Provider;
  onOpenSettings: () => void;
  onBack: () => void;
}

export function ProjectPage({ project, provider, onOpenSettings, onBack }: ProjectPageProps) {
  const [files, setFiles] = useState<FileInfo[]>();
  const [versions, setVersions] = useState<SavedDraft[]>([]);
  const [dialog, setDialog] = useState<"files" | "versions">();
  const [problem, setProblem] = useState<{ title: string; detail: string }>();
  const job = useJobs().get(project.id);

  const refresh = useCallback(async () => {
    try {
      const [linked, drafts] = await Promise.all([listProjectFiles(project.id), listDrafts(project.id)]);
      setFiles(linked);
      setVersions(drafts);
    } catch (err) {
      setProblem({ title: "This project couldn't be read", detail: describeError(err) });
    }
  }, [project.id]);

  useEffect(() => {
    refresh();
  }, [refresh, job?.running]);

  if (!files) return problem ? <Banner {...problem} /> : null;

  const draft = job?.draft ?? versions[0];
  const isWriting = job?.running && job.kind === "write";
  const isRevising = job?.running && job.kind === "revise";
  const written = draft?.sections.filter((section) => section.text).length ?? 0;
  const isUnfinished = draft !== undefined && written < draft.sections.length;
  const shownProblem = problem ?? job?.problem;

  async function attempt(title: string, action: () => Promise<unknown>) {
    setProblem(undefined);
    try {
      await action();
    } catch (err) {
      setProblem({ title, detail: describeFileError(err) });
    }
  }

  const remove = (file: FileInfo) =>
    attempt(`${file.filename} wasn't removed`, async () => {
      await removeProjectFile(project.id, file.id);
      await refresh();
    });

  const bringBack = (version: SavedDraft) =>
    attempt("That version wasn't brought back", async () => {
      setDialog(undefined);
      await addDraft(project.id, version);
      discardJob(project.id);
      await refresh();
    });

  function start(action: () => void) {
    setProblem(undefined);
    action();
  }

  function describe() {
    const fileCount = count(files!.length, "file");
    if (isWriting) return `${fileCount}, writing now`;
    if (isRevising) return `${fileCount}, revising now`;
    return `${fileCount}, ${draft ? `last edited ${describeDay(draft.savedAt)}` : "no draft yet"}`;
  }

  const addButton = (variant: "secondary" | "quiet") => (
    <Button variant={variant} onClick={() => setDialog("files")}>
      Add files
    </Button>
  );

  const fileCard = files.length > 0 && (
    <Card>
      {files.map((file) => (
        <Row key={file.id} icon="file" name={file.filename} detail={folderOf(file.path)}>
          <Button aria-label={`Remove ${file.filename}`} onClick={() => remove(file)}>
            Remove
          </Button>
        </Row>
      ))}
    </Card>
  );

  return (
    <>
      <Button variant="quiet" className="-mt-6 -ml-2.5 block" onClick={onBack}>
        All projects
      </Button>
      <PageHeader title={project.name} detail={describe()}>
        {isWriting ? (
          <Button disabled={job.stopping} onClick={() => stopWriting(project.id)}>
            {job.stopping ? "Stopping" : "Stop"}
          </Button>
        ) : written > 0 ? (
          <>
            <Button onClick={() => attempt("The Word file wasn't saved", () => exportDocx(project.name, draft!))}>
              Export Word
            </Button>
            <Button
              variant="primary"
              onClick={() => attempt("The PDF wasn't saved", () => exportPdf(project.name, draft!))}
            >
              Export PDF
            </Button>
          </>
        ) : (
          addButton("secondary")
        )}
      </PageHeader>

      {!provider && (
        <Banner title="No AI set up" detail="Kendall needs one before it can write.">
          <Button variant="primary" onClick={onOpenSettings}>
            Set up AI
          </Button>
        </Banner>
      )}
      {shownProblem && !isUnfinished && <Banner {...shownProblem} />}
      {isUnfinished && !job?.running && (
        <Banner
          title={shownProblem?.title ?? "This draft isn't finished"}
          detail={`${shownProblem?.detail ?? ""} ${written} of ${count(draft.sections.length, "section")} saved.`}
        >
          <Button disabled={!provider} onClick={() => start(() => write(project, draft))}>
            Continue
          </Button>
        </Banner>
      )}

      {!isWriting &&
        (written > 0 ? (
          <Section title="Files in this project" action={addButton("quiet")}>
            {fileCard}
          </Section>
        ) : (
          fileCard
        ))}

      <Section
        title="Draft"
        action={
          versions.length > 1 && !job?.running ? (
            <Button variant="quiet" onClick={() => setDialog("versions")}>
              Earlier versions
            </Button>
          ) : (
            // Keeps the heading the same height with and without the button.
            <span />
          )
        }
      >
        {isWriting ? (
          <WritingRows job={job} providerLabel={provider?.label ?? "The AI service"} />
        ) : draft ? (
          <DraftArticle draft={draft} />
        ) : (
          <EmptyState
            icon="document"
            title="Nothing written yet"
            detail="Say what you need below. Kendall writes from the files in this project."
          />
        )}
      </Section>

      {isWriting && (
        <p className="mt-3.5 text-small text-muted">
          You can leave this screen. The draft is saved as each section finishes.
        </p>
      )}
      {isRevising && <RevisingNote job={job} providerLabel={provider?.label ?? "The AI service"} />}
      {!isWriting && written === 0 && (
        <PromptForm
          key="write"
          id="write-request"
          label="What should Kendall write?"
          placeholder="A two-page summary for the team"
          action="Write"
          defaultValue={job?.request}
          disabled={!provider}
          onSubmit={(request) => start(() => write(project, request))}
        />
      )}
      {!isWriting && draft && !isUnfinished && (
        <PromptForm
          // A new version empties the box. A failed change keeps what was typed.
          key={draft.id}
          id="change-request"
          label="Ask for a change"
          placeholder="Make the second section shorter"
          action="Revise"
          disabled={!provider || Boolean(isRevising)}
          onSubmit={(instructions) => start(() => revise(project, draft, instructions))}
        />
      )}

      {dialog === "files" && (
        <AddFilesDialog
          projectId={project.id}
          added={files}
          onClose={() => setDialog(undefined)}
          onAdded={() => {
            setDialog(undefined);
            refresh();
          }}
        />
      )}
      {dialog === "versions" && (
        <VersionsDialog versions={versions.slice(1)} onBringBack={bringBack} onClose={() => setDialog(undefined)} />
      )}
    </>
  );
}
