import html2canvas from "html2canvas";
import { jsPDF } from "jspdf";
import type { Progress } from "../catalog";

/**
 * Рендерит готовую HTML-страницу в PDF через скрытый iframe + html2canvas.
 * Безопасность: разметку перед встраиванием санитизирует вызывающий код
 * (DOMPurify), а CSP внутри страницы запрещает скрипты и внешние ресурсы.
 *
 * Важно: height:1px у iframe и присвоение srcdoc ДО append — с другим
 * порядком html2canvas не видит высоту документа и зависает (проверено).
 */
export async function htmlToPdf(
  page: string,
  filename: string,
  progress: Progress,
): Promise<File[]> {
  progress(20);
  const frame = document.createElement("iframe");
  // Без sandbox: нужен доступ к contentDocument для html2canvas.
  // Безопасность обеспечивают CSP в самой странице (default-src 'none')
  // и санитизация HTML перед встраиванием (DOMPurify у вызывающего кода).
  frame.style.cssText =
    "position:fixed;left:-9999px;top:0;width:700px;height:1px;border:0";
  try {
    await new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(
        () => reject(Error("Документ слишком большой для предпросмотра")),
        30000,
      );
      frame.onload = () => {
        window.clearTimeout(timer);
        resolve();
      };
      frame.onerror = () => {
        window.clearTimeout(timer);
        reject(Error("Не удалось открыть документ"));
      };
      frame.srcdoc = page;
      document.body.append(frame);
    });

    const body = frame.contentDocument!.body;
    await Promise.all(
      Array.from(body.querySelectorAll("img")).map((img) =>
        img.decode().catch(() => undefined),
      ),
    );

    const pdf = new jsPDF({ unit: "mm", format: "a4" });
    pdf.setProperties({ title: filename.replace(/\.pdf$/i, "") });
    const height = Math.max(body.scrollHeight, 1);
    const lines: number[][] = [];
    const walker = body.ownerDocument.createTreeWalker(
      body,
      NodeFilter.SHOW_TEXT,
    );
    while (walker.nextNode()) {
      const r = body.ownerDocument.createRange();
      r.selectNodeContents(walker.currentNode);
      for (const rect of r.getClientRects()) lines.push([rect.top, rect.bottom]);
    }
    for (const img of body.querySelectorAll("img")) {
      const r = img.getBoundingClientRect();
      lines.push([r.top, r.bottom]);
    }

    const PAGE_CSS = 1030;
    for (let y = 0; y < height; ) {
      let end = Math.min(y + PAGE_CSS, height);
      for (const [a, b] of lines) {
        if (a < end && b > end && a > y + 50) end = Math.floor(a);
      }
      if (end <= y) end = Math.min(y + PAGE_CSS, height);
      if (y) pdf.addPage();
      const canvas = await html2canvas(body, {
        x: 0,
        y: y - body.getBoundingClientRect().top,
        width: 700,
        height: end - y,
        scale: 2.5,
        logging: false,
        useCORS: false,
      });
      const jpeg = canvas.toDataURL("image/jpeg", 0.92);
      pdf.addImage(jpeg, "JPEG", 15, 15, 180, ((end - y) * 180) / 700);
      canvas.width = 0;
      y = end;
      progress(20 + (75 * y) / height);
    }
    return [new File([pdf.output("blob")], filename, { type: "application/pdf" })];
  } finally {
    frame.remove();
  }
}
