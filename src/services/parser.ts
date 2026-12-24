import { readFile, readTextFile } from "@tauri-apps/plugin-fs";
import mammoth from "mammoth";
import * as pdfjsLib from "pdfjs-dist";
import type { TextItem } from "pdfjs-dist/types/src/display/api";
import pdfWorkerSrc from "pdfjs-dist/build/pdf.worker.min.mjs?raw";
import Tesseract from "tesseract.js";

const workerBlob = new Blob([pdfWorkerSrc], { type: "application/javascript" });
pdfjsLib.GlobalWorkerOptions.workerSrc = URL.createObjectURL(workerBlob);

async function extractPage(page: pdfjsLib.PDFPageProxy): Promise<string> {
  // getTextContent() needs async iteration of streams, which the Mac webview doesn't support.
  const reader = page.streamTextContent().getReader();
  let text = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) return text;
    for (const item of value.items as TextItem[]) text += item.str + (item.hasEOL ? "\n" : "");
  }
}

async function extractPdf(filePath: string): Promise<string> {
  const loadingTask = pdfjsLib.getDocument({
    data: await readFile(filePath),
    useSystemFonts: true,
    isEvalSupported: false,
    useWorkerFetch: false,
  });
  try {
    const pdf = await loadingTask.promise;
    const pages: string[] = [];
    for (let i = 1; i <= pdf.numPages; i++) pages.push(await extractPage(await pdf.getPage(i)));
    return pages.join("\n");
  } finally {
    await loadingTask.destroy();
  }
}

async function extractDocx(filePath: string): Promise<string> {
  const bytes = await readFile(filePath);
  const { value } = await mammoth.extractRawText({ arrayBuffer: bytes.buffer as ArrayBuffer });
  return value;
}

async function extractImage(filePath: string): Promise<string> {
  const image = new Blob([new Uint8Array(await readFile(filePath))]);
  const { data } = await Tesseract.recognize(image, "eng");
  return data.text;
}

function extractRawText(filePath: string): Promise<string> {
  switch (filePath.split(".").pop()?.toLowerCase()) {
    case "pdf":
      return extractPdf(filePath);
    case "docx":
      return extractDocx(filePath);
    case "png":
    case "jpg":
    case "jpeg":
      return extractImage(filePath);
    default:
      return readTextFile(filePath);
  }
}

export async function extractTextFromFile(filePath: string): Promise<string> {
  const text = await extractRawText(filePath);
  return text
    .split("\n")
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .join("\n");
}
