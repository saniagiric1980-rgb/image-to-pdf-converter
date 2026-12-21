import { image } from "./images";
import { stem } from "../catalog";
import { task } from "./task";
export async function icons(file: File, to: string) {
  if (to === "base64")
    return new Promise<File[]>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () =>
        resolve([
          new File([String(reader.result)], stem(file) + "-base64.txt", {
            type: "text/plain",
          }),
        ]);
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  const files = [];
  for (const side of [16, 32, 180])
    files.push(await image(file, "png", 100, side));
  return [
    new File(await task(files, "zip"), stem(file) + "-favicon.zip", {
      type: "application/zip",
    }),
  ];
}
