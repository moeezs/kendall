import { exists, mkdir, writeFile } from "@tauri-apps/plugin-fs";
import { revealItemInDir } from "@tauri-apps/plugin-opener";
import { Document, HeadingLevel, Packer, Paragraph } from "docx";
import { jsPDF } from "jspdf";
import { kendallPath } from "../lib/paths";
import type { Draft } from "./documents";

const MARGIN = 20;
const TEXT_WIDTH = 170;
/** What jsPDF's built-in fonts can draw: the Windows Latin character set. */
const PDF_TEXT = /^[\n\x20-\x7e\xa0-\xff€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ]*$/;

const paragraphsOf = (text: string) => text.split("\n").filter((line) => line.trim());
const writtenSections = (draft: Draft) => draft.sections.filter((section) => section.text);

/** Saves into the project's folder without replacing anything, and returns the path. */
async function save(projectName: string, title: string, extension: string, data: ArrayBuffer): Promise<string> {
  const folder = await kendallPath("Projects", projectName);
  await mkdir(folder, { recursive: true });
  // eslint-disable-next-line no-control-regex
  const safe = title.replace(/[/\\:\u0000-\u001f\u007f]/g, " ").replace(/^[\s.]+/, "");
  // Cut by character, keeping under the 255 bytes a file name can have.
  const name = [...safe].slice(0, 60).join("").trim() || "Document";

  let path = await kendallPath("Projects", projectName, `${name}.${extension}`);
  for (let number = 2; await exists(path); number++) {
    path = await kendallPath("Projects", projectName, `${name} (${number}).${extension}`);
  }
  await writeFile(path, new Uint8Array(data), { createNew: true });
  return path;
}

export async function saveDocx(projectName: string, draft: Draft): Promise<string> {
  const body = writtenSections(draft).flatMap(({ heading, text }) => [
    new Paragraph({ text: heading, heading: HeadingLevel.HEADING_2, spacing: { before: 240, after: 120 } }),
    ...paragraphsOf(text).map((line) => new Paragraph({ text: line, spacing: { after: 160 } })),
  ]);
  const title = new Paragraph({ text: draft.title, heading: HeadingLevel.HEADING_1 });
  const blob = await Packer.toBlob(new Document({ sections: [{ children: [title, ...body] }] }));
  return save(projectName, draft.title, "docx", await blob.arrayBuffer());
}

export function renderPdf(draft: Draft): ArrayBuffer {
  const tidy = (text: string) => text.normalize("NFC").replace(/[\t\r]/g, " ");
  const sections = writtenSections(draft);
  const all = [draft.title, ...sections.flatMap((section) => [section.heading, section.text])];
  if (!all.every((text) => PDF_TEXT.test(tidy(text)))) {
    throw new Error("This draft has characters a PDF here can't show. Use Export Word instead.");
  }

  const pdf = new jsPDF();
  const pageBottom = pdf.internal.pageSize.getHeight() - MARGIN;
  let y = MARGIN;
  function write(text: string, size: number, style: "normal" | "bold", spaceAfter: number) {
    pdf.setFont("helvetica", style);
    pdf.setFontSize(size);
    const lineHeight = size * 0.5;
    for (const line of pdf.splitTextToSize(tidy(text), TEXT_WIDTH) as string[]) {
      if (y + lineHeight > pageBottom) {
        pdf.addPage();
        y = MARGIN;
      }
      pdf.text(line, MARGIN, y);
      y += lineHeight;
    }
    y += spaceAfter;
  }

  write(draft.title, 18, "bold", 5);
  for (const { heading, text } of sections) {
    // A heading is not left alone at the foot of a page.
    if (y + 25 > pageBottom) {
      pdf.addPage();
      y = MARGIN;
    }
    write(heading, 14, "bold", 2);
    for (const paragraph of paragraphsOf(text)) write(paragraph, 11, "normal", 3);
    y += 3;
  }
  return pdf.output("arraybuffer");
}

export async function exportDocx(projectName: string, draft: Draft) {
  await revealItemInDir(await saveDocx(projectName, draft));
}

export async function exportPdf(projectName: string, draft: Draft) {
  await revealItemInDir(await save(projectName, draft.title, "pdf", renderPdf(draft)));
}
