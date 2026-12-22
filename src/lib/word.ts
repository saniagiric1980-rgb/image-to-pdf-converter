import mammoth from "mammoth";
import DOMPurify from "dompurify";
import { htmlToPdf } from "./htmlPdf";
import { stem, type Progress } from "../catalog";

const style = `body{display:flow-root;margin:0;font:16px/1.5 Arial,Helvetica,sans-serif;color:#171717;overflow-wrap:anywhere}h1{font-size:28px;line-height:1.2;margin:0 0 14px}h2{font-size:23px;line-height:1.25;margin:6px 0 10px}h3{font-size:19px;line-height:1.3;margin:4px 0 8px}h4,h5,h6{font-size:16px;margin:4px 0 6px}p{margin:0 0 10px}ul,ol{margin:0 0 10px;padding-left:26px}li{margin:2px 0}img{max-width:100%;max-height:980px}table{border-collapse:collapse;width:100%;margin:0 0 10px}td,th{padding:4px 6px;border:1px solid #bbb;text-align:left}pre{white-space:pre-wrap;background:#f5f5f5;padding:12px;border-radius:6px}code{font-family:Consolas,Menlo,monospace;background:#f0f0f0;padding:1px 5px;border-radius:4px}blockquote{border-left:3px solid #ccc;margin:0 0 10px;padding-left:14px;color:#444}a{color:#0b5fff}`;

/** DOCX → TXT / HTML / PDF (PDF — high-quality render, 2.5x). */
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
