import shrink from "browser-image-compression";
import source from "browser-image-compression/dist/browser-image-compression.js?raw";
import { extForMime, stem, type Settings, type Progress } from "../catalog";

/**
 * Compression with several attempts: if the requested quality wasn't enough,
 * retry softer (75%, then 60%) and return the smallest result.
 * If the file couldn't be made smaller — return the original.
 */
export async function compress(
  file: File,
  s: Settings,
  progress: Progress,
) {
  const libURL = URL.createObjectURL(
    new Blob([source], { type: "text/javascript" }),
  );
  try {
    const attempts = Array.from(
      new Set([s.quality, Math.min(s.quality, 75), 60].filter((q) => q >= 10)),
    );
    let best: Blob | null = null;
    for (const [i, q] of attempts.entries()) {
      const base = (i / attempts.length) * 100;
      const span = 100 / attempts.length;
      const blob = await shrink(file, {
        libURL,
        useWebWorker: true,
        initialQuality: q / 100,
        maxSizeMB: (file.size * 0.85) / 1048576,
        maxWidthOrHeight: s.maxSide || undefined,
        maxIteration: 4,
        alwaysKeepResolution: !s.maxSide,
        onProgress: (p) => progress(base + (p / 100) * span),
      });
      if (!best || blob.size < best.size) best = blob;
      if (best.size < file.size * 0.6) break; // already shrank nicely
    }
    if (best && best.size < file.size) {
      const realExt = best.type ? extForMime(best.type) : "jpg";
      return [new File([best], `${stem(file)}.${realExt}`, { type: best.type })];
    }
    return [file];
  } finally {
    URL.revokeObjectURL(libURL);
  }
}
