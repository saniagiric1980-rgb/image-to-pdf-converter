import { getDocument } from "pdfjs-dist";
import { Document, Paragraph, Packer } from "docx";
import { ensurePdfWorker } from "./render";
import { stem, type Progress } from "../catalog";

interface TextItem {
  str: string;
  hasEOL?: boolean;
}

/**
 * PDF → DOCX по текстовому слою: строки собираются по флагам hasEOL,
 * страницы разделяются разрывами. Сканы без текста честно отклоняем.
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
      flush(p > 1); // первая строка следующей страницы — с разрывом страницы
      page.cleanup();
      progress((p / doc.numPages) * 100);
    }
    if (!anyText)
      throw Error(
        "В этом PDF нет текстового слоя — это скан или картинки. Используйте инструмент «PDF в изображения».",
      );
    const blob = await Packer.toBlob(
      new Document({ title: stem(file), sections: [{ children }] }),
    );
    return [new File([blob], stem(file) + ".docx", { type: blob.type })];
  } catch (e) {
    const msg = String((e as Error)?.message ?? e);
    if (/password|encrypted/i.test(msg))
      throw Error("Файл защищён паролем. Снимите защиту и повторите.");
    throw e;
  } finally {
    await loading.destroy();
  }
}
