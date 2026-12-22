import { GIFEncoder, quantize, applyPalette } from "gifenc";
import { decodeAudio, encodeMp3 } from "./audio";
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
        () => reject(Error("Couldn't load the video")),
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
            "The browser couldn't open this video. Try MP4 (H.264) or WebM.",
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
    throw Error("The browser couldn't open this video. Try MP4 or WebM.");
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

/** Video → GIF: frames are grabbed by seeking, so it's fast and needs no real-time playback. */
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
    // One global palette for the whole GIF: quantizing every frame
    // separately makes colors flicker/pulse between frames. Sample a
    // few frames spread over the clip, quantize their pixels once,
    // and reuse that palette everywhere.
    const sampled: number[] = [];
    for (const f of [0.05, 0.3, 0.55, 0.8, 0.97]) {
      await seekTo(video, f * seconds);
      const c = drawFrame(video, width);
      const d = c.getContext("2d")!.getImageData(0, 0, c.width, c.height).data;
      const px = c.width * c.height;
      const stride = Math.max(1, Math.floor(px / 20000));
      for (let p = 0; p < px; p += stride)
        sampled.push(d[p * 4], d[p * 4 + 1], d[p * 4 + 2], 255);
      c.width = 0;
    }
    const palette = quantize(new Uint8Array(sampled), 256);
    // If frames hit the cap (150), evenly stretch the time step
    // and frame delay — otherwise the GIF would be shorter than the chosen
    // duration (150/fps instead of the requested seconds).
    const step = seconds / frames;
    const delay = Math.max(10, Math.round(step * 1000));
    for (let i = 0; i < frames; i++) {
      await seekTo(video, i * step); // frame i at time i*step
      const canvas = drawFrame(video, width);
      const ctx = canvas.getContext("2d")!;
      const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const rgba = new Uint8Array(imageData.data);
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

/** A single frame from video to JPG/PNG. Moment — trimStart (a quarter of the clip by default). */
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

/**
 * Video → MP3 audio. Fast path: decodeAudioData opens MP4/MOV
 * containers in some browsers (Safari). Fallback: play the clip and
 * record its soundtrack in real time (captureStream + MediaRecorder),
 * then decode and encode to MP3 — this works in Chrome/Firefox but
 * takes as long as the video itself.
 */
export async function videoToMp3(
  file: File,
  s: Settings,
  progress: Progress,
): Promise<File[]> {
  try {
    const buf = await decodeAudio(file);
    progress(30);
    const blob = encodeMp3(buf, s.bitrate, (n) => progress(30 + n * 0.7));
    progress(100);
    return [new File([blob], `${stem(file)}.mp3`, { type: "audio/mpeg" })];
  } catch {
    // Container not decodable directly — record in real time below.
  }

  const { video, url, duration } = await loadVideo(file);
  let stream: MediaStream | undefined;
  try {
    if (duration > 20 * 60)
      throw Error(
        "This video is longer than 20 minutes — extracting its audio in real time would take too long. Split the file into parts.",
      );
    const v = video as HTMLVideoElement & {
      captureStream?: () => MediaStream;
    };
    if (typeof v.captureStream !== "function")
      throw Error(
        "Your browser can't capture audio from video. Try an MP4 file in Chrome, Edge or Safari.",
      );
    stream = v.captureStream();
    if (!stream.getAudioTracks().length)
      throw Error("No audio track found in this video.");
    const mime = [
      "audio/webm;codecs=opus",
      "audio/webm",
      "audio/mp4",
      "audio/ogg;codecs=opus",
    ].find((m) => MediaRecorder.isTypeSupported(m));
    const recorder = new MediaRecorder(
      stream,
      mime ? { mimeType: mime, audioBitsPerSecond: 192_000 } : undefined,
    );
    const chunks: Blob[] = [];
    recorder.ondataavailable = (e) => {
      if (e.data.size) chunks.push(e.data);
    };
    const onTime = () =>
      progress(Math.min(60, (video.currentTime / Math.max(1, duration)) * 60));
    video.addEventListener("timeupdate", onTime);
    try {
      recorder.start(250);
      video.currentTime = 0;
      await video.play();
      await new Promise<void>((resolve) => {
        const done = () => resolve();
        video.addEventListener("ended", done, { once: true });
        video.addEventListener("error", done, { once: true });
        window.setTimeout(done, (duration + 15) * 1000);
      });
      if (recorder.state !== "inactive") recorder.stop();
    } finally {
      video.removeEventListener("timeupdate", onTime);
      video.pause();
    }
    const recorded = await new Promise<Blob>((resolve, reject) => {
      recorder.onstop = () =>
        chunks.length
          ? resolve(
              new Blob(chunks, { type: recorder.mimeType || "audio/webm" }),
            )
          : reject(Error("Couldn't record the audio track."));
    });
    const buf = await decodeAudio(
      new File([recorded], "soundtrack.webm", { type: recorded.type }),
    );
    // A silent capture (muted element in some browsers) must not
    // silently produce a silent MP3.
    const ch = buf.getChannelData(0);
    let peak = 0;
    for (let i = 0; i < ch.length; i += 97) {
      const a = Math.abs(ch[i]);
      if (a > peak) peak = a;
      if (peak > 0.001) break;
    }
    if (peak <= 0.001)
      throw Error(
        "The captured audio is silent — this browser didn't give access to the soundtrack. Try Chrome, Edge or Safari.",
      );
    progress(65);
    const blob = encodeMp3(buf, s.bitrate, (n) => progress(65 + n * 0.35));
    progress(100);
    return [new File([blob], `${stem(file)}.mp3`, { type: "audio/mpeg" })];
  } finally {
    stream?.getTracks().forEach((t) => t.stop());
    video.removeAttribute("src");
    video.load();
    URL.revokeObjectURL(url);
  }
}
