/// <reference types="vite/client" />
import WorkerTask from "./tasks.worker?worker&inline";
import type { Progress } from "../catalog";
export function task<T = File[]>(
  files: File[],
  to: string,
  progress: Progress = () => {},
  range = "",
) {
  return new Promise<T>((resolve, reject) => {
    const worker = new WorkerTask();
    worker.onerror = () => {
      worker.terminate();
      reject(Error("Не удалось обработать файл"));
    };
    worker.onmessage = ({ data }) => {
      if ("n" in data) return progress(data.n);
      worker.terminate();
      if (data.error) reject(Error(data.error));
      else resolve(data.result);
    };
    worker.postMessage({ files, to, range });
  });
}
