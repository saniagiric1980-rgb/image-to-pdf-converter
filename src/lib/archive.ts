import JSZip from "jszip";
import { ext, type Progress } from "../catalog";

const MAX_UNPACKED = 512 * 1024 * 1024;
// Pre-compressed formats don't need DEFLATE again — saves time.
const STORE_EXTS = new Set([
  "jpg", "png", "webp", "gif", "avif", "mp4", "zip", "pdf", "docx",
  "xlsx", "mp3", "wav", "gz",
]);

function safeName(name: string): string {
  // Flat names: no paths — which also guards against Zip Slip.
  const flat = name.replace(/[\\/]+/g, "_").replace(/^_+/, "") || "file";
  return flat;
}

function dedupe(names: Set<string>, name: string): string {
  if (!names.has(name)) {
    names.add(name);
    return name;
  }
  const dot = name.lastIndexOf(".");
  const base = dot > 0 ? name.slice(0, dot) : name;
  const suffix = dot > 0 ? name.slice(dot) : "";
  let i = 2;
  let candidate = `${base} (${i})${suffix}`;
  while (names.has(candidate)) candidate = `${base} (${++i})${suffix}`;
  names.add(candidate);
  return candidate;
}

export async function archive(
  files: File[],
  unpack: boolean,
  progress: Progress,
) {
  const zip = new JSZip();
  if (unpack) {
    if (!files.length) throw Error("No archive file");
    await zip.loadAsync(await files[0].arrayBuffer());
    const entries = Object.values(zip.files).filter((e) => !e.dir);
    if (!entries.length) throw Error("The archive is empty");

    // Pre-check the size from headers — before unpacking.
    let declared = 0;
    for (const e of entries) {
      declared += Number((e as { _data?: { uncompressedSize?: number } })._data?.uncompressedSize ?? 0);
    }
    if (declared > MAX_UNPACKED)
      throw Error("The unpacked files exceed 512 MB");

    const results: File[] = [];
    const used = new Set<string>();
    let total = 0;
    for (const [i, e] of entries.entries()) {
      let blob: Blob;
      try {
        blob = await e.async("blob");
      } catch {
        throw Error(`Corrupted file inside the archive: ${e.name}`);
      }
      total += blob.size;
      if (total > MAX_UNPACKED)
        throw Error("The unpacked files exceed 512 MB");
      results.push(new File([blob], dedupe(used, safeName(e.name))));
      progress(((i + 1) * 100) / entries.length);
    }
    return results;
  }

  if (!files.length) throw Error("No files to archive");
  const used = new Set<string>();
  for (const [i, f] of files.entries()) {
    const name = dedupe(used, f.name);
    const store = STORE_EXTS.has(ext(f));
    zip.file(name, await f.arrayBuffer(), {
      compression: store ? "STORE" : "DEFLATE",
      compressionOptions: { level: 6 },
    });
    progress(((i + 1) / files.length) * 70);
  }
  const blob = await zip.generateAsync(
    { type: "blob", compression: "DEFLATE", compressionOptions: { level: 9 } },
    (m) => progress(70 + m.percent * 0.3),
  );
  return [
    new File([blob], "forma-files.zip", { type: "application/zip" }),
  ];
}
