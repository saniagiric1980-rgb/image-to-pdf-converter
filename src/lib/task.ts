/// <reference types="vite/client" />
import WorkerTask from "./tasks.worker?worker&inline";
import type { Progress } from "../catalog";

export interface TaskOptions {
  range?: string;
  splitEach?: boolean;
}

const TIMEOUT_MS = 5 * 60 * 1000;

export function task<T = File[]>(
  files: File[],
  to: string,
  progress: Progress = () => {},
  opts: TaskOptions = {},
) {
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    const worker = new WorkerTask();
    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      worker.terminate();
      fn();
    };
    const timer = window.setTimeout(() => {
      finish(() =>
        reject(Error("Обработка заняла слишком долго. Попробуйте меньший файл.")),
      );
    }, TIMEOUT_MS);
    worker.onerror = (e) => {
      const msg = (e as ErrorEvent)?.message;
      finish(() =>
        reject(Error(msg || "Не удалось обработать файл")),
      );
    };
    worker.onmessage = ({ data }) => {
      if ("n" in data) return progress(data.n);
      finish(() => {
        if (data.error) reject(Error(String(data.error).replace(/^(Error: )+/, "")));
        else resolve(data.result);
      });
    };
    worker.postMessage({
      files,
      to,
      range: opts.range ?? "",
      splitEach: opts.splitEach ?? false,
    });
  });
}
