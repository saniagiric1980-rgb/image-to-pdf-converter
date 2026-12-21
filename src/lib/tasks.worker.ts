import { archive } from "./archive";
import { tables } from "./tables";
import { editPdf } from "./pages";

self.onmessage = async ({ data: { files, to, range, splitEach } }) => {
  const progress = (n: number) => self.postMessage({ n });
  try {
    const result = await (to === "zip" || to === "unzip"
      ? archive(files, to === "unzip", progress)
      : to === "merge" || to === "split"
        ? editPdf(files, to === "split" ? range : "", progress, !!splitEach)
        : tables(files[0], to));
    self.postMessage({ result });
  } catch (e) {
    self.postMessage({
      error: e instanceof Error ? e.message : String(e),
    });
  }
};
