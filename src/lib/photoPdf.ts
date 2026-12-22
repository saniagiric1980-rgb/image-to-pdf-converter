import { PDFDocument, type PDFImage, type PDFPage } from "pdf-lib";
import {
  canvasHasAlpha,
  encode,
  imageSize,
  jpegOrientation,
  renderToCanvas,
} from "./images";
import { ext, stem, type Settings, type Progress } from "../catalog";

const MM = 72 / 25.4; // millimeter in PDF points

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
 * Fast path: embed original JPG/PNG bytes as-is —
 * no recompression and no turning JPG into a giant PNG inside the PDF.
 * Returns null if the original can't be embedded (e.g. CMYK JPEG).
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
    // Page exactly at the image aspect ratio, 96 DPI → points.
    const scale = 72 / 96;
    let w = Math.max(72, imgW * scale);
    let h = Math.max(72, imgH * scale);
    const longest = Math.max(w, h);
    const cap = 1440; // don't make giant pages from large photos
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
 * Images → PDF with pdf-lib.
 * - Original JPG/PNG files are embedded byte for byte (maximum quality,
 *   small size) — while they don't need shrinking/rotation.
 * - Other formats (WebP, GIF, BMP, AVIF, SVG) are rasterized;
 *   with alpha — to PNG, without — to JPEG at the chosen quality.
 */
export async function photoPdf(
  files: File[],
  settings: Settings,
  progress: Progress,
) {
  if (!files.length) throw Error("No files to create a PDF from");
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
        const bytes = new Uint8Array(await f.arrayBuffer());
        // A JPEG with EXIF orientation ≠ 1 must go through the canvas:
        // PDF viewers ignore EXIF orientation in embedded JPEGs, so the
        // raw embed would show phone photos sideways.
        if (ext(f) !== "jpg" || jpegOrientation(bytes) === 1)
          embedded = await embedOriginal(doc, bytes);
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
