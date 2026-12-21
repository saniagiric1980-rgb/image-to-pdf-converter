import { jsPDF } from "jspdf";
import { image } from "./images";
import { ext, stem, type Settings, type Progress } from "../catalog";
export async function photoPdf(
  files: File[],
  settings: Settings,
  progress: Progress,
) {
  const pdf = new jsPDF({
    orientation: settings.landscape ? "landscape" : "portrait",
  });
  const area = pdf.internal.pageSize,
    w = area.getWidth(),
    h = area.getHeight(),
    pad = settings.margin * 2;
  for (const [i, f] of files.entries()) {
    if (i) pdf.addPage();
    const format = ext(f) === "jpg" ? "jpg" : "png";
    const bytes = new Uint8Array(
      await (await image(f, format, 96)).arrayBuffer(),
    );
    const { width, height } = pdf.getImageProperties(bytes),
      ratio = Math.min((w - pad) / width, (h - pad) / height);
    pdf.addImage(
      bytes,
      format === "jpg" ? "JPEG" : "PNG",
      (w - width * ratio) / 2,
      (h - height * ratio) / 2,
      width * ratio,
      height * ratio,
      undefined,
      "FAST",
    );
    progress(((i + 1) * 95) / files.length);
  }
  return [
    new File([pdf.output("blob")], stem(files[0]) + ".pdf", {
      type: "application/pdf",
    }),
  ];
}
