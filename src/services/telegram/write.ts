import { readFile } from "@tauri-apps/plugin-fs";
import { getJobs, stopWriting, write } from "../../screens/projects/writing";
import { writeDocument, type Draft } from "../documents";
import { renderPdf, saveDocx } from "../exportDocument";
import { addDraft, createProjectFor } from "../projects";
import type { Chat } from "./chat";

function pdfOf(draft: Draft): ArrayBuffer | undefined {
  try {
    return renderPdf(draft);
  } catch {
    // A PDF can't show every script. The Word file can.
  }
}

/**
 * Writes into a new project like the Projects screen does, so the draft can be followed and stopped
 * there. Returns what it said at the end.
 */
export async function writeInProject(request: string, chat: Chat): Promise<string> {
  const { signal } = chat;
  const finish = async (text: string) => {
    await chat.say(text);
    return text;
  };
  await chat.say("Writing it now. This can take a few minutes.");
  const planning = writeDocument(request, "New document", [], { signal, onWait: () => {} });
  const plan: Draft = (await planning.next()).value;
  signal.throwIfAborted();

  const project = await createProjectFor(plan.title);
  const id = await addDraft(project.id, plan);
  signal.throwIfAborted();

  const stop = () => stopWriting(project.id);
  signal.addEventListener("abort", stop);
  await write(project, { ...plan, id, savedAt: new Date() });
  signal.removeEventListener("abort", stop);
  signal.throwIfAborted();

  const job = getJobs().get(project.id);
  if (!job?.draft) return finish("Writing stopped, because the project was deleted in Kendall.");
  const { draft, problem } = job;
  if (problem || draft.sections.some((section) => !section.text)) {
    const reason = problem ? `${problem.title}. ${problem.detail}` : "Writing was stopped in Kendall.";
    return finish(`${reason}\n\nWhat's written so far is in Projects in Kendall, under “${project.name}”.`);
  }

  const path = await saveDocx(project.name, draft);
  const fileName = path.split("/").pop()!;
  await chat.sendFile(fileName, await readFile(path));
  const pdf = pdfOf(draft);
  if (pdf) await chat.sendFile(fileName.replace(/docx$/, "pdf"), pdf);
  const place = `It's also in Projects in Kendall, under “${project.name}”.`;
  const noPdf = pdf ? "" : " It has characters the PDF can't show, so there is only a Word file.";
  return finish(`“${draft.title}” is ready.${noPdf} ${place}`);
}
