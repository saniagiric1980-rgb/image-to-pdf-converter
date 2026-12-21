import mammoth from "mammoth";
import DOMPurify from "dompurify";
import { htmlToPdf } from "./htmlPdf";
import { stem, type Progress } from "../catalog";

const style = `body{display:flow-root;margin:0;font:16px/1.5 Arial;color:#171717;overflow-wrap:anywhere}img{max-width:100%;max-height:980px}table{border-collapse:collapse;width:100%}td,th{padding:4px;border:1px solid #bbb}pre{white-space:pre-wrap}`;

/** DOCX → TXT / HTML / PDF (PDF — рендер в высоком качестве, 2.5x). */
export async function word(file: File, to: string, progress: Progress) {
  const input = { arrayBuffer: await file.arrayBuffer() };
  const name = stem(file) + "." + to;

  if (to === "txt")
    return [
      new File([(await mammoth.extractRawText(input)).value], name, {
        type: "text/plain",
      }),
    ];

  const html = DOMPurify.sanitize((await mammoth.convertToHtml(input)).value, {
    USE_PROFILES: { html: true },
    FORBID_TAGS: ["style", "link", "form"],
    FORBID_ATTR: ["style", "srcset"],
  });
  const page = `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'"><style>${style}</style></head><body>${html}</body></html>`;
  if (to === "html") return [new File([page], name, { type: "text/html" })];
  return htmlToPdf(page, name, progress);
}
