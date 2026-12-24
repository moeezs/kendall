import { useCallback, useEffect, useState } from "react";
import { Banner, Button, Card, EmptyState, PageHeader, Row } from "../components/ui";
import { count, describeDay } from "../lib/dates";
import { describeError } from "../lib/errors";
import type { Provider } from "../services/llm";
import { listProjects, type ProjectSummary } from "../services/projects";
import { DeleteProjectDialog, NewProjectDialog } from "./projects/dialogs";
import { ProjectPage } from "./projects/project";
import { getJobs, useJobs } from "./projects/writing";

/** The project being written, so coming back to this screen shows it. */
const busyProject = () => [...getJobs()].find(([, job]) => job.running)?.[0];

interface ProjectsProps {
  provider?: Provider;
  onOpenSettings: () => void;
}

export function Projects({ provider, onOpenSettings }: ProjectsProps) {
  const [projects, setProjects] = useState<ProjectSummary[]>();
  const [openId, setOpenId] = useState(busyProject);
  const [isCreating, setIsCreating] = useState(false);
  const [toDelete, setToDelete] = useState<ProjectSummary>();
  const [error, setError] = useState("");
  const jobs = useJobs();

  const refresh = useCallback(async () => {
    try {
      setProjects(await listProjects());
      setError("");
    } catch (err) {
      setError(describeError(err));
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh, openId]);

  if (!projects) return error && <Banner title="Your projects couldn't be read" detail={error} />;

  const open = projects.find((project) => project.id === openId);
  if (open) {
    return (
      <ProjectPage
        key={open.id}
        project={open}
        provider={provider}
        onOpenSettings={onOpenSettings}
        onBack={() => setOpenId(undefined)}
      />
    );
  }

  function describe({ id, files, edited }: ProjectSummary) {
    if (jobs.get(id)?.running) return `${count(files, "file")}, writing now`;
    const draft = edited ? `1 draft, edited ${describeDay(edited)}` : "no draft yet";
    return `${count(files, "file")}, ${draft}`;
  }

  const newButton = (
    <Button variant="primary" onClick={() => setIsCreating(true)}>
      New project
    </Button>
  );

  return (
    <>
      <PageHeader title="Projects" detail="Group files and write from them.">
        {projects.length > 0 && newButton}
      </PageHeader>
      {error && <Banner title="Your projects couldn't be read" detail={error} />}
      {projects.length === 0 ? (
        <EmptyState
          icon="document"
          title="No projects yet"
          detail="A project holds the files you want to write from, and the drafts you make."
        >
          {newButton}
        </EmptyState>
      ) : (
        <Card>
          {projects.map((project) => (
            <Row key={project.id} icon="file" name={project.name} detail={describe(project)}>
              <Button aria-label={`Open ${project.name}`} onClick={() => setOpenId(project.id)}>
                Open
              </Button>
              <Button aria-label={`Delete ${project.name}`} onClick={() => setToDelete(project)}>
                Delete
              </Button>
            </Row>
          ))}
        </Card>
      )}

      {isCreating && (
        <NewProjectDialog
          onClose={() => setIsCreating(false)}
          onCreated={(project) => {
            setIsCreating(false);
            setOpenId(project.id);
          }}
        />
      )}
      {toDelete && (
        <DeleteProjectDialog
          project={toDelete}
          projects={projects}
          onClose={() => setToDelete(undefined)}
          onDeleted={() => {
            setToDelete(undefined);
            refresh();
          }}
        />
      )}
    </>
  );
}
