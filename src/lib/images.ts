import { stem } from "../catalog";
export function encode(canvas: HTMLCanvasElement, to: string, q: number) {
  const mime = "image/" + (to === "jpg" ? "jpeg" : to);
  return new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      (blob) =>
        blob?.type === mime
          ? resolve(blob)
          : reject(Error("Браузер не поддерживает этот формат или размер")),
      mime,
      q / 100,
    ),
  );
}
export async function image(file: File, to: string, q: number, side?: number) {
  const img = new Image();
  img.src = URL.createObjectURL(file);
  try {
    await img.decode();
    const canvas = document.createElement("canvas");
    const w = (canvas.width = side || img.naturalWidth),
      h = (canvas.height = side || img.naturalHeight);
    const ctx = canvas.getContext("2d")!;
    ctx.imageSmoothingQuality = "high";
    if (to === "jpg") {
      ctx.fillStyle = "white";
      ctx.fillRect(0, 0, w, h);
    }
    const ratio = Math.min(w / img.naturalWidth, h / img.naturalHeight),
      a = img.naturalWidth * ratio,
      b = img.naturalHeight * ratio;
    ctx.drawImage(img, (w - a) / 2, (h - b) / 2, a, b);
    const blob = await encode(canvas, to, q);
    return new File(
      [blob],
      (side ? `favicon-${side}x${side}` : stem(file)) + "." + to,
      { type: blob.type },
    );
  } finally {
    URL.revokeObjectURL(img.src);
  }
}
