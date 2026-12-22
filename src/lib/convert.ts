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
import { videoGif, videoFrame, videoToMp3 } from "./video";
import { pdfToTextDocx } from "./pdfDocx";
import { qrConvert } from "./qr";
import { convertNotation } from "./notation";
import { convertOcr, NOTATION_OUTPUTS, OMR_EXTS } from "./omr";

export async function convert(
  files: File[],
  to: string,
  s: Settings,
  progress: Progress,
): Promise<File[]> {
  const f = files[0];
  if (!f) throw Error("No files");
  const from = ext(f);

  if (["zip", "unzip", "merge", "split", "csv", "xlsx", "tsv", "json"].includes(to))
    return task(files, to, progress, {
      range: s.range,
      splitEach: s.splitEach,
    });
  if (to === "compress") return compress(f, s, progress);
  if (to === "base64" || to === "favicon" || to === "ico") return icons(f, to, s);

  // Video: whole GIF, a single frame, or extracted MP3 audio
  if (to === "gif" && VIDEO_EXTS.includes(from)) return videoGif(f, s, progress);
  if (VIDEO_EXTS.includes(from) && (to === "jpg" || to === "png"))
    return videoFrame(f, to, s, progress);
  if (to === "mp3" && VIDEO_EXTS.includes(from)) return videoToMp3(f, s, progress);

  // Music: MP3 / WAV with trimming, speed and volume
  if ((to === "mp3" || to === "wav") && AUDIO_EXTS.includes(from))
    return convertAudio(f, to, s, progress);

  // Sheet-music recognition: PDF/image pages → .mscz/.mscx/.mxl/.musicxml
  if (OMR_EXTS.includes(from) && NOTATION_OUTPUTS.includes(to))
    return convertOcr(files, to, s, progress);

  // Notation: .mscz/.mscx and .mxl/.musicxml (ZIP containers)
  if (
    ["mscz", "mscx", "mxl", "musicxml", "xml"].includes(from) &&
    ["mscz", "mscx", "mxl", "musicxml"].includes(to)
  )
    return convertNotation(f, to, progress);

  // QR code from a text file
  if (from === "txt" && (to === "png" || to === "svg")) return qrConvert(f, to, s);

  // PDF → Word via the text layer
  if (from === "pdf" && to === "docx") return pdfToTextDocx(f, progress);

  // Text / Markdown / HTML ↔ PDF, HTML, TXT, MD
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
