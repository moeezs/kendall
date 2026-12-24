import { describeError } from "../lib/errors";
import { chat, estimateTokens, LLMError, maxRequestTokens, parseJsonObject } from "./llm";
import { searchFiles } from "./search";

export interface AgentStep {
  phase: "researching" | "planning" | "writing" | "refining" | "done" | "error";
  message: string;
  detail?: string;
}

export interface SourceFile {
  filename: string;
  content: string;
}

interface Section {
  heading: string;
  brief: string;
}

interface Outline {
  title: string;
  sections: Section[];
}

type OnStep = (step: AgentStep) => void;

const PLANNER = `You are a document architect. Given a request and source material, create a structured outline for the document.

Reply with ONLY a valid JSON object — no markdown, no code fences, no explanation:
{"title": "Document Title", "sections": [{"heading": "Section Heading", "brief": "2-3 sentence description of what this section should cover and what information to include"}]}

Create between 3 and 8 sections depending on the complexity of the request. Each section brief should be specific and actionable.`;

const WRITER = `You are a professional document writer. Write the requested section of a document.

Rules:
- Write in clear, professional prose.
- Do NOT use markdown formatting (no #, **, *, etc.). Use plain text only.
- Write substantively — each section should be 2-6 detailed paragraphs.
- Use specific information from the provided source files when relevant.
- Maintain consistency with previously written sections.
- Output ONLY the section body text. Do NOT repeat the section heading — it is added automatically.`;

const EDITOR = `You are a document editor. Polish and refine the given document draft.

Rules:
- Fix inconsistencies, awkward phrasing, and factual errors.
- Improve transitions and flow between sections.
- Do NOT use markdown formatting. Plain text only, with section headings on their own lines.
- Keep the exact same structure (title + sections). Do NOT add or remove sections.
- Output the complete refined document.`;

const REVISER = `You are a precise document revision specialist. You receive an existing document and specific revision instructions.

Rules:
- Make ONLY the changes requested. Preserve everything that isn't being changed.
- Do NOT rewrite sections that don't need revision — keep their wording as close to the original as possible.
- Do NOT use markdown formatting. Plain text only, with section headings on their own lines.
- If asked to add content, insert it in the most appropriate location.
- If asked to remove content, remove it cleanly without leaving gaps.
- If asked to change tone or style, apply it consistently throughout.
- Output the complete revised document (not just the changed parts).`;

function askWriter(system: string, prompt: string, maxTokens: number, json = false) {
  return chat("documents", {
    messages: [
      { role: "system", content: system },
      { role: "user", content: prompt },
    ],
    json,
    maxTokens,
  });
}

function formatFiles(files: SourceFile[], maxLength: number): string {
  return files.map((file) => `[${file.filename}]\n${file.content.slice(0, maxLength)}`).join("\n\n---\n\n");
}

const plural = (count: number, noun: string) => `${count} ${noun}${count === 1 ? "" : "s"}`;

async function findRelatedFiles(prompt: string, linkedFiles: SourceFile[]): Promise<SourceFile[]> {
  const found = await searchFiles(prompt, 5);
  return found
    .filter((file) => !linkedFiles.some((linked) => linked.filename === file.filename))
    .slice(0, 3)
    .map((file) => ({ filename: file.filename, content: file.content ?? "" }));
}

function fallbackOutline(prompt: string, projectName: string): Outline {
  return {
    title: projectName,
    sections: [
      { heading: "Overview", brief: "High-level overview addressing the request." },
      { heading: "Details", brief: `Detailed response to: ${prompt}` },
      { heading: "Conclusion", brief: "Summary and closing remarks." },
    ],
  };
}

async function planDocument(prompt: string, projectName: string, files: SourceFile[]): Promise<Outline> {
  const fileList = files.map((file) => `- ${file.filename} (${file.content.length} chars)`).join("\n");
  const request = `Project: ${projectName}
User's request: ${prompt}

Available source files:
${fileList || "(no project files linked)"}

Create a document outline that best addresses the user's request.`;

  try {
    const { text } = await askWriter(PLANNER, request, 1200, true);
    const outline = parseJsonObject(text) as unknown as Outline;
    if (!outline.title || !Array.isArray(outline.sections) || outline.sections.length === 0) {
      throw new Error("The outline is incomplete.");
    }
    return outline;
  } catch (err) {
    const aiUnavailable = err instanceof LLMError && err.kind !== "other";
    if (aiUnavailable) throw err;
    console.error("Using a basic outline instead:", err);
    return fallbackOutline(prompt, projectName);
  }
}

async function writeSection(outline: Outline, section: Section, written: string[], sources: string): Promise<string> {
  const previous = written
    .map((text, i) => `--- ${outline.sections[i].heading} ---\n${text.slice(0, 500)}`)
    .join("\n\n");

  const request = `Document title: "${outline.title}"

Section to write now: "${section.heading}"
Section brief: ${section.brief}

Source material (use this to inform your writing):
${sources.slice(0, 9000)}
${previous && `\n\nPreviously written sections:\n${previous}`}

Write this section now. Be thorough and substantive.`;

  try {
    return (await askWriter(WRITER, request, 2000)).text;
  } catch (err) {
    console.error(`Failed to write section "${section.heading}":`, err);
    return `[This section could not be generated: ${describeError(err)}]`;
  }
}

/** Returns the draft unchanged if it is too long to polish in one request, or if polishing fails. */
async function polish(draft: string): Promise<string> {
  const limit = await maxRequestTokens();
  const draftTokens = estimateTokens(draft);
  if (draftTokens * 2 + 500 > limit) return draft;

  try {
    const request = `Review and polish this document draft. Preserve the structure exactly.\n\n${draft}`;
    const polished = await askWriter(EDITOR, request, limit - draftTokens - 300);
    return polished.truncated ? draft : polished.text;
  } catch (err) {
    console.error("Polishing failed, keeping the draft:", err);
    return draft;
  }
}

export async function generateDocument(
  prompt: string,
  projectName: string,
  files: SourceFile[],
  onStep: OnStep,
): Promise<string> {
  onStep({ phase: "researching", message: "Analyzing project files and searching for relevant context..." });
  const relatedFiles = await findRelatedFiles(prompt, files);
  const sources = [formatFiles(files, 4000), formatFiles(relatedFiles, 2000)].join(
    relatedFiles.length > 0 ? "\n\n---\n\n" : "",
  );
  const related = relatedFiles.length > 0 ? ` + ${plural(relatedFiles.length, "related indexed file")}` : "";
  onStep({ phase: "researching", message: `Found ${plural(files.length, "project file")}${related}.` });

  onStep({ phase: "planning", message: "Creating document outline..." });
  const outline = await planDocument(prompt, projectName, files);
  const { title, sections } = outline;
  onStep({
    phase: "planning",
    message: `Outline ready: "${title}" — ${sections.length} sections`,
    detail: sections.map((section, i) => `${i + 1}. ${section.heading}`).join("\n"),
  });

  const written: string[] = [];
  for (const section of sections) {
    onStep({
      phase: "writing",
      message: `Writing section ${written.length + 1}/${sections.length}: "${section.heading}"...`,
    });
    written.push(await writeSection(outline, section, written, sources));
  }
  const body = sections.map((section, i) => `${section.heading}\n\n${written[i]}\n\n\n`).join("");

  onStep({ phase: "refining", message: "Reviewing and polishing the complete document..." });
  const document = await polish(`${title}\n\n${body}`);

  onStep({ phase: "done", message: "Document generation complete." });
  return document;
}

export async function reviseDocument(
  existingDocument: string,
  instructions: string,
  projectName: string,
  files: SourceFile[],
  onStep: OnStep,
): Promise<string> {
  onStep({ phase: "researching", message: "Analyzing revision instructions and existing document..." });
  onStep({ phase: "refining", message: "Applying targeted revisions to document..." });

  const buildRequest = (sources: string) => `Project: ${projectName}

Revision instructions: ${instructions}
${sources ? `\nSource files for reference:\n${sources}\n\n` : ""}
Current document:
---
${existingDocument}
---

Apply the revision instructions above. Change only what is specified — preserve everything else exactly as written. Return the complete revised document.`;

  // The answer repeats the whole document, so its space is set aside before adding source files.
  const answerTokens = Math.ceil(estimateTokens(existingDocument) * 1.2) + 400;
  const requestTokens = estimateTokens(REVISER + buildRequest(""));
  const sourceTokens = (await maxRequestTokens()) - answerTokens - requestTokens;
  if (sourceTokens < 0) {
    throw new LLMError("too_long", "This document is too long to change in one go. Try a model with a higher limit.");
  }
  const sources = formatFiles(files, 3000).slice(0, Math.min(6000, sourceTokens * 3));

  const revised = await askWriter(REVISER, buildRequest(sources), answerTokens);
  if (revised.truncated) {
    throw new LLMError("too_long", "The revised document was cut off, so your document was left as it was.");
  }

  onStep({ phase: "done", message: "Revision complete." });
  return revised.text;
}
