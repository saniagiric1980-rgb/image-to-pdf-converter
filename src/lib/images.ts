import heic2any from "heic2any";
import { extForMime, stem } from "../catalog";

export interface ImageOptions {
  /** Longest-side limit in px (0/undefined — no limit). */
  maxSide?: number;
  /** Rotation: 0, 90, 180 or 270 degrees. */
  rotate?: number;
  /** Mirror horizontally. */
  flip?: boolean;
  /** Crop to a square of side N (for favicon). */
  cropSquare?: number;
}

interface Decoded {
  source: CanvasImageSource;
  width: number;
  height: number;
  close: () => void;
}

export const FRIENDLY_DECODE_ERROR =
  "The browser couldn't open this image. The file may be damaged or in an unsupported format — try converting it from the app that created it.";

/** iPhone HEIC/HEIF photos: most browsers can't decode them natively. */
export function isHeicFile(file: File): boolean {
  return (
    /\.(heic|heif)$/i.test(file.name) ||
    file.type === "image/heic" ||
    file.type === "image/heif"
  );
}

/**
 * Decodes an image honoring EXIF orientation (phone photos
 * no longer lie sideways). The square crop for favicon happens
 * later in renderToCanvas via a source rect — the source isn't stretched.
 * HEIC/HEIF files are first transcoded to JPEG with libheif (heic2any),
 * which is slower but works in every browser — this is what makes
 * "HEIC to JPG" conversions possible without any server.
 */
async function decodeImage(file: File): Promise<Decoded> {
  let src: File = file;
  if (isHeicFile(file)) {
    try {
      const converted = await heic2any({
        blob: file,
        toType: "image/jpeg",
        quality: 0.92,
      });
      const blob = Array.isArray(converted) ? converted[0] : converted;
      if (!blob) throw Error("HEIC conversion produced no image");
      src = new File([blob], "photo.jpg", { type: "image/jpeg" });
    } catch {
      throw Error(
        "Couldn't decode this HEIC photo. The file may be damaged or use an unsupported HEIC profile (10-bit HDR photos from newer iPhones can fail) — try saving a JPG copy in the Photos app.",
      );
    }
  }
  if (typeof createImageBitmap === "function") {
    try {
      const opts: ImageBitmapOptions = {
        imageOrientation: "from-image",
      } as ImageBitmapOptions;
      const bitmap = await createImageBitmap(src, opts);
      return {
        source: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        close: () => bitmap.close(),
      };
    } catch {
      // Fall back to <img> below — a different decoder path.
    }
  }
  const url = URL.createObjectURL(src);
  const img = new Image();
  img.src = url;
  try {
    await img.decode();
  } catch {
    URL.revokeObjectURL(url);
    throw Error(FRIENDLY_DECODE_ERROR);
  }
  if (!img.naturalWidth || !img.naturalHeight) {
    URL.revokeObjectURL(url);
    throw Error(FRIENDLY_DECODE_ERROR);
  }
  return {
    source: img,
    width: img.naturalWidth,
    height: img.naturalHeight,
    close: () => URL.revokeObjectURL(url),
  };
}

/** Image size without full rendering (for fast paths). */
export async function imageSize(
  file: File,
): Promise<{ width: number; height: number } | null> {
  try {
    const d = await decodeImage(file);
    const result = { width: d.width, height: d.height };
    d.close();
    return result;
  } catch {
    return null;
  }
}

/**
 * Draws an image to canvas honoring rotation/flip/crop/resize.
 * Smoothing is on only when shrinking — it blurs when enlarging.
 */
export async function renderToCanvas(
  file: File,
  opts: ImageOptions = {},
): Promise<HTMLCanvasElement> {
  const decoded = await decodeImage(file);
  try {
    let drawW = decoded.width;
    let drawH = decoded.height;
    // For favicon — a center square crop of the source,
    // not stretching the whole image into a square.
    let sx = 0;
    let sy = 0;
    let sw = decoded.width;
    let sh = decoded.height;
    if (opts.cropSquare) {
      drawW = opts.cropSquare;
      drawH = opts.cropSquare;
      const side = Math.min(decoded.width, decoded.height);
      sx = (decoded.width - side) / 2;
      sy = (decoded.height - side) / 2;
      sw = side;
      sh = side;
    } else if (opts.maxSide && Math.max(drawW, drawH) > opts.maxSide) {
      const k = opts.maxSide / Math.max(drawW, drawH);
      drawW = Math.max(1, Math.round(drawW * k));
      drawH = Math.max(1, Math.round(drawH * k));
    }
    const rotate = ((opts.rotate ?? 0) % 360 + 360) % 360;
    const swapped = rotate === 90 || rotate === 270;
    const canvas = document.createElement("canvas");
    canvas.width = swapped ? drawH : drawW;
    canvas.height = swapped ? drawW : drawH;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw Error("Couldn't create the image");
    const downscaling =
      drawW < decoded.width || drawH < decoded.height;
    ctx.imageSmoothingEnabled = downscaling;
    ctx.imageSmoothingQuality = "high";
    ctx.translate(canvas.width / 2, canvas.height / 2);
    if (rotate) ctx.rotate((rotate * Math.PI) / 180);
    if (opts.flip) ctx.scale(-1, 1);
    ctx.drawImage(decoded.source, sx, sy, sw, sh, -drawW / 2, -drawH / 2, drawW, drawH);
    return canvas;
  } finally {
    decoded.close();
  }
}

/**
 * Encodes a canvas. If the browser doesn't support the requested MIME
 * (e.g. WebP in Safari), toBlob returns PNG — we don't fail,
 * we honestly return what we got, and the caller names
 * the file by its actual type.
 */
export function encode(
  canvas: HTMLCanvasElement,
  to: string,
  q: number,
): Promise<Blob> {
  const mime = "image/" + (to === "jpg" ? "jpeg" : to);
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob && blob.size > 0) resolve(blob);
      else reject(Error("The browser couldn't create a file in this format"));
    }, mime, q / 100);
  });
}

/** Whether the image has transparent pixels (thumbnail check). */
export function canvasHasAlpha(canvas: HTMLCanvasElement): boolean {
  const thumb = document.createElement("canvas");
  const scale = Math.min(1, 128 / Math.max(canvas.width, canvas.height));
  thumb.width = Math.max(1, Math.round(canvas.width * scale));
  thumb.height = Math.max(1, Math.round(canvas.height * scale));
  const ctx = thumb.getContext("2d");
  if (!ctx) return false;
  ctx.drawImage(canvas, 0, 0, thumb.width, thumb.height);
  const data = ctx.getImageData(0, 0, thumb.width, thumb.height).data;
  for (let i = 3; i < data.length; i += 4) {
    if (data[i] < 250) return true;
  }
  return false;
}

export async function image(
  file: File,
  to: string,
  q: number,
  opts: ImageOptions = {},
): Promise<File> {
  const needsWhite = to === "jpg";
  const canvas = await renderToCanvas(file, opts);
  try {
    if (needsWhite) {
      // JPEG can't do transparency — white background instead of black.
      const ctx = canvas.getContext("2d")!;
      const copy = document.createElement("canvas");
      copy.width = canvas.width;
      copy.height = canvas.height;
      const c2 = copy.getContext("2d")!;
      c2.fillStyle = "#ffffff";
      c2.fillRect(0, 0, copy.width, copy.height);
      c2.drawImage(canvas, 0, 0);
      canvas.width = copy.width;
      canvas.height = copy.height;
      ctx.drawImage(copy, 0, 0);
    }
    const blob = await encode(canvas, to, q);
    const realExt = blob.type ? extForMime(blob.type) : to;
    const name = opts.cropSquare
      ? `favicon-${opts.cropSquare}x${opts.cropSquare}.${realExt}`
      : `${stem(file)}.${realExt}`;
    return new File([blob], name, { type: blob.type });
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}
