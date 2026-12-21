import shrink from "browser-image-compression";
import source from "browser-image-compression/dist/browser-image-compression.js?raw";
import type { Progress } from "../catalog";
export async function compress(file: File, q: number, progress: Progress) {
  const libURL = URL.createObjectURL(
    new Blob([source], { type: "text/javascript" }),
  );
  try {
    const blob = await shrink(file, {
      libURL,
      useWebWorker: true,
      initialQuality: q / 100,
      maxSizeMB: (file.size * 0.8) / 1048576,
      maxIteration: 3,
      alwaysKeepResolution: true,
      onProgress: progress,
    });
    return [
      blob.size < file.size
        ? new File([blob], file.name, { type: blob.type })
        : file,
    ];
  } finally {
    URL.revokeObjectURL(libURL);
  }
}
