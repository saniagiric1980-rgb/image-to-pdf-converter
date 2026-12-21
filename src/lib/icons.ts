import { image } from "./images";
import { stem, type Settings } from "../catalog";
import { task } from "./task";

export async function icons(file: File, to: string, settings?: Settings) {
  // Поворот/отражение из настроек применяем и к favicon, и к ICO
  const transform = settings
    ? { rotate: settings.rotate, flip: settings.flip }
    : {};
  if (to === "base64")
    return new Promise<File[]>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () =>
        resolve([
          new File([String(reader.result)], stem(file) + "-base64.txt", {
            type: "text/plain",
          }),
        ]);
      reader.onerror = () =>
        reject(Error("Не удалось прочитать файл"));
      reader.readAsDataURL(file);
    });
  if (to === "ico") {
    // ICO с PNG внутри (как Vista+) — браузеры и Windows это понимают.
    const sizes = [256, 48, 32, 16];
    const pngs: { size: number; data: ArrayBuffer }[] = [];
    for (const side of sizes) {
      const png = await image(file, "png", 100, { cropSquare: side, ...transform });
      pngs.push({ size: side, data: await png.arrayBuffer() });
    }
    const headerSize = 6 + pngs.length * 16;
    const total = headerSize + pngs.reduce((a, p) => a + p.data.byteLength, 0);
    const buf = new ArrayBuffer(total);
    const view = new DataView(buf);
    view.setUint16(0, 0, true);
    view.setUint16(2, 1, true); // ICONDIR type=icon
    view.setUint16(4, pngs.length, true);
    let offset = headerSize;
    pngs.forEach((p, i) => {
      const at = 6 + i * 16;
      view.setUint8(at, p.size >= 256 ? 0 : p.size);
      view.setUint8(at + 1, p.size >= 256 ? 0 : p.size);
      view.setUint8(at + 2, 0);
      view.setUint8(at + 3, 0);
      view.setUint16(at + 4, 1, true);
      view.setUint16(at + 6, 32, true);
      view.setUint32(at + 8, p.data.byteLength, true);
      view.setUint32(at + 12, offset, true);
      new Uint8Array(buf, offset).set(new Uint8Array(p.data));
      offset += p.data.byteLength;
    });
    return [new File([buf], stem(file) + ".ico", { type: "image/x-icon" })];
  }
  // Favicon: квадратная обрезка по центру, а не поля вокруг картинки.
  const files: File[] = [];
  for (const side of [16, 32, 180, 192, 512]) {
    files.push(
      await image(file, "png", 100, { cropSquare: side, ...transform }),
    );
  }
  const zipFiles = await task(files, "zip");
  return [
    new File([zipFiles[0]], stem(file) + "-favicon.zip", {
      type: "application/zip",
    }),
  ];
}
