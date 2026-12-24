import { useEffect, useState } from "react";
import { revealItemInDir } from "@tauri-apps/plugin-opener";
import {
  addProjectFile,
  getAllFilesMetadata,
  getProjectFiles,
  removeProjectFile,
  type FileInfo,
  type Project,
} from "../../services/database";

function fileIcon(filename: string): string {
  if (filename.endsWith(".pdf")) return "description";
  if (/\.(png|jpg|jpeg)$/i.test(filename)) return "image";
  return "article";
}

export function ProjectFiles({ project }: { project: Project }) {
  const [linkedFiles, setLinkedFiles] = useState<FileInfo[]>([]);
  const [pickerOpen, setPickerOpen] = useState(false);

  async function refresh() {
    try {
      setLinkedFiles(await getProjectFiles(project.id));
    } catch (err) {
      console.error("Failed to load project files:", err);
    }
  }

  useEffect(() => {
    refresh();
  }, []);

  async function toggleLink(file: FileInfo) {
    const isLinked = linkedFiles.some((linked) => linked.id === file.id);
    try {
      await (isLinked ? removeProjectFile(project.id, file.id) : addProjectFile(project.id, file.id));
      await refresh();
    } catch (err) {
      console.error("Failed to change the file link:", err);
    }
  }

  return (
    <>
      <div className="w-60 shrink-0 flex flex-col border-r border-[#474848]/20 px-4 pt-2 pb-4 overflow-hidden">
        <div className="shrink-0 mb-4">
          <h2 className="text-base font-bold text-[#e7e5e5] truncate">{project.name}</h2>
        </div>

        <div className="shrink-0 flex items-center justify-between mb-2">
          <h3 className="text-[10px] font-bold text-[#acabab] uppercase tracking-widest">Files</h3>
          <button
            onClick={() => setPickerOpen(true)}
            className="flex items-center gap-1 px-2 py-1 text-[10px] font-semibold text-[#acabab] hover:text-[#e7e5e5] bg-[#202022] hover:bg-[#28282a] rounded-full border border-[#474848]/20 transition-colors cursor-pointer"
          >
            <span className="material-symbols-outlined text-xs">attach_file</span>
            Link
          </button>
        </div>

        {linkedFiles.length === 0 ? (
          <div className="rounded-xl p-4 text-center border border-dashed border-[#474848]/30">
            <p className="text-[10px] text-[#acabab]">No files linked yet.</p>
          </div>
        ) : (
          <div className="flex-1 overflow-y-auto space-y-1 min-h-0">
            {linkedFiles.map((file) => (
              <div
                key={file.id}
                className="group flex items-center gap-2 bg-[#202022] rounded-lg px-3 py-2 border border-transparent hover:border-[#474848]/20 transition-all"
              >
                <span className="material-symbols-outlined text-[#acabab] text-sm shrink-0">
                  {fileIcon(file.filename)}
                </span>
                <span className="text-xs font-medium text-[#e7e5e5] truncate flex-1">{file.filename}</span>
                <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity shrink-0">
                  <button
                    onClick={() => revealItemInDir(file.path)}
                    className="flex items-center justify-center w-6 h-6 text-[#acabab] hover:text-[#adc6ff] rounded transition-colors cursor-pointer"
                    title="Reveal in Finder"
                  >
                    <span className="material-symbols-outlined text-[13px]">open_in_new</span>
                  </button>
                  <button
                    onClick={() => toggleLink(file)}
                    className="flex items-center justify-center w-6 h-6 text-red-400/60 hover:text-red-400 rounded transition-colors cursor-pointer"
                    title="Unlink"
                  >
                    <span className="material-symbols-outlined text-[13px]">link_off</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
      {pickerOpen && (
        <FilePicker linkedFiles={linkedFiles} onToggle={toggleLink} onClose={() => setPickerOpen(false)} />
      )}
    </>
  );
}

interface FilePickerProps {
  linkedFiles: FileInfo[];
  onToggle: (file: FileInfo) => void;
  onClose: () => void;
}

function FilePicker({ linkedFiles, onToggle, onClose }: FilePickerProps) {
  const [files, setFiles] = useState<FileInfo[] | null>(null);
  const [search, setSearch] = useState("");

  useEffect(() => {
    getAllFilesMetadata()
      .then(setFiles)
      .catch((err) => {
        console.error("Failed to load files:", err);
        setFiles([]);
      });
  }, []);

  if (!files) return null;

  const query = search.trim().toLowerCase();
  const matches = files.filter((file) => file.path.toLowerCase().includes(query));

  return (
    <div className="fixed inset-0 z-100 flex items-center justify-center bg-black/50 backdrop-blur-sm">
      <div className="bg-[#18181b] border border-[#474848]/30 rounded-xl p-6 w-full max-w-lg shadow-2xl max-h-[70vh] flex flex-col">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-lg font-bold text-[#e7e5e5]">Link Files</h3>
          <button onClick={onClose} className="text-[#acabab] hover:text-[#e7e5e5] cursor-pointer">
            <span className="material-symbols-outlined">close</span>
          </button>
        </div>
        <div className="flex items-center gap-2 border border-[#474848]/30 rounded-lg px-3 h-9 mb-3">
          <span className="material-symbols-outlined text-sm text-[#acabab]">search</span>
          <input
            autoFocus
            type="text"
            placeholder="Search indexed files..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            style={{ background: "transparent" }}
            className="flex-1 text-xs text-[#e7e5e5] placeholder:text-[#acabab]/50 outline-none caret-[#adc6ff] border-none"
          />
        </div>
        <div className="flex-1 overflow-y-auto space-y-1">
          {matches.length === 0 ? (
            <p className="text-xs text-[#acabab]/50 text-center mt-8">No indexed files found.</p>
          ) : (
            matches.map((file) => {
              const linked = linkedFiles.some((other) => other.id === file.id);
              return (
                <div
                  key={file.id}
                  onClick={() => onToggle(file)}
                  className={`flex items-center gap-3 px-3 py-2.5 rounded-lg cursor-pointer transition-all ${
                    linked
                      ? "bg-[#adc6ff]/10 border border-[#adc6ff]/30"
                      : "hover:bg-[#202022] border border-transparent"
                  }`}
                >
                  <span
                    className={`material-symbols-outlined text-base ${linked ? "text-[#adc6ff]" : "text-[#acabab]"}`}
                  >
                    {linked ? "check_circle" : "radio_button_unchecked"}
                  </span>
                  <span className="text-sm text-[#e7e5e5] truncate flex-1">{file.filename}</span>
                  <span className="text-[10px] text-[#acabab]/40 font-mono shrink-0">
                    {(file.content_length || 0).toLocaleString()}
                  </span>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
