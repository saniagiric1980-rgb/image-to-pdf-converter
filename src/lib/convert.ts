import { AUDIO_EXTS, VIDEO_EXTS, ext, type Settings, type Progress } from "../catalog";
import { task } from "./task";
import { image } from "./images";
import { icons } from "./icons";
import { render } from "./render";
import { photoPdf } from "./photoPdf";
import { compress } from "./compress";
import { word } from "./word";
import { textDoc, textToAny } from "./text";
import { convertAudio } from "./audio";
import { videoGif, videoFrame } from "./video";
import { pdfToTextDocx } from "./pdfDocx";
import { qrConvert } from "./qr";
import { convertNotation } from "./notation";

export async function convert(
  files: File[],
  to: string,
  s: Settings,
  progress: Progress,
): Promise<File[]> {
  const f = files[0];
  if (!f) throw Error("Нет файлов");
  const from = ext(f);

  if (["zip", "unzip", "merge", "split", "csv", "xlsx", "tsv", "json"].includes(to))
    return task(files, to, progress, {
      range: s.range,
      splitEach: s.splitEach,
    });
  if (to === "compress") return compress(f, s, progress);
  if (to === "base64" || to === "favicon" || to === "ico") return icons(f, to, s);

  // Видео: GIF целиком или один кадр
  if (to === "gif" && VIDEO_EXTS.includes(from)) return videoGif(f, s, progress);
  if (VIDEO_EXTS.includes(from) && (to === "jpg" || to === "png"))
    return videoFrame(f, to, s, progress);

  // Музыка: MP3 / WAV с обрезкой, скоростью и громкостью
  if ((to === "mp3" || to === "wav") && AUDIO_EXTS.includes(from))
    return convertAudio(f, to, s, progress);

  // Ноты: .mscz/.mscx и .mxl/.musicxml (ZIP-контейнеры)
  if (
    ["mscz", "mscx", "mxl", "musicxml", "xml"].includes(from) &&
    ["mscz", "mscx", "mxl", "musicxml"].includes(to)
  )
    return convertNotation(f, to, progress);

  // QR-код из текстового файла
  if (from === "txt" && (to === "png" || to === "svg")) return qrConvert(f, to, s);

  // PDF → Word по текстовому слою
  if (from === "pdf" && to === "docx") return pdfToTextDocx(f, progress);

  // Текст / Markdown / HTML ↔ PDF, HTML, TXT, MD
  if (
    ["txt", "md", "html"].includes(from) &&
    ["pdf", "html", "txt", "md"].includes(to)
  )
    return textToAny(f, to, progress);

  if (to === "docx") return textDoc(f);
  if (from === "docx") return word(f, to, progress);
  if (from === "pdf") return render(f, to, s, progress);
  if (to === "pdf") return photoPdf(files, s, progress);
  return [
    await image(f, to, s.quality, {
      maxSide: s.maxSide || undefined,
      rotate: s.rotate,
      flip: s.flip,
    }),
  ];
}
