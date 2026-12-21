import { PDFDocument, type PDFImage, type PDFPage } from "pdf-lib";
import {
  canvasHasAlpha,
  encode,
  imageSize,
  renderToCanvas,
} from "./images";
import { ext, stem, type Settings, type Progress } from "../catalog";

const MM = 72 / 25.4; // миллиметр в пунктах PDF

function isJpeg(bytes: Uint8Array) {
  return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
}
function isPng(bytes: Uint8Array) {
  return (
    bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e &&
    bytes[3] === 0x47
  );
}

/**
 * Быстрый путь: встраиваем оригинальные байты JPG/PNG как есть —
 * без пережатия и без превращения JPG в гигантский PNG внутри PDF.
 * Возвращает null, если встроить оригинал нельзя (например, CMYK-JPEG).
 */
async function embedOriginal(
  doc: PDFDocument,
  bytes: Uint8Array,
): Promise<PDFImage | null> {
  try {
    if (isJpeg(bytes)) return await doc.embedJpg(bytes);
    if (isPng(bytes)) return await doc.embedPng(bytes);
  } catch {
    return null;
  }
  return null;
}

function pageDims(
  settings: Settings,
  imgW: number,
  imgH: number,
): [number, number] {
  if (settings.pageSize === "fit") {
    // Страница точно по пропорциям изображения, 96 DPI → пункты.
    const scale = 72 / 96;
    let w = Math.max(72, imgW * scale);
    let h = Math.max(72, imgH * scale);
    const longest = Math.max(w, h);
    const cap = 1440; // не делать гигантские страницы из больших фото
    if (longest > cap) {
      const k = cap / longest;
      w *= k;
      h *= k;
    }
    return [w, h];
  }
  let w = 595.28; // A4
  let h = 841.89;
  if (settings.pageSize === "letter") {
    w = 612;
    h = 792;
  }
  const wantLandscape =
    settings.orientation === "landscape" ||
    (settings.orientation === "auto" && imgW >= imgH);
  const wantPortrait =
    settings.orientation === "portrait" ||
    (settings.orientation === "auto" && imgW < imgH);
  if (wantLandscape && w < h) return [h, w];
  if (wantPortrait && w > h) return [h, w];
  return [w, h];
}

function drawFitted(
  page: PDFPage,
  embedded: PDFImage,
  settings: Settings,
) {
  const { width: pw, height: ph } = page.getSize();
  const margin =
    settings.pageSize === "fit" ? 0 : Math.min(settings.margin * MM, pw / 4);
  const availW = Math.max(36, pw - margin * 2);
  const availH = Math.max(36, ph - margin * 2);
  const ratio = Math.min(availW / embedded.width, availH / embedded.height);
  const w = embedded.width * ratio;
  const h = embedded.height * ratio;
  page.drawImage(embedded, {
    x: (pw - w) / 2,
    y: (ph - h) / 2,
    width: w,
    height: h,
  });
}

/**
 * Изображения → PDF на pdf-lib.
 * - Оригинальные JPG/PNG встраиваются байт-в-байт (максимальное качество,
 *   маленький размер) — пока их не нужно уменьшать/поворачивать.
 * - Остальные форматы (WebP, GIF, BMP, AVIF, SVG) растеризуются;
 *   с прозрачностью — в PNG, без — в JPEG с заданным качеством.
 */
export async function photoPdf(
  files: File[],
  settings: Settings,
  progress: Progress,
) {
  if (!files.length) throw Error("Нет файлов для создания PDF");
  const doc = await PDFDocument.create();
  doc.setProducer("Forma Converter");
  doc.setCreator("Forma Converter");
  doc.setTitle(stem(files[0]));

  for (const [i, f] of files.entries()) {
    let embedded: PDFImage | null = null;

    const needsTransform = settings.rotate !== 0 || settings.flip;
    if (!needsTransform && (ext(f) === "jpg" || ext(f) === "png")) {
      const dims = await imageSize(f);
      const tooBig =
        settings.maxSide > 0 &&
        dims &&
        Math.max(dims.width, dims.height) > settings.maxSide;
      if (!tooBig) {
        embedded = await embedOriginal(
          doc,
          new Uint8Array(await f.arrayBuffer()),
        );
      }
    }

    if (!embedded) {
      const canvas = await renderToCanvas(f, {
        maxSide: settings.maxSide || undefined,
        rotate: settings.rotate,
        flip: settings.flip,
      });
      try {
        const alpha = canvasHasAlpha(canvas);
        const blob = await encode(canvas, alpha ? "png" : "jpg", settings.quality);
        const bytes = new Uint8Array(await blob.arrayBuffer());
        embedded =
          (await embedOriginal(doc, bytes)) ??
          (blob.type === "image/png"
            ? await doc.embedPng(bytes)
            : await doc.embedJpg(bytes));
      } finally {
        canvas.width = 0;
        canvas.height = 0;
      }
    }

    const page = doc.addPage(
      pageDims(settings, embedded.width, embedded.height),
    );
    drawFitted(page, embedded, settings);
    progress(((i + 1) * 100) / files.length);
  }

  const bytes = await doc.save();
  const name =
    files.length === 1 ? `${stem(files[0])}.pdf` : `${stem(files[0])}-photos.pdf`;
  return [
    new File([bytes.buffer as ArrayBuffer], name, { type: "application/pdf" }),
  ];
}
