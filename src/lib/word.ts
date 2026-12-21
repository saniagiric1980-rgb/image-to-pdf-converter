import mammoth from "mammoth";
import DOMPurify from "dompurify";
import html2canvas from "html2canvas";
import { jsPDF } from "jspdf";
import { stem, type Progress } from "../catalog";
const style = `body{display:flow-root;margin:0;font:16px/1.5 Arial;color:#171717;overflow-wrap:anywhere}img{max-width:100%;max-height:980px}table{border-collapse:collapse;width:100%}td,th{padding:4px;border:1px solid #bbb}pre{white-space:pre-wrap}`;
export async function word(file: File, to: string, progress: Progress) {
  const input = { arrayBuffer: await file.arrayBuffer() },
    name = stem(file) + "." + to;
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
  progress(25);
  const frame = document.createElement("iframe");
  frame.style.cssText =
    "position:fixed;left:-9999px;top:0;width:700px;height:1px;border:0";
  try {
    await new Promise<void>((resolve) => {
      frame.onload = () => resolve();
      frame.srcdoc = page;
      document.body.append(frame);
    });
    const body = frame.contentDocument!.body;
    await Promise.all(
      Array.from(body.querySelectorAll("img")).map((img) =>
        img.decode().catch(() => {}),
      ),
    );
    const pdf = new jsPDF(),
      height = Math.max(body.scrollHeight, 1);
    const lines: number[][] = [];
    const walker = body.ownerDocument.createTreeWalker(
      body,
      NodeFilter.SHOW_TEXT,
    );
    while (walker.nextNode()) {
      const r = body.ownerDocument.createRange();
      r.selectNodeContents(walker.currentNode);
      for (const rect of r.getClientRects())
        lines.push([rect.top, rect.bottom]);
    }
    for (const img of body.querySelectorAll("img")) {
      const r = img.getBoundingClientRect();
      lines.push([r.top, r.bottom]);
    }
    for (let y = 0; y < height;) {
      let end = Math.min(y + 1030, height);
      for (const [a, b] of lines)
        if (a < end && b > end && a > y + 50) end = Math.floor(a);
      if (y) pdf.addPage();
      const canvas = await html2canvas(body, {
        x: 0,
        y: y - body.getBoundingClientRect().top,
        width: 700,
        height: end - y,
        scale: 2,
        logging: false,
      });
      pdf.addImage(canvas, "JPEG", 15, 15, 180, ((end - y) * 180) / 700);
      canvas.width = 0;
      y = end;
      progress(25 + (70 * y) / height);
    }
    return [new File([pdf.output("blob")], name, { type: "application/pdf" })];
  } finally {
    frame.remove();
  }
}
