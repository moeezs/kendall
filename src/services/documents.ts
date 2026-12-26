import { chat, estimateTokens, maxRequestTokens, parseJsonObject, type WaitControl } from "./llm";
import { searchPassages, type Passage } from "./files";

export interface Section {
  heading: string;
  /** Empty until the section is written. */
  text: string;
  /** What the outline says it should cover, needed to write it later. */
  brief?: string;
  /** The file it mostly came from. */
  from?: string;
}

export interface Draft {
  title: string;
  sections: Section[];
}

export interface SourceFile {
  filename: string;
  content: string;
}

export type Control = Required<WaitControl>;

const PLANNER = `You are a document architect. Given a request and source material, create a structured outline for the document.

Reply with ONLY a valid JSON object — no markdown, no code fences, no explanation:
{"title": "Document Title", "sections": [{"heading": "Section Heading", "brief": "2-3 sentence description of what this section should cover and what information to include"}]}

Create between 3 and 8 sections depending on the complexity of the request. Each section brief should be specific and actionable. If the request asks for a short document or gives a length, plan only 1 to 3 sections and end each brief with how many words the section should have.`;

const WRITER = `You are a professional document writer. Write the requested section of a document.

Rules:
- Write in clear, professional prose.
- Do NOT use markdown formatting (no #, **, *, etc.). Use plain text only.
- Write substantively — each section should be 2-6 detailed paragraphs, unless the brief gives a length. Then keep to it.
- Use specific information from the provided source files when relevant.
- Maintain consistency with previously written sections.
- Output ONLY the section body text. Do NOT repeat the section heading — it is added automatically.`;

const REVISER = `You are a precise document revision specialist. You receive an existing document and specific revision instructions.

Rules:
- Make ONLY the changes requested. Preserve everything that isn't being changed.
- Do NOT rewrite sections that don't need revision — keep their wording as close to the original as possible.
- Do NOT use markdown formatting inside headings or text. Plain text only.
- If asked to add content, insert it in the most appropriate location.
- If asked to remove content, remove it cleanly without leaving gaps.
- If asked to change tone or style, apply it consistently throughout.
- Reply with ONLY a valid JSON object holding the complete revised document (not just the changed parts):
{"title": "Document Title", "sections": [{"heading": "Section Heading", "text": "Section text"}]}`;

function ask(control: Control, system: string, prompt: string, maxTokens: number, json = false) {
  const messages = [
    { role: "system" as const, content: system },
    { role: "user" as const, content: prompt },
  ];
  return chat("documents", { messages, json, maxTokens }, control);
}

const formatSource = (filename: string, content: string) => `[${filename}]\n${content}`;

function formatFiles(files: SourceFile[], maxLength: number): string {
  return files.map((file) => formatSource(file.filename, file.content.slice(0, maxLength))).join("\n\n---\n\n");
}

function mostUsedFile(passages: Passage[]): string | undefined {
  const uses = (filename: string) => passages.filter((passage) => passage.filename === filename).length;
  return passages.map((passage) => passage.filename).sort((a, b) => uses(b) - uses(a))[0];
}

async function planDocument(request: string, projectName: string, files: SourceFile[], control: Control) {
  const fileList = files.map((file) => `- ${file.filename} (${file.content.length} chars)`).join("\n");
  const prompt = `Project: ${projectName}
User's request: ${request}

Available source files:
${fileList || "(no project files linked)"}

Create a document outline that best addresses the user's request.`;

  const { text } = await ask(control, PLANNER, prompt, 1200, true);
  const outline = parseJsonObject<Draft>(text);
  const sections = Array.isArray(outline.sections) ? outline.sections : [];
  if (!outline.title || sections.length === 0 || !sections.every((section) => section?.heading)) {
    throw new Error("The AI couldn't plan this document. Try again.");
  }
  return {
    title: String(outline.title),
    sections: sections.map(({ heading, brief }) => ({ heading: String(heading), brief, text: "" })),
  };
}

async function writeSection(draft: Draft, section: Section, files: SourceFile[], control: Control): Promise<Section> {
  const passages = await searchPassages(`${draft.title}. ${section.heading}. ${section.brief}`, 6);
  const excerpts = passages.map((passage) => formatSource(passage.filename, passage.content));
  const sources = [...excerpts, formatFiles(files, 4000)].filter(Boolean).join("\n\n---\n\n");
  const previous = draft.sections
    .filter((written) => written.text)
    .map((written) => `--- ${written.heading} ---\n${written.text.slice(0, 500)}`)
    .join("\n\n");

  const prompt = `Document title: "${draft.title}"

Section to write now: "${section.heading}"
Section brief: ${section.brief}

Source material (use this to inform your writing):
${sources.slice(0, 9000)}
${previous && `\n\nPreviously written sections:\n${previous}`}

Write this section now.`;

  const { text, truncated } = await ask(control, WRITER, prompt, 2000);
  if (truncated) throw new Error("The answer was cut off.");
  return { ...section, text, from: mostUsedFile(passages) };
}

/**
 * Writes every section that has no text yet, planning first if there is no draft.
 * Yields the draft after the plan and after each section, so it can be saved.
 */
export async function* writeDocument(
  start: string | Draft,
  projectName: string,
  files: SourceFile[],
  control: Control,
): AsyncGenerator<Draft> {
  let draft: Draft = typeof start === "string" ? await planDocument(start, projectName, files, control) : start;
  yield draft;

  for (const [index, section] of draft.sections.entries()) {
    if (section.text) continue;
    if (control.signal.aborted) return;
    const written = await writeSection(draft, section, files, control);
    draft = { ...draft, sections: draft.sections.map((other, i) => (i === index ? written : other)) };
    yield draft;
  }
}

export async function reviseDocument(
  draft: Draft,
  instructions: string,
  projectName: string,
  files: SourceFile[],
  control: Control,
): Promise<Draft> {
  const current = JSON.stringify({
    title: draft.title,
    sections: draft.sections.map(({ heading, text }) => ({ heading, text })),
  });
  const buildPrompt = (sources: string) => `Project: ${projectName}

Revision instructions: ${instructions}
${sources ? `\nSource files for reference:\n${sources}\n\n` : ""}
Current document:
---
${current}
---

Apply the revision instructions above. Change only what is specified — preserve everything else exactly as written. Return the complete revised document.`;

  // The answer repeats the whole document, so its space is set aside before adding source files.
  const answerTokens = Math.ceil(estimateTokens(current) * 1.2) + 400;
  const requestTokens = estimateTokens(REVISER + buildPrompt(""));
  const sourceTokens = (await maxRequestTokens()) - answerTokens - requestTokens;
  if (sourceTokens < 0) {
    throw new Error("This document is too long to change in one go. Try a model with a higher limit.");
  }
  const sources = formatFiles(files, 3000).slice(0, Math.min(6000, sourceTokens * 3));

  const answer = await ask(control, REVISER, buildPrompt(sources), answerTokens, true);
  if (answer.truncated) {
    throw new Error("The revised document was cut off, so your document was left as it was.");
  }

  const revised = parseJsonObject<Draft>(answer.text);
  const isText = (value: unknown) => typeof value === "string" && value.trim() !== "";
  const isComplete =
    isText(revised.title) &&
    Array.isArray(revised.sections) &&
    revised.sections.length > 0 &&
    revised.sections.every((section) => isText(section?.heading) && isText(section?.text));
  if (!isComplete) {
    throw new Error("The AI's answer was missing parts, so your document was left as it was.");
  }
  return { title: revised.title, sections: revised.sections.map(({ heading, text }) => ({ heading, text })) };
}
