import JSZip from "jszip";
import { ext, stem, type Progress } from "../catalog";

/**
 * Форматы нот — ZIP-контейнеры с XML внутри:
 *  .mscz  = MuseScore: .mscx (XML) + META-INF/container.xml
 *  .mxl   = MusicXML compressed: .musicxml + META-INF/container.xml
 * Поэтому конвертации внутри пары делаются распаковкой/запаковкой
 * без единой потери данных. Перевод между MuseScore и MusicXML
 * (разные XML-схемы) здесь честно не обещаем.
 */

function containerXml(rootfile: string, mediaType?: string) {
  const mt = mediaType ? ` media-type="${mediaType}"` : "";
  return `<?xml version="1.0" encoding="UTF-8"?>\n<container><rootfiles><rootfile full-path="${rootfile}"${mt}/></rootfiles></container>`;
}

async function unpack(
  file: File,
  innerExts: string[],
  outExt: string,
  progress: Progress,
): Promise<File[]> {
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(await file.arrayBuffer());
  } catch {
    throw Error("Это не похоже на ZIP-контейнер. Файл повреждён или выбран не тот формат.");
  }
  progress(30);
  const entries = Object.values(zip.files).filter((e) => !e.dir);
  if (!entries.length) throw Error("Контейнер пуст");

  // Сначала пробуем найти главный файл через container.xml.
  let target = entries.find((e) => /container\.xml$/i.test(e.name));
  let chosen: JSZip.JSZipObject | undefined;
  if (target) {
    try {
      const xml = await target.async("string");
      const fullPath = xml.match(/full-path="([^"]+)"/)?.[1];
      if (fullPath) chosen = entries.find((e) => e.name === fullPath);
    } catch {
      // игнорим, ищем по расширению ниже
    }
  }
  if (!chosen) {
    chosen = entries.find((e) =>
      innerExts.some((x) => e.name.toLowerCase().endsWith("." + x)),
    );
  }
  if (!chosen) {
    const names = entries.slice(0, 5).map((e) => e.name).join(", ");
    throw Error(`Внутри не найден файл ${innerExts.join("/").toUpperCase()}. Содержимое: ${names}`);
  }
  const blob = await chosen.async("blob");
  progress(100);
  return [
    new File([blob], `${stem(file)}.${outExt}`, {
      type: outExt === "mscx" ? "text/xml" : "application/vnd.recordare.musicxml+xml",
    }),
  ];
}

async function pack(
  file: File,
  innerName: string,
  container: string,
  outExt: string,
  progress: Progress,
): Promise<File[]> {
  const zip = new JSZip();
  zip.file("META-INF/container.xml", container);
  zip.file(innerName, await file.arrayBuffer());
  progress(40);
  const blob = await zip.generateAsync({ type: "blob", compression: "STORE" });
  progress(100);
  return [
    new File([blob], `${stem(file)}.${outExt}`, {
      type: "application/octet-stream",
    }),
  ];
}

export async function convertNotation(
  file: File,
  to: string,
  progress: Progress,
): Promise<File[]> {
  const from = ext(file);
  const pair = `${from}->${to}`;

  if (pair === "mscz->mscx") return unpack(file, ["mscx"], "mscx", progress);
  if (pair === "mxl->musicxml")
    return unpack(file, ["musicxml", "xml"], "musicxml", progress);

  if (pair === "musicxml->mxl" || pair === "xml->mxl") {
    const text = await file.text();
    if (!/<score-partwise[\s>]|<opus[\s>]/i.test(text))
      throw Error("Похоже, это не MusicXML: не найден тег <score-partwise>.");
    const inner = `${stem(file)}.musicxml`;
    return pack(
      file,
      inner,
      containerXml(inner, "application/vnd.recordare.musicxml+xml"),
      "mxl",
      progress,
    );
  }

  if (pair === "mscx->mscz") {
    const text = await file.text();
    if (!/<museScore[\s>]/i.test(text))
      throw Error("Похоже, это не MuseScore-файл: не найден тег <museScore>.");
    const inner = `${stem(file)}.mscx`;
    return pack(file, inner, containerXml(inner), "mscz", progress);
  }

  throw Error(
    `Конвертация ${from.toUpperCase()} → ${to.toUpperCase()} не поддерживается. Доступно: .mscz ↔ .mscx и .mxl ↔ .musicxml.`,
  );
}
