import { GIFEncoder, quantize, applyPalette } from "gifenc";
import { encode } from "./images";
import { stem, type Settings, type Progress } from "../catalog";

interface LoadedVideo {
  video: HTMLVideoElement;
  url: string;
  duration: number;
}

async function loadVideo(file: File): Promise<LoadedVideo> {
  const url = URL.createObjectURL(file);
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";
  video.src = url;
  try {
    await new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(
        () => reject(Error("Не удалось загрузить видео")),
        20000,
      );
      video.onloadedmetadata = () => {
        window.clearTimeout(timer);
        resolve();
      };
      video.onerror = () => {
        window.clearTimeout(timer);
        reject(
          Error(
            "Браузер не смог открыть это видео. Попробуйте MP4 (H.264) или WebM.",
          ),
        );
      };
    });
  } catch (e) {
    URL.revokeObjectURL(url);
    throw e;
  }
  if (!video.videoWidth || !Number.isFinite(video.duration)) {
    URL.revokeObjectURL(url);
    throw Error("Браузер не смог открыть это видео. Попробуйте MP4 или WebM.");
  }
  return { video, url, duration: video.duration };
}

async function seekTo(video: HTMLVideoElement, time: number) {
  const target = Math.min(Math.max(0, time), Math.max(0, video.duration - 0.05));
  if (Math.abs(video.currentTime - target) < 0.02) return;
  await new Promise<void>((resolve) => {
    const timer = window.setTimeout(done, 4000);
    function done() {
      window.clearTimeout(timer);
      video.removeEventListener("seeked", done);
      resolve();
    }
    video.addEventListener("seeked", done);
    video.currentTime = target;
  });
}

function drawFrame(
  video: HTMLVideoElement,
  width: number,
): HTMLCanvasElement {
  const w = Math.max(2, Math.round(width));
  const h = Math.max(2, Math.round((w * video.videoHeight) / video.videoWidth));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  ctx.drawImage(video, 0, 0, w, h);
  return canvas;
}

/** Видео → GIF: кадры берутся перемоткой, поэтому быстро и без записи в реальном времени. */
export async function videoGif(
  file: File,
  s: Settings,
  progress: Progress,
): Promise<File[]> {
  const { video, url, duration } = await loadVideo(file);
  try {
    const fps = Math.min(30, Math.max(4, s.videoFps || 12));
    const seconds = Math.min(s.videoSeconds || 5, duration);
    const frames = Math.max(1, Math.min(150, Math.round(seconds * fps)));
    const width = s.maxSide > 0
      ? Math.min(s.maxSide, video.videoWidth)
      : Math.min(480, video.videoWidth);
    const gif = GIFEncoder();
    // Если кадров уперлось в потолок (150), равномерно растягиваем шаг
    // по времени и задержку кадра — иначе GIF получится короче выбранной
    // длительности (150/fps вместо запрошенных секунд).
    const step = seconds / frames;
    const delay = Math.max(10, Math.round(step * 1000));
    for (let i = 0; i < frames; i++) {
      await seekTo(video, i * step); // i-й кадр на времени i*step
      const canvas = drawFrame(video, width);
      const ctx = canvas.getContext("2d")!;
      const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const rgba = new Uint8Array(imageData.data);
      const palette = quantize(rgba, 256);
      const index = applyPalette(rgba, palette);
      gif.writeFrame(index, canvas.width, canvas.height, {
        palette,
        delay,
        repeat: 0,
      });
      canvas.width = 0;
      progress(((i + 1) / frames) * 100);
    }
    gif.finish();
    return [
      new File([new Uint8Array(gif.bytes())], `${stem(file)}.gif`, { type: "image/gif" }),
    ];
  } finally {
    video.removeAttribute("src");
    video.load();
    URL.revokeObjectURL(url);
  }
}

/** Один кадр из видео в JPG/PNG. Момент — trimStart (по умолчанию четверть ролика). */
export async function videoFrame(
  file: File,
  to: string,
  s: Settings,
  progress: Progress,
): Promise<File[]> {
  const { video, url, duration } = await loadVideo(file);
  try {
    progress(30);
    const at =
      s.trimStart > 0
        ? Math.min(s.trimStart, Math.max(0, duration - 0.05))
        : Math.min(1, duration * 0.25);
    await seekTo(video, at);
    const width =
      s.maxSide > 0 ? Math.min(s.maxSide, video.videoWidth) : Math.min(1280, video.videoWidth);
    const canvas = drawFrame(video, width);
    try {
      const blob = await encode(canvas, to, s.quality);
      const ext = blob.type.includes("png") ? "png" : to === "png" ? "png" : "jpg";
      progress(100);
      return [new File([blob], `${stem(file)}-frame.${ext}`, { type: blob.type })];
    } finally {
      canvas.width = 0;
    }
  } finally {
    video.removeAttribute("src");
    video.load();
    URL.revokeObjectURL(url);
  }
}
