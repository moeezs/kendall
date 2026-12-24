import { chat, parseJsonObject } from "./llm";

const MAX_PREVIEW = 600;

/**
 * Asks the AI which folder each file belongs in. Answers are in the same order as `files`, and
 * undefined where the AI skipped one. Throws if the AI can't be used.
 */
export async function categorizeFiles(
  files: { fileName: string; text: string }[],
  availableFolders: string[],
): Promise<unknown[]> {
  if (files.length === 0) return [];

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
  const folderById = parseJsonObject(text);
  return files.map((_, id) => folderById[id]);
}
