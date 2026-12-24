import { writeFile } from "@tauri-apps/plugin-fs";
import { revealItemInDir } from "@tauri-apps/plugin-opener";
import { Document, HeadingLevel, Packer, Paragraph, TextRun } from "docx";
import { jsPDF } from "jspdf";
import { kendallPath } from "../lib/paths";

const MARGIN = 20;
const TEXT_WIDTH = 170;
const LINE_HEIGHT = 6;

async function saveAndReveal(title: string, extension: string, data: ArrayBuffer) {
  const path = await kendallPath(`${title.replace(/[^a-zA-Z0-9]/g, "_")}.${extension}`);
  await writeFile(path, new Uint8Array(data));
  await revealItemInDir(path);
}

export async function exportPdf(title: string, content: string) {
  const pdf = new jsPDF();
  const pageBottom = pdf.internal.pageSize.getHeight() - MARGIN;

  pdf.setFontSize(18);
  pdf.text(title, MARGIN, MARGIN);

  pdf.setFontSize(11);
  let y = MARGIN + 12;
  const lines: string[] = pdf.splitTextToSize(content, TEXT_WIDTH);
  for (const line of lines) {
    if (y + LINE_HEIGHT > pageBottom) {
      pdf.addPage();
      y = MARGIN;
    }
    pdf.text(line, MARGIN, y);
    y += LINE_HEIGHT;
  }

  await saveAndReveal(title, "pdf", pdf.output("arraybuffer"));
}

export async function exportDocx(title: string, content: string) {
  const paragraphs = content
    .split("\n")
    .map((line) => new Paragraph({ children: [new TextRun({ text: line, size: 22 })] }));
  const heading = new Paragraph({ text: title, heading: HeadingLevel.HEADING_1 });
  const doc = new Document({ sections: [{ children: [heading, ...paragraphs] }] });

  const blob = await Packer.toBlob(doc);
  await saveAndReveal(title, "docx", await blob.arrayBuffer());
}
