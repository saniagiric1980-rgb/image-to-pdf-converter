import JSZip from "jszip";
import type { Progress } from "../catalog";
export async function archive(
  files: File[],
  unpack: boolean,
  progress: Progress,
) {
  const zip = new JSZip();
  if (unpack) {
    await zip.loadAsync(await files[0].arrayBuffer());
    const entries = Object.values(zip.files).filter((e) => !e.dir);
    if (!entries.length) throw Error("Архив пуст");
    const results: File[] = [];
    let total = 0;
    for (const [i, e] of entries.entries()) {
      total += (e as any)._data.uncompressedSize;
      if (total > 512 * 1024 * 1024)
        throw Error("Размер распакованных файлов превышает 512 МБ");
      results.push(
        new File([await e.async("blob")], e.name.replace(/[\\/]/g, "_")),
      );
      progress((100 * (i + 1)) / entries.length);
    }
    return results;
  }
  for (const f of files) {
    let name = f.name,
      i = 1;
    while (zip.file(name)) name = `${i++}-${f.name}`;
    zip.file(name, await f.arrayBuffer());
  }
  return [
    new File(
      [
        await zip.generateAsync({ type: "blob", compression: "DEFLATE" }, (m) =>
          progress(m.percent),
        ),
      ],
      "forma-files.zip",
      { type: "application/zip" },
    ),
  ];
}
