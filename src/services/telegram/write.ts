import { safeFileName } from "../../lib/names";
import { getJobs, revise, stopWriting, write } from "../../screens/projects/writing";
import { writeDocument, type Draft } from "../documents";
import { renderDocx, renderPdf, saveDocx } from "../exportDocument";
import { addDraft, createProjectFor, listDrafts, type Project } from "../projects";
import type { Chat } from "./chat";

function pdfOf(draft: Draft): ArrayBuffer | undefined {
  try {
    return renderPdf(draft);
  } catch {
    // A PDF can't show every script. The Word file can.
  }
}

const isFinished = (draft: Draft) => draft.sections.every((section) => section.text);

const unfinished = ({ name }: Project) => `“${name}” isn't finished yet. Open it in Projects in Kendall to carry on.`;

async function finish(chat: Chat, text: string): Promise<string> {
  await chat.say(text);
  return text;
}

/** Sends Word and PDF. Returns a sentence about a PDF that couldn't be made. */
async function sendDraft(draft: Draft, chat: Chat): Promise<string> {
  const name = safeFileName(draft.title);
  await chat.sendFile(`${name}.docx`, await renderDocx(draft));
  const pdf = pdfOf(draft);
  if (pdf) await chat.sendFile(`${name}.pdf`, pdf);
  return pdf ? "" : " It has characters the PDF can't show, so there is only a Word file.";
}

/** Follows work that the Projects screen can also show and stop, then sends the result. */
async function workOn(project: Project, chat: Chat, work: () => Promise<void>): Promise<string> {
  const { signal } = chat;
  const stop = () => stopWriting(project.id);
  signal.addEventListener("abort", stop);
  await work();
  signal.removeEventListener("abort", stop);
  signal.throwIfAborted();

  const job = getJobs().get(project.id);
  if (!job?.draft) return finish(chat, "Writing stopped, because the project was deleted in Kendall.");
  const { draft, problem, controller } = job;
  if (problem || controller.signal.aborted || !isFinished(draft)) {
    const reason = problem ? `${problem.title}. ${problem.detail}` : "Writing was stopped in Kendall.";
    return finish(chat, `${reason}\n\nWhat's written so far is in Projects in Kendall, under “${project.name}”.`);
  }

  await saveDocx(project.name, draft);
  const noPdf = await sendDraft(draft, chat);
  return finish(chat, `“${project.name}” is ready.${noPdf} It's also in Projects in Kendall.`);
}

/** Writes into a new project. Like the others here, returns what it said at the end. */
export async function writeInProject(request: string, chat: Chat): Promise<string> {
  const { signal } = chat;
  await chat.say("Writing it now. This can take a few minutes.");
  const planning = writeDocument(request, "New document", [], { signal, onWait: () => {} });
  const plan: Draft = (await planning.next()).value;
  signal.throwIfAborted();

  const project = await createProjectFor(plan.title);
  const id = await addDraft(project.id, plan);
  signal.throwIfAborted();
  return workOn(project, chat, () => write(project, { ...plan, id, savedAt: new Date() }));
}

/** Saves the changed document as a new version, so the one before stays. */
export async function changeDocument(project: Project | undefined, wish: string, chat: Chat): Promise<string> {
  if (!project) return finish(chat, "Which document should I change? Say its name, as it is in Projects in Kendall.");
  if (getJobs().get(project.id)?.running) {
    return finish(chat, `Kendall is still writing “${project.name}”. Try again when it's done.`);
  }
  const [draft] = await listDrafts(project.id);
  if (!isFinished(draft)) return finish(chat, unfinished(project));
  await chat.say(`Changing “${project.name}” now.`);
  return workOn(project, chat, () => revise(project, draft, wish));
}

export async function sendDocument(project: Project, chat: Chat): Promise<string> {
  const [draft] = await listDrafts(project.id);
  if (!isFinished(draft)) return finish(chat, unfinished(project));
  const noPdf = await sendDraft(draft, chat);
  return finish(chat, `Here is “${project.name}”.${noPdf}`);
}
