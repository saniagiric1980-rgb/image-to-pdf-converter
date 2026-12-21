import { extForMime, stem } from "../catalog";

export interface ImageOptions {
  /** Ограничение длинной стороны в px (0/undefined — без ограничения). */
  maxSide?: number;
  /** Поворот: 0, 90, 180 или 270 градусов. */
  rotate?: number;
  /** Зеркально отразить по горизонтали. */
  flip?: boolean;
  /** Обрезать в квадрат со стороной N (для favicon). */
  cropSquare?: number;
}

interface Decoded {
  source: CanvasImageSource;
  width: number;
  height: number;
  close: () => void;
}

export const FRIENDLY_DECODE_ERROR =
  "Браузер не смог открыть это изображение. Если это HEIC с iPhone, сохраните его как JPG (в приложении «Фото») и попробуйте снова.";

/**
 * Декодирует изображение с учётом EXIF-ориентации (фото с телефона
 * больше не ложатся боком). Для SVG при запросе квадратного размера
 * рендерит вектор сразу в нужном размере, а не растягивает растр.
 */
async function decodeImage(
  file: File,
  targetSquare?: number,
): Promise<Decoded> {
  if (typeof createImageBitmap === "function") {
    try {
      const opts: ImageBitmapOptions = {
        imageOrientation: "from-image",
      } as ImageBitmapOptions;
      const isSvg = file.type.includes("svg");
      if (isSvg && targetSquare) {
        opts.resizeWidth = targetSquare;
        opts.resizeHeight = targetSquare;
        (opts as { resizeQuality?: string }).resizeQuality = "high";
      }
      const bitmap = await createImageBitmap(file, opts);
      return {
        source: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        close: () => bitmap.close(),
      };
    } catch {
      // Падаем в <img> ниже — там другой путь декодера.
    }
  }
  const url = URL.createObjectURL(file);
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

/** Размеры изображения без полной отрисовки (для быстрых путей). */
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
 * Рисует изображение на canvas с учётом поворота/отражения/обрезки/ресайза.
 * Сглаживание включается только при уменьшении — при увеличении оно мылит.
 */
export async function renderToCanvas(
  file: File,
  opts: ImageOptions = {},
): Promise<HTMLCanvasElement> {
  const decoded = await decodeImage(file, opts.cropSquare);
  try {
    let drawW = decoded.width;
    let drawH = decoded.height;
    if (opts.cropSquare) {
      drawW = opts.cropSquare;
      drawH = opts.cropSquare;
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
    if (!ctx) throw Error("Не удалось создать изображение");
    const downscaling =
      drawW < decoded.width || drawH < decoded.height;
    ctx.imageSmoothingEnabled = downscaling;
    ctx.imageSmoothingQuality = "high";
    if (opts.cropSquare && opts.maxSide === undefined) {
      // Для favicon прозрачность сохраняем как есть.
    }
    ctx.translate(canvas.width / 2, canvas.height / 2);
    if (rotate) ctx.rotate((rotate * Math.PI) / 180);
    if (opts.flip) ctx.scale(-1, 1);
    ctx.drawImage(decoded.source, -drawW / 2, -drawH / 2, drawW, drawH);
    return canvas;
  } finally {
    decoded.close();
  }
}

/**
 * Кодирует canvas. Если браузер не поддержал запрошенный MIME
 * (например, WebP в Safari), toBlob возвращает PNG — мы не падаем,
 * а честно возвращаем то, что получилось, и вызывающий код именует
 * файл по фактическому типу.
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
      else reject(Error("Браузер не смог создать файл этого формата"));
    }, mime, q / 100);
  });
}

/** Есть ли в изображении прозрачные пиксели (проверка по миниатюре). */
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
      // JPEG не умеет прозрачность — белый фон вместо чёрного.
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
