import { TELEGRAM_BOT } from "../../lib/features";
import type { Project } from "../../services/database";
import { BotToggle } from "./bot-toggle";

interface ProjectSidebarProps {
  projects: Project[];
  activeId: string | null;
  onSelect: (id: string) => void;
  onNew: () => void;
  onDelete: (project: Project) => void;
}

export function ProjectSidebar({ projects, activeId, onSelect, onNew, onDelete }: ProjectSidebarProps) {
  return (
    <aside className="w-52 shrink-0 flex flex-col border-r border-[#474848]/20 pr-4 pt-2 overflow-hidden">
      <div className="flex items-center justify-between mb-4">
        <h3 className="text-xs font-bold text-[#acabab] uppercase tracking-widest">Projects</h3>
        <button
          onClick={onNew}
          className="flex items-center justify-center w-6 h-6 text-[#acabab] hover:text-[#adc6ff] rounded-md hover:bg-[#202022] transition-colors cursor-pointer"
          title="New project"
        >
          <span className="material-symbols-outlined text-base">add</span>
        </button>
      </div>

      <div className="flex-1 overflow-y-auto space-y-1 min-h-0">
        {projects.length === 0 && <p className="text-[10px] text-[#acabab]/50 mt-4 text-center">No projects yet</p>}
        {projects.map((project) => (
          <div
            key={project.id}
            onClick={() => onSelect(project.id)}
            className={`group flex items-center gap-2 px-2.5 py-2 rounded-lg cursor-pointer transition-all text-sm ${
              activeId === project.id ? "bg-[#adc6ff]/10 text-[#adc6ff]" : "text-[#e7e5e5] hover:bg-[#202022]"
            }`}
          >
            <span className="material-symbols-outlined text-sm shrink-0">folder_open</span>
            <span className="truncate flex-1 font-medium">{project.name}</span>
            <button
              onClick={(e) => {
                e.stopPropagation();
                onDelete(project);
              }}
              className="hidden group-hover:flex items-center justify-center w-5 h-5 text-red-400/60 hover:text-red-400 rounded transition-colors cursor-pointer shrink-0"
              title="Delete project"
            >
              <span className="material-symbols-outlined text-[14px]">close</span>
            </button>
          </div>
        ))}
      </div>

      {TELEGRAM_BOT && <BotToggle />}
    </aside>
  );
}
