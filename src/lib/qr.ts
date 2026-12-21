import { toDataURL, toString as qrToString } from "qrcode";
import { stem, type Settings } from "../catalog";

/** Текстовый файл (или рукописный текст) → QR-код PNG/SVG. */
export async function qrConvert(
  file: File,
  to: string,
  s: Settings,
): Promise<File[]> {
  const text = (await file.text()).trim();
  if (!text) throw Error("Введите текст или загрузите .txt с текстом");
  const size = s.maxSide > 0 ? s.maxSide : 1024;
  try {
    if (to === "svg") {
      const svg = await qrToString(text, {
        type: "svg",
        margin: 2,
        errorCorrectionLevel: "M",
      });
      return [
        new File([svg], `${stem(file)}-qr.svg`, { type: "image/svg+xml" }),
      ];
    }
    const dataUrl = await toDataURL(text, {
      width: size,
      margin: 2,
      errorCorrectionLevel: "M",
    });
    const blob = await (await fetch(dataUrl)).blob();
    return [new File([blob], `${stem(file)}-qr.png`, { type: "image/png" })];
  } catch (e) {
    const msg = String((e as Error)?.message ?? e);
    if (/too big|amount of data/i.test(msg))
      throw Error(
        "Слишком длинный текст для одного QR-кода (предел — около 2 900 символов ASCII). Сократите текст или разбейте на части.",
      );
    throw e;
  }
}
