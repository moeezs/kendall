import { PDFParse } from "pdf-parse";

/** Returns a PDF's text, or "" when it has none (a scan, for example). */
export async function extractPdfText(buffer) {
  // Copied because pdf.js may take ownership of the memory it is given.
  const parser = new PDFParse({ data: Uint8Array.from(buffer) });
  try {
    // The default joiner adds "-- 1 of 3 --" lines, even to pages with no text.
    const { text } = await parser.getText({ pageJoiner: "" });
    return text.trim();
  } finally {
    await parser.destroy();
  }
}
