import { getDocument } from "pdfjs-dist";
import { Document, Paragraph, Packer, HeadingLevel } from "docx";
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
    // Lines are collected with their font size first: after reading the
    // whole document we pick the median body size and promote clearly
    // larger lines to headings.
    const lines: { text: string; size: number; pageBreak: boolean }[] = [];
    for (let p = 1; p <= doc.numPages; p++) {
      const page = await doc.getPage(p);
      const content = await page.getTextContent();
      let line = "";
      let prevItem: TextItem | null = null;
      let lineSize = 0;
      const flush = (pageBreak: boolean) => {
        const text = line.trim();
        line = "";
        prevItem = null;
        if (text) {
          anyText = true;
          lines.push({ text, size: lineSize, pageBreak });
        }
        lineSize = 0;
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
        if (tr) lineSize = Math.max(lineSize, Math.hypot(tr[1] || 0, tr[3] || 0));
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
    // Body size = median line size weighted by text length.
    const sized = lines
      .filter((l) => l.size > 0)
      .sort((a, b) => a.size - b.size);
    let bodySize = 0;
    if (sized.length) {
      const totalLen = sized.reduce((a, l) => a + l.text.length, 0);
      let acc = 0;
      for (const l of sized) {
        acc += l.text.length;
        if (acc >= totalLen / 2) {
          bodySize = l.size;
          break;
        }
      }
    }
    for (const l of lines) {
      const ratio = bodySize > 0 && l.size > 0 ? l.size / bodySize : 1;
      const heading =
        ratio >= 1.7
          ? HeadingLevel.HEADING_1
          : ratio >= 1.38
            ? HeadingLevel.HEADING_2
            : ratio >= 1.2
              ? HeadingLevel.HEADING_3
              : undefined;
      children.push(
        new Paragraph({ text: l.text, heading, pageBreakBefore: l.pageBreak }),
      );
    }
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
