import { getDocument } from "pdfjs-dist";
import { Document, Paragraph, Packer } from "docx";
import { ensurePdfWorker } from "./render";
import { stem, type Progress } from "../catalog";

interface TextItem {
  str: string;
  hasEOL?: boolean;
  width?: number;
  transform?: number[];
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
      let prevItem: TextItem | null = null;
      const flush = (pageBreak: boolean) => {
        const text = line.trim();
        line = "";
        prevItem = null;
        if (text) {
          anyText = true;
          children.push(new Paragraph({ text, pageBreakBefore: pageBreak }));
        }
      };
      for (const item of content.items as TextItem[]) {
        // Words stick together when pdf.js splits a line into items
        // without space items: re-insert a space where the horizontal
        // gap between items is clearly word-sized.
        const tr = item.transform;
        const prevTr = prevItem?.transform;
        if (prevItem && tr && prevTr && line) {
          const fontSize = Math.hypot(tr[1] || 0, tr[3] || 0);
          const dy = Math.abs(tr[5] - prevTr[5]);
          if (fontSize > 0 && dy > fontSize * 0.9) {
            flush(false); // missed line break (no hasEOL)
          } else if (
            fontSize > 0 &&
            dy < fontSize * 0.5 &&
            !tr[1] &&
            !prevTr[1]
          ) {
            const gap = tr[4] - (prevTr[4] + (prevItem.width || 0));
            if (
              gap > fontSize * 0.3 &&
              !/\s$/.test(line) &&
              !/^\s/.test(item.str)
            )
              line += " ";
          }
        }
        line += item.str;
        if (item.hasEOL) flush(false);
        prevItem = item;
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
