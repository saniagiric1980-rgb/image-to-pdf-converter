import { ext, type Settings, type Progress } from "../catalog";
import { task } from "./task";
import { image } from "./images";
import { icons } from "./icons";
import { render } from "./render";
import { photoPdf } from "./photoPdf";
import { compress } from "./compress";
import { word } from "./word";
import { textDoc } from "./text";
export async function convert(
  files: File[],
  to: string,
  s: Settings,
  progress: Progress,
): Promise<File[]> {
  const f = files[0],
    from = ext(f);
  if (["zip", "unzip", "merge", "split", "csv", "xlsx", "json"].includes(to))
    return task(files, to, progress, s.range);
  if (to === "compress") return compress(f, s.quality, progress);
  if (to === "base64" || to === "favicon") return icons(f, to);
  if (to === "docx") return textDoc(f);
  if (from === "docx") return word(f, to, progress);
  if (from === "pdf") return render(f, to, s.quality, progress);
  if (to === "pdf") return photoPdf(files, s, progress);
  return [await image(f, to, s.quality)];
}
