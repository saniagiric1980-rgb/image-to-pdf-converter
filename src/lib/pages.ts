import { PDFDocument } from "pdf-lib";
import { stem, type Progress } from "../catalog";
function pages(range: string, total: number) {
  const list: number[] = [];
  for (const item of range.split(",")) {
    const match = item.trim().match(/^(\d+)(?:\s*-\s*(\d+))?$/);
    const a = Number(match?.[1]),
      b = Number(match?.[2] ?? a);
    if (!match || a < 1 || b < a || b > total)
      throw Error(`Укажите страницы от 1 до ${total}, например 1-3, 5`);
    for (let i = a; i <= b; i++) list.push(i - 1);
  }
  return list;
}
export async function editPdf(
  files: File[],
  range: string,
  progress: Progress,
) {
  const out = await PDFDocument.create();
  for (const [i, file] of files.entries()) {
    const doc = await PDFDocument.load(await file.arrayBuffer());
    const indices = range
      ? pages(range, doc.getPageCount())
      : doc.getPageIndices();
    for (const page of await out.copyPages(doc, indices)) out.addPage(page);
    progress((85 * (i + 1)) / files.length);
  }
  return [
    new File(
      [new Uint8Array(await out.save())],
      range ? stem(files[0]) + "-pages.pdf" : "merged.pdf",
      { type: "application/pdf" },
    ),
  ];
}
