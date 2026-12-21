import { Mp3Encoder } from "@breezystack/lamejs";
import { stem, type Settings, type Progress } from "../catalog";

export interface AudioInfo {
  duration: number;
  sampleRate: number;
  channels: number;
}

const clamp = (v: number, min: number, max: number) =>
  Math.min(max, Math.max(min, v));

function audioContextClass(): typeof AudioContext {
  const Ctx =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!Ctx) throw Error("Браузер не поддерживает обработку аудио");
  return Ctx;
}

/** Потолок длительности: дольше — и вкладку почти наверняка «положит» OOM. */
const MAX_AUDIO_SECONDS = 20 * 60;

/** Длительность по метаданным без полного декодирования (для защиты от OOM). */
async function probeDuration(file: File): Promise<number | null> {
  const url = URL.createObjectURL(file);
  const audio = document.createElement("audio");
  audio.preload = "metadata";
  audio.src = url;
  try {
    await new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(
        () => reject(new Error("timeout")),
        10000,
      );
      audio.onloadedmetadata = () => {
        window.clearTimeout(timer);
        resolve();
      };
      audio.onerror = () => {
        window.clearTimeout(timer);
        reject(new Error("error"));
      };
    });
    return Number.isFinite(audio.duration) ? audio.duration : null;
  } catch {
    return null;
  } finally {
    audio.removeAttribute("src");
    audio.load();
    URL.revokeObjectURL(url);
  }
}

/** Декодирует любой аудиоформат, который умеет браузер (MP3, WAV, OGG, M4A, FLAC…). */
export async function decodeAudio(file: File): Promise<AudioBuffer> {
  // Сначала дешёвая проверка длительности: декодирование часового
  // подкаста в память гарантированно уронит вкладку.
  const duration = await probeDuration(file);
  if (duration !== null && duration > MAX_AUDIO_SECONDS)
    throw Error(
      "Аудиофайл длиннее 20 минут — браузер не сможет обработать его без зависания. Разбейте файл на части.",
    );
  const Ctx = audioContextClass();
  const ctx = new Ctx();
  try {
    return await ctx.decodeAudioData(await file.arrayBuffer());
  } catch {
    throw Error(
      "Браузер не смог открыть этот аудиоформат. Попробуйте MP3 или WAV.",
    );
  } finally {
    ctx.close().catch(() => undefined);
  }
}

export async function audioInfo(file: File): Promise<AudioInfo> {
  // Быстрый путь: длительность из метаданных, без декодирования всего
  // файла (иначе длинный MP3 декодируется дважды — тут и при конвертации).
  // sampleRate/channels тогда 0 — вызывающий просто их не показывает.
  const duration = await probeDuration(file);
  if (duration !== null)
    return { duration, sampleRate: 0, channels: 0 };
  const buf = await decodeAudio(file);
  return {
    duration: buf.duration,
    sampleRate: buf.sampleRate,
    channels: buf.numberOfChannels,
  };
}

/**
 * Обрабатывает звук в OfflineAudioContext на 44100 Гц:
 * обрезка по времени, скорость (playbackRate — тон меняется), громкость, моно.
 */
async function renderProcessed(
  buf: AudioBuffer,
  s: Settings,
): Promise<AudioBuffer> {
  const start = clamp(s.trimStart || 0, 0, Math.max(0, buf.duration - 0.05));
  const end =
    s.trimEnd > start ? clamp(s.trimEnd, start + 0.05, buf.duration) : buf.duration;
  const speed = clamp(s.speed || 1, 0.25, 4);
  const sampleRate = 44100;
  const channels = s.mono ? 1 : buf.numberOfChannels;
  const length = Math.max(1, Math.ceil(((end - start) / speed) * sampleRate));
  const off = new OfflineAudioContext(channels, length, sampleRate);
  const src = off.createBufferSource();
  src.buffer = buf;
  src.playbackRate.value = speed;
  const gain = off.createGain();
  gain.gain.value = clamp((s.volume || 100) / 100, 0, 3);
  src.connect(gain);
  gain.connect(off.destination);
  src.start(0, start, end - start);
  return off.startRendering();
}

function floatToInt16(input: Float32Array, out: Int16Array, offset: number) {
  for (let i = 0; i < input.length; i++) {
    const v = clamp(input[i], -1, 1);
    out[offset + i] = v < 0 ? Math.round(v * 32768) : Math.round(v * 32767);
  }
}

/** PCM16 WAV — кодировщик без потерь, пишется руками (20 строк стандарта). */
function encodeWav(buffer: AudioBuffer): Blob {
  const channels = buffer.numberOfChannels;
  const sr = buffer.sampleRate;
  const frames = buffer.length;
  const dataSize = frames * channels * 2;
  const out = new DataView(new ArrayBuffer(44 + dataSize));
  const writeStr = (off: number, str: string) => {
    for (let i = 0; i < str.length; i++) out.setUint8(off + i, str.charCodeAt(i));
  };
  writeStr(0, "RIFF");
  out.setUint32(4, 36 + dataSize, true);
  writeStr(8, "WAVEfmt ");
  out.setUint32(16, 16, true);
  out.setUint16(20, 1, true); // PCM
  out.setUint16(22, channels, true);
  out.setUint32(24, sr, true);
  out.setUint32(28, sr * channels * 2, true);
  out.setUint16(32, channels * 2, true);
  out.setUint16(34, 16, true);
  writeStr(36, "data");
  out.setUint32(40, dataSize, true);

  const channelData: Float32Array[] = [];
  for (let ch = 0; ch < channels; ch++) channelData.push(buffer.getChannelData(ch));
  const shorts = new Int16Array(frames * channels);
  for (let ch = 0; ch < channels; ch++) {
    const tmp = new Int16Array(frames);
    floatToInt16(channelData[ch], tmp, 0);
    for (let i = 0; i < frames; i++) shorts[i * channels + ch] = tmp[i];
  }
  const bytes = new Uint8Array(out.buffer);
  bytes.set(new Uint8Array(shorts.buffer), 44);
  return new Blob([out.buffer], { type: "audio/wav" });
}

function encodeMp3(
  buffer: AudioBuffer,
  bitrate: number,
  progress: Progress,
): Blob {
  const channels = buffer.numberOfChannels;
  const encoder = new Mp3Encoder(channels, buffer.sampleRate, bitrate || 192);
  const parts: Uint8Array[] = [];
  const leftAll = buffer.getChannelData(0);
  const rightAll = channels > 1 ? buffer.getChannelData(1) : undefined;
  const CHUNK = 57600; // кратно размеру фрейма MP3 — без лишних копий в энкодере
  for (let start = 0; start < leftAll.length; start += CHUNK) {
    const end = Math.min(leftAll.length, start + CHUNK);
    const len = end - start;
    const left = new Int16Array(len);
    floatToInt16(leftAll.subarray(start, end), left, 0);
    if (rightAll) {
      const right = new Int16Array(len);
      floatToInt16(rightAll.subarray(start, end), right, 0);
      const data = encoder.encodeBuffer(left, right);
      if (data.length) parts.push(data);
    } else {
      const data = encoder.encodeBuffer(left);
      if (data.length) parts.push(data);
    }
    progress((end / leftAll.length) * 100);
  }
  const tail = encoder.flush();
  if (tail.length) parts.push(tail);
  return new Blob(parts as BlobPart[], { type: "audio/mpeg" });
}

export async function convertAudio(
  file: File,
  to: string,
  s: Settings,
  progress: Progress,
): Promise<File[]> {
  const buf = await decodeAudio(file);
  progress(15);
  const rendered = await renderProcessed(buf, s);
  progress(40);
  const blob =
    to === "wav"
      ? encodeWav(rendered)
      : encodeMp3(rendered, s.bitrate, (n) => progress(40 + n * 0.6));
  progress(100);
  return [
    new File([blob], `${stem(file)}.${to}`, {
      type: to === "wav" ? "audio/wav" : "audio/mpeg",
    }),
  ];
}
