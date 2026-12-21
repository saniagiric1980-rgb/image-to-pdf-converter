import { GlobalWorkerOptions, getDocument } from "pdfjs-dist";
import source from "pdfjs-dist/build/pdf.worker.min.mjs?raw";
import { encode } from "./images";
import { extForMime, stem, type Settings, type Progress } from "../catalog";

/** Потолок пикселей одной страницы — защита от OOM на огромных PDF. */
const MAX_PIXELS = 25_000_000;

/** Один раз поднимает воркер pdf.js (общий для рендера и извлечения текста). */
export function ensurePdfWorker() {
  if (!GlobalWorkerOptions.workerSrc)
    GlobalWorkerOptions.workerSrc = URL.createObjectURL(
      new Blob([source], { type: "text/javascript" }),
    );
}

export async function render(
  file: File,
  to: string,
  settings: Settings,
  progress: Progress,
) {
  ensurePdfWorker();
  const loading = getDocument({
    data: await file.arrayBuffer(),
    isEvalSupported: false,
    useSystemFonts: true,
  });
  try {
    const doc = await loading.promise;
    const files: File[] = [];
    // DPI → масштаб: 72 DPI = 1pt. По умолчанию 200 DPI.
    const baseScale = (settings.dpi || 200) / 72;
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i);
      const base = page.getViewport({ scale: 1 });
      let scale = baseScale;
      const pixels = base.width * base.height * scale * scale;
      if (pixels > MAX_PIXELS) {
        scale *= Math.sqrt(MAX_PIXELS / pixels);
      }
      const viewport = page.getViewport({ scale });
      const canvas = document.createElement("canvas");
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      try {
        await page.render({
          canvasContext: canvas.getContext("2d")!,
          viewport,
        }).promise;
        const blob = await encode(canvas, to, settings.quality);
        const realExt = blob.type ? extForMime(blob.type) : to;
        files.push(
          new File([blob], `${stem(file)}-${i}.${realExt}`, {
            type: blob.type,
          }),
        );
      } finally {
        page.cleanup();
        canvas.width = 0;
        canvas.height = 0;
      }
      progress((i * 100) / doc.numPages);
    }
    return files;
  } catch (e) {
    const msg = String((e as Error)?.message ?? e);
    if (/password|encrypted/i.test(msg))
      throw Error("Файл защищён паролем. Снимите защиту и повторите.");
    throw e;
  } finally {
    await loading.destroy();
  }
}
