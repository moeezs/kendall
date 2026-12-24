import { useEffect, useState } from "react";
import { getProjects, type Project } from "../../services/database";
import { DocumentWorkspace } from "./document-workspace";
import { DeleteProjectDialog, NewProjectDialog } from "./project-dialogs";
import { ProjectFiles } from "./project-files";
import { ProjectSidebar } from "./project-sidebar";

export function WorkSection() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [projectToDelete, setProjectToDelete] = useState<Project | null>(null);

  const activeProject = projects.find((project) => project.id === activeId);

  async function refreshProjects() {
    try {
      setProjects(await getProjects());
    } catch (err) {
      console.error("Failed to load projects:", err);
    }
  }

  useEffect(() => {
    refreshProjects();
  }, []);

  async function handleCreated(id: string) {
    setIsCreating(false);
    await refreshProjects();
    setActiveId(id);
  }

  async function handleDeleted(id: string) {
    setProjectToDelete(null);
    if (activeId === id) setActiveId(null);
    await refreshProjects();
  }

  return (
    <div className="flex-1 flex overflow-hidden relative">
      <ProjectSidebar
        projects={projects}
        activeId={activeId}
        onSelect={setActiveId}
        onNew={() => setIsCreating(true)}
        onDelete={setProjectToDelete}
      />

      {activeProject && <ProjectFiles key={activeProject.id} project={activeProject} />}

      <main className="flex-1 flex flex-col overflow-hidden pl-6 pr-4 pt-2 pb-4">
        {activeProject ? (
          <DocumentWorkspace key={activeProject.id} project={activeProject} />
        ) : (
          <div className="flex flex-col items-center justify-center h-full opacity-60">
            <span className="material-symbols-outlined text-5xl text-[#acabab] mb-4">work</span>
            <p className="text-[#acabab] text-sm">Select or create a project to get started.</p>
          </div>
        )}
      </main>

      {isCreating && <NewProjectDialog onClose={() => setIsCreating(false)} onCreated={handleCreated} />}
      {projectToDelete && (
        <DeleteProjectDialog
          project={projectToDelete}
          projects={projects}
          onClose={() => setProjectToDelete(null)}
          onDeleted={() => handleDeleted(projectToDelete.id)}
        />
      )}
    </div>
  );
}
