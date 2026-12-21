import { getDocument } from "pdfjs-dist";
import { Document, Paragraph, Packer } from "docx";
import { ensurePdfWorker } from "./render";
import { stem, type Progress } from "../catalog";

interface TextItem {
  str: string;
  hasEOL?: boolean;
}

/**
 * PDF → DOCX via the text layer: lines are collected by hasEOL flags,
 * pages are separated by breaks. Scans without text are honestly rejected.
 */
export async function pdfToTextDocx(
  file: File,
  progress: Progress,
): Promise<File[]> {
  ensurePdfWorker();
  const loading = getDocument({
    data: await file.arrayBuffer(),
    isEvalSupported: false,
    useSystemFonts: true,
  });
  try {
    const doc = await loading.promise;
    const children: Paragraph[] = [];
    let anyText = false;
    for (let p = 1; p <= doc.numPages; p++) {
      const page = await doc.getPage(p);
      const content = await page.getTextContent();
      let line = "";
      const flush = (pageBreak: boolean) => {
        const text = line.trim();
        line = "";
        if (text) {
          anyText = true;
          children.push(new Paragraph({ text, pageBreakBefore: pageBreak }));
        }
      };
      for (const item of content.items as TextItem[]) {
        line += item.str;
        if (item.hasEOL) flush(false);
      }
      flush(p > 1); // first line of the next page — with a page break
      page.cleanup();
      progress((p / doc.numPages) * 100);
    }
    if (!anyText)
      throw Error(
        "This PDF has no text layer — it's a scan or images. Use the PDF to Images tool.",
      );
    const blob = await Packer.toBlob(
      new Document({ title: stem(file), sections: [{ children }] }),
    );
    return [new File([blob], stem(file) + ".docx", { type: blob.type })];
  } catch (e) {
    const msg = String((e as Error)?.message ?? e);
    if (/password|encrypted/i.test(msg))
      throw Error("This file is password-protected. Remove the protection and try again.");
    throw e;
  } finally {
    await loading.destroy();
  }
}
