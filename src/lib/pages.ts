import { PDFDocument } from "pdf-lib";
import { stem, type Progress } from "../catalog";

function pages(range: string, total: number) {
  const list: number[] = [];
  for (const rawItem of range.split(",")) {
    const item = rawItem.trim();
    if (!item) continue;
    const match = item.match(/^(\d+)(?:\s*-\s*(\d+))?$/);
    const a = Number(match?.[1]);
    const b = Number(match?.[2] ?? a);
    if (!match || a < 1 || b < a || b > total)
      throw Error(`Enter page numbers from 1 to ${total}, e.g. 1-3, 5.`);
    for (let i = a; i <= b; i++) list.push(i - 1);
  }
  return list;
}

async function loadDoc(file: File) {
  try {
    return await PDFDocument.load(await file.arrayBuffer());
  } catch (e) {
    const msg = String((e as Error)?.message ?? e);
    if (/encrypt|password/i.test(msg))
      throw Error("This file is password-protected. Remove the protection and try again.");
    throw Error("Couldn't read the PDF. The file may be corrupted.");
  }
}

/**
 * Merging PDFs (empty range, splitEach=false) and splitting:
 * - splitEach=false: one PDF with the selected pages;
 * - splitEach=true: a separate PDF per page.
 */
export async function editPdf(
  files: File[],
  range: string,
  progress: Progress,
  splitEach = false,
) {
  if (!files.length) throw Error("No files");

  if (splitEach) {
    const results: File[] = [];
    let totalPages = 0;
    const loaded = [];
    for (const file of files) {
      const doc = await loadDoc(file);
      const indices = range ? pages(range, doc.getPageCount()) : doc.getPageIndices();
      loaded.push({ file, doc, indices });
      totalPages += indices.length;
    }
    if (!totalPages) throw Error("No pages selected");
    let done = 0;
    for (const { file, doc, indices } of loaded) {
      for (const idx of indices) {
        const out = await PDFDocument.create();
        const [page] = await out.copyPages(doc, [idx]);
        out.addPage(page);
        results.push(
          new File(
            [new Uint8Array(await out.save())],
            `${stem(file)}-page-${idx + 1}.pdf`,
            { type: "application/pdf" },
          ),
        );
        done++;
        progress((done / totalPages) * 100);
      }
    }
    return results;
  }

  const out = await PDFDocument.create();
  for (const [i, file] of files.entries()) {
    const doc = await loadDoc(file);
    const indices = range ? pages(range, doc.getPageCount()) : doc.getPageIndices();
    for (const page of await out.copyPages(doc, indices)) out.addPage(page);
    progress((95 * (i + 1)) / files.length);
  }
  if (!out.getPageCount()) throw Error("No pages selected");
  return [
    new File(
      [new Uint8Array(await out.save())],
      range ? `${stem(files[0])}-pages.pdf` : `${stem(files[0])}-merged.pdf`,
      { type: "application/pdf" },
    ),
  ];
}
