import { useState } from "react";
import { describeError } from "../../lib/errors";
import { getProjectFileContents, type Project } from "../../services/database";
import { generateDocument, reviseDocument, type AgentStep } from "../../services/documents";
import { exportDocx, exportPdf } from "../../services/exportDocument";
import { AgentActivity } from "./agent-activity";
import { PromptBox } from "./prompt-box";

export function DocumentWorkspace({ project }: { project: Project }) {
  const [prompt, setPrompt] = useState("");
  const [instructions, setInstructions] = useState("");
  const [content, setContent] = useState("");
  const [steps, setSteps] = useState<AgentStep[]>([]);
  const [task, setTask] = useState<"generating" | "revising" | null>(null);

  const addStep = (step: AgentStep) => setSteps((previous) => [...previous, step]);

  async function readSources() {
    const files = await getProjectFileContents(project.id);
    return files.map((file) => ({ filename: file.filename, content: file.content ?? "" }));
  }

  async function generate() {
    if (!prompt.trim()) return;
    setTask("generating");
    setContent("");
    setSteps([]);
    try {
      setContent(await generateDocument(prompt, project.name, await readSources(), addStep));
    } catch (err) {
      addStep({ phase: "error", message: `Error: ${describeError(err)}` });
    } finally {
      setTask(null);
    }
  }

  async function revise() {
    if (!instructions.trim()) return;
    setTask("revising");
    setSteps([]);
    try {
      setContent(await reviseDocument(content, instructions, project.name, await readSources(), addStep));
      setInstructions("");
    } catch (err) {
      addStep({ phase: "error", message: `Error: ${describeError(err)}` });
    } finally {
      setTask(null);
    }
  }

  return (
    <div className="flex-1 flex flex-col overflow-hidden gap-3 min-h-0">
      <PromptBox
        value={prompt}
        onChange={setPrompt}
        onSubmit={generate}
        placeholder="Describe the document you want to create..."
        icon={task === "generating" ? "hourglass_top" : "arrow_upward"}
        disabled={task !== null}
        rows={2}
        maxHeight={160}
      />

      {steps.length > 0 && <AgentActivity steps={steps} isWorking={task !== null} />}

      {content && (
        <>
          <div className="flex-1 min-h-0 overflow-y-auto bg-[#202022] rounded-xl p-5 border border-[#474848]/20">
            <p className="text-sm leading-7 text-[#e7e5e5] whitespace-pre-wrap">{content}</p>
          </div>
          <PromptBox
            value={instructions}
            onChange={setInstructions}
            onSubmit={revise}
            placeholder="Revise: describe what to change… (e.g. 'make the intro shorter', 'add a pricing section')"
            icon={task === "revising" ? "hourglass_top" : "edit_note"}
            disabled={task !== null}
            rows={1}
            maxHeight={120}
          />
          <ExportButtons title={project.name} content={content} />
        </>
      )}
    </div>
  );
}

function ExportButtons({ title, content }: { title: string; content: string }) {
  return (
    <div className="shrink-0 flex items-center gap-2">
      <button
        onClick={() => exportPdf(title, content)}
        className="flex items-center gap-1.5 px-4 py-2 text-xs font-bold bg-[#adc6ff] text-[#003d87] rounded-full hover:bg-[#97b9ff] transition-colors cursor-pointer"
      >
        <span className="material-symbols-outlined text-sm">picture_as_pdf</span>
        Export PDF
      </button>
      <button
        onClick={() => exportDocx(title, content)}
        className="flex items-center gap-1.5 px-4 py-2 text-xs font-bold bg-[#202022] text-[#e7e5e5] rounded-full border border-[#474848]/20 hover:bg-[#28282a] transition-colors cursor-pointer"
      >
        <span className="material-symbols-outlined text-sm">description</span>
        Export DOCX
      </button>
    </div>
  );
}
