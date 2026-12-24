import { generateEmbedding } from "./ai";
import { getAllFiles } from "./database";
import { buildHistory, type HistoryMessage } from "../lib/chatHistory";
import { describeError } from "../lib/errors";
import { chat, estimateTokens, LLMError, maxRequestTokens, parseJsonObject } from "./llm";

// Cosine similarity function
function cosineSimilarity(vecA: number[], vecB: number[]) {
  let dotProduct = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < vecA.length; i++) {
    dotProduct += vecA[i] * vecB[i];
    normA += vecA[i] * vecA[i];
    normB += vecB[i] * vecB[i];
  }
  
  if (normA === 0 || normB === 0) return 0;
  return dotProduct / (Math.sqrt(normA) * Math.sqrt(normB));
}

// search
export async function searchContext(query: string, topK: number = 3) {
  // Turn the query into a vector using the local model
  const queryVector = await generateEmbedding(query);
  
  // Get all indexed files from our local SQLite Database
  const allFiles = await getAllFiles();
  
  const scoredFiles = allFiles.map((file) => {
    let embedding: number[] = [];
    try {
      if (typeof file.embedding === "string") {
        embedding = JSON.parse(file.embedding);
      }
    } catch (e) {
      console.error("Failed to parse embedding for file:", file.filename);
    }
    
    let score = -1;
    if (embedding && embedding.length > 0) {
      // Calculate how mathematically similar the query is to the document
      score = cosineSimilarity(queryVector, embedding);
    }
    
    return { ...file, score };
  });

  // Sort by highest similarity first
  scoredFiles.sort((a, b) => b.score - a.score);
  
  // Return only the top few matching files
  return scoredFiles.slice(0, topK);
}

// generation
export async function askKendallOS(query: string, chatHistory: HistoryMessage[] = []) {
  console.log("[rag] Searching local database for context...");
  const contexts = await searchContext(query, 3);
  const relevantContexts = contexts.filter(c => c.score > 0.25);
  console.log("[rag] Results:", contexts.map(c => `${c.filename} (${c.score.toFixed(3)})`));

  const allFiles = await getAllFiles();

  // Build RAG context block — only injected when relevant files exist
  const contextBlock = relevantContexts.length > 0
    ? relevantContexts
        .map(c => `[Source: ${c.filename}]\n${(c.content || '').substring(0, 1500)}`)
        .join("\n\n---\n\n")
    : null;

  const system = `You are Kendall, a concise and friendly personal assistant with access to ${allFiles.length} indexed local files from the user's system.

Rules:
- Be brief and conversational. Avoid long essays or bullet-point dumps.
- When asked about the user's data, use the file context provided in the message to answer accurately.
- If the provided context is NOT relevant to the question, do NOT cite it. Just answer naturally or say you couldn't find it.
- ONLY reference files you actually used to form your answer.
- Always end your response with exactly this line (no exceptions): USED_SOURCES: <comma-separated filenames you cited> or USED_SOURCES: NONE`;

  const userMessage = contextBlock
    ? `Context from my files:\n${contextBlock}\n\nQuestion: ${query}`
    : query;

  const result = await chat("chat", {
    messages: [
      { role: "system", content: system },
      ...buildHistory(chatHistory).map((m) => ({
        role: m.role === "user" ? ("user" as const) : ("assistant" as const),
        content: m.content.slice(0, 1500),
      })),
      { role: "user", content: userMessage },
    ],
    maxTokens: 1500,
  });
  let responseText = result.text;

  // Parse the USED_SOURCES line the model always emits
  let usedSources: string[] = [];
  const sourcesMatch = responseText.match(/USED_SOURCES:\s*(.+)/i);
  if (sourcesMatch) {
    const raw = sourcesMatch[1].trim();
    if (raw.toUpperCase() !== "NONE") {
      usedSources = raw.split(",").map(s => s.trim()).filter(Boolean);
    }
    // Strip it from the visible answer
    responseText = responseText.replace(/\n?USED_SOURCES:\s*.+/i, "").trim();
  }

  // Only surface paths for files the model explicitly cited
  const contextFiles = relevantContexts
    .filter(c => usedSources.some(s => c.filename.includes(s) || s.includes(c.filename)))
    .map(c => c.path);

  return { answer: responseText, contextFiles };
}

/**
 * Sorts up to a batch of files in one API call. Returns one suggestion per file, in the same
 * order; a file the AI skipped is undefined. Throws if the AI can't be used, so the caller can
 * leave the files where they are.
 */
export async function categorizeBatch(
  files: { fileName: string; text: string }[],
  availableFolders: string[],
): Promise<unknown[]> {
  if (files.length === 0) return [];
  const filePreviews = files.map((f, id) => ({
    id,
    fileName: f.fileName,
    textPreview: f.text.substring(0, 600),
  }));

  const prompt = `
      You are an automated file sorter processing a batch of files.
      Determine which folder each file belongs in based on its name and text preview.
      
      Available Folders: ${availableFolders.join(", ")}
      
      If a file doesn't clearly fit into any folder, map it to: Misc
      
      Respond STRICTLY with a raw JSON object mapping each file's id to the target folder string.
      Include every id. Do NOT include markdown formatting like \`\`\`json. Just the raw JSON object.
      Example: {"0": "Work", "1": "Misc"}

      Files to categorize:
      ${JSON.stringify(filePreviews)}
    `;

  const { text } = await chat("sort", {
    messages: [{ role: "user", content: prompt }],
    json: true,
    maxTokens: 1500,
  });
  const answers = parseJsonObject(text);
  return files.map((_, id) => answers[String(id)]);
}

// ── Agentic Document Generation ──

export interface AgentStep {
  phase: "researching" | "planning" | "writing" | "refining" | "done" | "error";
  message: string;
  detail?: string;
}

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

export async function generateDocument(
  prompt: string,
  projectName: string,
  fileContents: { filename: string; content: string }[],
  onStep: (step: AgentStep) => void,
): Promise<string> {
  const limit = await maxRequestTokens();

  // ── Phase 1: Research ──
  onStep({ phase: "researching", message: "Analyzing project files and searching for relevant context..." });

  const fileOverview = fileContents.map((f) => `- ${f.filename} (${f.content.length} chars)`).join("\n");
  const projectContext = fileContents
    .map((f) => `[${f.filename}]\n${f.content.substring(0, 4000)}`)
    .join("\n\n---\n\n");

  // RAG search for additional context beyond linked files
  const ragResults = await searchContext(prompt, 5);
  const extraFiles = ragResults
    .filter((r) => r.score > 0.25 && !fileContents.some((f) => f.filename === r.filename))
    .slice(0, 3);

  const extraContext = extraFiles
    .map((f) => `[${f.filename}]\n${(f.content || "").substring(0, 2000)}`)
    .join("\n\n---\n\n");

  onStep({
    phase: "researching",
    message: `Found ${fileContents.length} project file${fileContents.length !== 1 ? "s" : ""}${extraFiles.length > 0 ? ` + ${extraFiles.length} related indexed file${extraFiles.length !== 1 ? "s" : ""}` : ""}.`,
  });

  const fullContext = projectContext + (extraContext ? "\n\n---\n\n" + extraContext : "");

  // ── Phase 2: Planning ──
  onStep({ phase: "planning", message: "Creating document outline..." });

  const plannerSystem = `You are a document architect. Given a request and source material, create a structured outline for the document.

Reply with ONLY a valid JSON object — no markdown, no code fences, no explanation:
{"title": "Document Title", "sections": [{"heading": "Section Heading", "brief": "2-3 sentence description of what this section should cover and what information to include"}]}

Create between 3 and 8 sections depending on the complexity of the request. Each section brief should be specific and actionable.`;

  const planPrompt = `Project: ${projectName}
User's request: ${prompt}

Available source files:
${fileOverview || "(no project files linked)"}

Create a document outline that best addresses the user's request.`;

  let outline: { title: string; sections: { heading: string; brief: string }[] };
  try {
    const plan = await askWriter(plannerSystem, planPrompt, 1200, true);
    outline = parseJsonObject(plan.text) as unknown as typeof outline;
    if (!outline.title || !Array.isArray(outline.sections) || outline.sections.length === 0) {
      throw new Error("Invalid outline structure");
    }
  } catch (err) {
    // Without a usable AI, every section would fail too.
    if (err instanceof LLMError && err.kind !== "other") throw err;
    console.error("[agent] Outline parse failed, using fallback:", err);
    outline = {
      title: projectName,
      sections: [
        { heading: "Overview", brief: "High-level overview addressing the request." },
        { heading: "Details", brief: `Detailed response to: ${prompt}` },
        { heading: "Conclusion", brief: "Summary and closing remarks." },
      ],
    };
  }

  onStep({
    phase: "planning",
    message: `Outline ready: "${outline.title}" — ${outline.sections.length} sections`,
    detail: outline.sections.map((s, i) => `${i + 1}. ${s.heading}`).join("\n"),
  });

  // ── Phase 3: Writing (section by section) ──
  const writerSystem = `You are a professional document writer. Write the requested section of a document.

Rules:
- Write in clear, professional prose.
- Do NOT use markdown formatting (no #, **, *, etc.). Use plain text only.
- Write substantively — each section should be 2-6 detailed paragraphs.
- Use specific information from the provided source files when relevant.
- Maintain consistency with previously written sections.
- Output ONLY the section body text. Do NOT repeat the section heading — it is added automatically.`;

  const writtenSections: string[] = [];

  for (let i = 0; i < outline.sections.length; i++) {
    const section = outline.sections[i];
    onStep({
      phase: "writing",
      message: `Writing section ${i + 1}/${outline.sections.length}: "${section.heading}"...`,
    });

    const previousSummary =
      writtenSections.length > 0
        ? `\n\nPreviously written sections:\n${writtenSections.map((text, j) => `--- ${outline.sections[j].heading} ---\n${text.substring(0, 500)}`).join("\n\n")}`
        : "";

    const sectionPrompt = `Document title: "${outline.title}"

Section to write now: "${section.heading}"
Section brief: ${section.brief}

Source material (use this to inform your writing):
${fullContext.substring(0, 9000)}
${previousSummary}

Write this section now. Be thorough and substantive.`;

    try {
      writtenSections.push((await askWriter(writerSystem, sectionPrompt, 2000)).text);
    } catch (err) {
      console.error(`[agent] Failed to write section "${section.heading}":`, err);
      writtenSections.push(`[This section could not be generated: ${describeError(err)}]`);
    }
  }

  // ── Phase 4: Assemble draft ──
  let draft = outline.title + "\n\n";
  for (let i = 0; i < outline.sections.length; i++) {
    draft += outline.sections[i].heading + "\n\n" + writtenSections[i] + "\n\n\n";
  }

  // ── Phase 5: Refine ──
  onStep({ phase: "refining", message: "Reviewing and polishing the complete document..." });

  const refinerSystem = `You are a document editor. Polish and refine the given document draft.

Rules:
- Fix inconsistencies, awkward phrasing, and factual errors.
- Improve transitions and flow between sections.
- Do NOT use markdown formatting. Plain text only, with section headings on their own lines.
- Keep the exact same structure (title + sections). Do NOT add or remove sections.
- Output the complete refined document.`;

  // Only when the whole document fits in one request. A cut-off answer would lose its end.
  const draftTokens = estimateTokens(draft);
  if (draftTokens * 2 + 500 <= limit) {
    try {
      const refined = await askWriter(
        refinerSystem,
        `Review and polish this document draft. Preserve the structure exactly.\n\n${draft}`,
        limit - draftTokens - 300,
      );
      if (!refined.truncated) draft = refined.text;
    } catch (err) {
      console.error("[agent] Refining failed, using unrefined draft:", err);
    }
  }

  onStep({ phase: "done", message: "Document generation complete." });
  return draft;
}

// ── Agentic Document Revision ──

export async function reviseDocument(
  existingDocument: string,
  revisionInstructions: string,
  projectName: string,
  fileContents: { filename: string; content: string }[],
  onStep: (step: AgentStep) => void,
): Promise<string> {
  const limit = await maxRequestTokens();

  // ── Phase 1: Analyze ──
  onStep({ phase: "researching", message: "Analyzing revision instructions and existing document..." });

  const projectContext = fileContents
    .map((f) => `[${f.filename}]\n${f.content.substring(0, 3000)}`)
    .join("\n\n---\n\n");

  // ── Phase 2: Targeted revision ──
  onStep({ phase: "refining", message: "Applying targeted revisions to document..." });

  const reviserSystem = `You are a precise document revision specialist. You receive an existing document and specific revision instructions.

Rules:
- Make ONLY the changes requested. Preserve everything that isn't being changed.
- Do NOT rewrite sections that don't need revision — keep their wording as close to the original as possible.
- Do NOT use markdown formatting. Plain text only, with section headings on their own lines.
- If asked to add content, insert it in the most appropriate location.
- If asked to remove content, remove it cleanly without leaving gaps.
- If asked to change tone or style, apply it consistently throughout.
- Output the complete revised document (not just the changed parts).`;

  const revisionPrompt = (source: string) => `Project: ${projectName}

Revision instructions: ${revisionInstructions}
${source ? `\nSource files for reference:\n${source}\n\n` : ""}
Current document:
---
${existingDocument}
---

Apply the revision instructions above. Change only what is specified — preserve everything else exactly as written. Return the complete revised document.`;

  // The answer repeats the whole document, so leave room for it before adding source files.
  const answerTokens = Math.ceil(estimateTokens(existingDocument) * 1.2) + 400;
  const room = limit - answerTokens - estimateTokens(reviserSystem + revisionPrompt(""));
  if (room < 0) {
    throw new LLMError("too_long", "This document is too long to change in one go. Try a model with a higher limit.");
  }
  const source = projectContext.substring(0, Math.min(6000, Math.floor(room * 3)));

  const revised = await askWriter(reviserSystem, revisionPrompt(source), answerTokens);
  if (revised.truncated) {
    throw new LLMError("too_long", "The revised document was cut off, so your document was left as it was.");
  }

  onStep({ phase: "done", message: "Revision complete." });
  return revised.text;
}
