import { GlobalWorkerOptions, getDocument } from "pdfjs-dist";
import source from "pdfjs-dist/build/pdf.worker.min.mjs?raw";
import { encode } from "./images";
import { stem, type Progress } from "../catalog";
export async function render(
  file: File,
  to: string,
  q: number,
  progress: Progress,
) {
  if (!GlobalWorkerOptions.workerSrc)
    GlobalWorkerOptions.workerSrc = URL.createObjectURL(
      new Blob([source], { type: "text/javascript" }),
    );
  const loading = getDocument({
    data: await file.arrayBuffer(),
    isEvalSupported: false,
    useSystemFonts: true,
  });
  try {
    const doc = await loading.promise,
      files = [];
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i),
        canvas = document.createElement("canvas"),
        base = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({
        scale: Math.min(2.5, Math.sqrt(15000000 / (base.width * base.height))),
      });
      canvas.width = viewport.width;
      canvas.height = viewport.height;
      await page.render({ canvasContext: canvas.getContext("2d")!, viewport })
        .promise;
      const blob = await encode(canvas, to, q);
      files.push(
        new File([blob], `${stem(file)}-${i}.${to}`, { type: blob.type }),
      );
      page.cleanup();
      canvas.width = 0;
      progress((i * 100) / doc.numPages);
    }
    return files;
  } finally {
    await loading.destroy();
  }
}
