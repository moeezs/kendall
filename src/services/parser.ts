import { readFile, readTextFile } from "@tauri-apps/plugin-fs";
import mammoth from "mammoth";
import * as pdfjsLib from "pdfjs-dist/legacy/build/pdf.mjs";
import type { TextItem } from "pdfjs-dist/types/src/display/api";
import pdfWorkerSrc from "pdfjs-dist/legacy/build/pdf.worker.min.mjs?raw";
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

type OnPage = (page: number, total: number) => void;

async function extractPdf(filePath: string, onPage?: OnPage): Promise<string[]> {
  const loadingTask = pdfjsLib.getDocument({
    data: await readFile(filePath),
    useSystemFonts: true,
    isEvalSupported: false,
    useWorkerFetch: false,
  });
  try {
    const pdf = await loadingTask.promise;
    const pages: string[] = [];
    for (let i = 1; i <= pdf.numPages; i++) {
      onPage?.(i, pdf.numPages);
      pages.push(await extractPage(await pdf.getPage(i)));
    }
    return pages;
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

async function extractRawPages(filePath: string, onPage?: OnPage): Promise<string[]> {
  switch (filePath.split(".").pop()?.toLowerCase()) {
    case "pdf":
      return extractPdf(filePath, onPage);
    case "docx":
      return [await extractDocx(filePath)];
    case "png":
    case "jpg":
    case "jpeg":
      return [await extractImage(filePath)];
    default:
      return [await readTextFile(filePath)];
  }
}

const tidy = (text: string) =>
  text
    .split("\n")
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .join("\n");

/** One string per page, or a single one for files without pages. */
export async function extractPages(filePath: string, onPage?: OnPage): Promise<string[]> {
  return (await extractRawPages(filePath, onPage)).map(tidy);
}
