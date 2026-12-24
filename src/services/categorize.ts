import { chat, parseJsonObject } from "./llm";

const MAX_PREVIEW = 600;

export interface Answer {
  /** Null if the AI named no folder that exists. */
  folder: string | null;
  /** What the file is, such as "Utility bill". */
  kind: string;
  sure: boolean;
  /** Why the AI isn't sure. */
  reason: string;
}

const key = (name: string) => name.trim().normalize("NFC").toLowerCase();
const shortText = (value: unknown, max: number) => (typeof value === "string" ? value.trim().slice(0, max) : "");

function toAnswer(raw: unknown, folders: string[]): Answer | undefined {
  if (typeof raw !== "object" || raw === null) return undefined;
  const { folder, kind, sure, reason } = raw as Record<string, unknown>;
  const match = typeof folder === "string" ? folders.find((name) => key(name) === key(folder)) : undefined;
  return {
    folder: match ?? null,
    kind: shortText(kind, 40),
    sure: match !== undefined && sure === true,
    reason: shortText(reason, 100),
  };
}

/**
 * Asks the AI which folder each file belongs in. Answers are in the same order as `files`, and
 * undefined where the AI skipped one. Throws if the AI can't be used.
 */
export async function categorizeFiles(
  files: { fileName: string; text: string }[],
  availableFolders: string[],
): Promise<(Answer | undefined)[]> {
  const filePreviews = files.map((file, id) => ({
    id,
    fileName: file.fileName,
    textPreview: file.text.slice(0, MAX_PREVIEW),
  }));

  const prompt = `
      You are an automated file sorter processing a batch of files.
      Determine which folder each file belongs in based on its name and text preview.
      
      Available Folders: ${availableFolders.join(", ")}
      
      If a file doesn't clearly fit into any folder, map it to: Misc
      
      For each file give:
      - "folder": the target folder
      - "kind": what the file is, in one to three words, such as "Utility bill"
      - "sure": false only if you can't tell which folder is right, for example when two fit. A file that clearly fits no folder goes to Misc with "sure": true
      - "reason": if not sure, why, in under ten words, such as "Mentions both a client and a course". Otherwise ""
      
      Respond STRICTLY with a raw JSON object mapping each file's id to its object.
      Include every id. Do NOT include markdown formatting like \`\`\`json. Just the raw JSON object.
      Example: {"0": {"folder": "Work", "kind": "Meeting notes", "sure": true, "reason": ""}}

      Files to categorize:
      ${JSON.stringify(filePreviews)}
    `;

  const { text } = await chat("sort", {
    messages: [{ role: "user", content: prompt }],
    json: true,
    maxTokens: 2500,
  });
  const answerById = parseJsonObject<Record<string, unknown>>(text);
  const folders = [...availableFolders, "Misc"];
  return files.map((_, id) => toAnswer(answerById[id], folders));
}
