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

/**
 * EXIF orientation (1–8) from JPEG APP1 segment, or 1 when absent.
 * Needed by paths that embed original JPEG bytes (PDF): viewers ignore
 * EXIF orientation inside an embedded JPEG, so a rotated phone photo
 * would land sideways unless we route it through the canvas instead.
 */
export function jpegOrientation(bytes: Uint8Array): number {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return 1;
  let off = 2;
  while (off + 4 <= bytes.length) {
    if (bytes[off] !== 0xff) break;
    const marker = bytes[off + 1];
    if (marker === 0xd9 || marker === 0xda) break; // EOI / SOS
    const len = (bytes[off + 2] << 8) | bytes[off + 3];
    if (len < 2) break;
    if (marker === 0xe1) {
      const tiff = off + 4 + 4; // marker len field + "Exif\0\0"
      if (tiff + 8 > bytes.length) return 1;
      const le = bytes[tiff] === 0x49 && bytes[tiff + 1] === 0x49; // "II"
      const rd16 = (p: number) =>
        le ? bytes[p] | (bytes[p + 1] << 8) : (bytes[p] << 8) | bytes[p + 1];
      const rd32 = (p: number) =>
        le
          ? bytes[p] | (bytes[p + 1] << 8) | (bytes[p + 2] << 16) | (bytes[p + 3] << 24)
          : (bytes[p] << 24) | (bytes[p + 1] << 16) | (bytes[p + 2] << 8) | bytes[p + 3];
      const ifd0 = tiff + rd32(tiff + 4);
      if (ifd0 + 2 > bytes.length) return 1;
      const count = rd16(ifd0);
      for (let i = 0; i < count; i++) {
        const e = ifd0 + 2 + i * 12;
        if (e + 12 > bytes.length) break;
        if (rd16(e) === 0x0112) {
          const v = rd16(e + 8);
          return v >= 1 && v <= 8 ? v : 1;
        }
      }
      return 1;
    }
    off += 2 + len;
  }
  return 1;
}

/** Rasterization target for SVGs: intrinsic size, boosted so tiny icons don't turn to mush. */
async function svgTargetSize(
  file: File,
): Promise<{ width: number; height: number } | null> {
  try {
    const text = await file.text();
    const tag = text.match(/<svg[^>]*>/i)?.[0] ?? "";
    const num = (attr: string) => {
      const m = tag.match(new RegExp(`${attr}\\s*=\\s*"([0-9.]+)`));
      return m ? parseFloat(m[1]) : 0;
    };
    let w = num("width");
    let h = num("height");
    if (!w || !h) {
      const vb = tag
        .match(/viewBox\s*=\s*"([^"]+)"/i)?.[1]
        .trim()
        .split(/[\s,]+/)
        .map(Number);
      if (vb && vb.length === 4 && vb[2] > 0 && vb[3] > 0) {
        w = vb[2];
        h = vb[3];
      }
    }
    if (!w || !h) return null;
    const longest = Math.max(w, h);
    const target = Math.min(4096, Math.max(1024, longest));
    const k = target / longest;
    return {
      width: Math.max(1, Math.round(w * k)),
      height: Math.max(1, Math.round(h * k)),
    };
  } catch {
    return null;
  }
}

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
  // SVG: browsers rasterize it at intrinsic size (often 24–300 px for
  // icons) — force a proper raster size so conversions stay sharp.
  if (src.type === "image/svg+xml" || /\.svg$/i.test(src.name)) {
    const target = await svgTargetSize(src);
    if (target && typeof createImageBitmap === "function") {
      try {
        const bitmap = await createImageBitmap(src, {
          resizeWidth: target.width,
          resizeHeight: target.height,
          resizeQuality: "high",
        } as ImageBitmapOptions);
        return {
          source: bitmap,
          width: bitmap.width,
          height: bitmap.height,
          close: () => bitmap.close(),
        };
      } catch {
        // Fall through to the generic paths below.
      }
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
    // Multi-step downscale: drawing a huge photo straight into a small
    // canvas aliases badly (moire, crunchy edges). Halving repeatedly
    // with smoothing until close to the target keeps results clean.
    // The steps draw the (possibly cropped) source region unrotated;
    // rotation/flip happen only in the final draw below.
    let drawSource: CanvasImageSource = decoded.source;
    let dx = sx;
    let dy = sy;
    let dw = sw;
    let dh = sh;
    if (drawW < sw * 0.6 || drawH < sh * 0.6) {
      let curW = sw;
      let curH = sh;
      let src: CanvasImageSource = decoded.source;
      let srcX = sx;
      let srcY = sy;
      while (curW > drawW * 1.7 || curH > drawH * 1.7) {
        const nw = Math.max(drawW, Math.round(curW / 2));
        const nh = Math.max(drawH, Math.round(curH / 2));
        if (nw === curW && nh === curH) break;
        const tmp = document.createElement("canvas");
        tmp.width = nw;
        tmp.height = nh;
        const tctx = tmp.getContext("2d");
        if (!tctx) break;
        tctx.imageSmoothingEnabled = true;
        tctx.imageSmoothingQuality = "high";
        tctx.drawImage(src, srcX, srcY, curW, curH, 0, 0, nw, nh);
        src = tmp;
        srcX = 0;
        srcY = 0;
        curW = nw;
        curH = nh;
        if (nw <= drawW * 1.7 && nh <= drawH * 1.7) break;
      }
      if (src !== decoded.source) {
        drawSource = src;
        dx = 0;
        dy = 0;
        dw = curW;
        dh = curH;
      }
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
    ctx.drawImage(drawSource, dx, dy, dw, dh, -drawW / 2, -drawH / 2, drawW, drawH);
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
