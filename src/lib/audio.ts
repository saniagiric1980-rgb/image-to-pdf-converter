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
  if (!Ctx) throw Error("Your browser does not support audio processing");
  return Ctx;
}

/** Duration cap: longer than this will almost surely OOM the tab. */
const MAX_AUDIO_SECONDS = 20 * 60;

/** Duration from metadata without full decoding (OOM protection). */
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

/** Decodes any audio format the browser supports (MP3, WAV, OGG, M4A, FLAC…). */
export async function decodeAudio(file: File): Promise<AudioBuffer> {
  // Cheap duration check first: decoding an hour-long
  // podcast into memory will definitely crash the tab.
  const duration = await probeDuration(file);
  if (duration !== null && duration > MAX_AUDIO_SECONDS)
    throw Error(
      "This audio file is longer than 20 minutes — the browser can't process it without freezing. Split the file into parts.",
    );
  const Ctx = audioContextClass();
  const ctx = new Ctx();
  try {
    return await ctx.decodeAudioData(await file.arrayBuffer());
  } catch {
    throw Error(
      "The browser couldn't open this audio format. Try MP3 or WAV.",
    );
  } finally {
    ctx.close().catch(() => undefined);
  }
}

export async function audioInfo(file: File): Promise<AudioInfo> {
  // Fast path: duration from metadata, without decoding the whole
  // file (otherwise a long MP3 is decoded twice — here and at conversion).
  // sampleRate/channels are then 0 — the caller simply doesn't show them.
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
 * WSOLA time-stretch: changes tempo without changing pitch.
 * All channels share grain positions (searched on channel 0) so the
 * stereo image stays intact. speed>1 shortens, speed<1 lengthens.
 * Tiny inputs (shorter than two windows) fall back to linear
 * interpolation — inaudible on such fragments.
 */
export function wsola(
  channels: Float32Array<ArrayBuffer>[],
  speed: number,
): Float32Array<ArrayBuffer>[] {
  const srcLen = channels[0]?.length ?? 0;
  if (!srcLen || speed === 1) return channels;
  const outLen = Math.max(1, Math.round(srcLen / speed));
  const stretch = (data: Float32Array) => {
    const out = new Float32Array(outLen);
    for (let i = 0; i < outLen; i++) {
      const p = i * speed;
      const j = Math.floor(p);
      const f = p - j;
      out[i] = (data[j] ?? 0) * (1 - f) + (data[j + 1] ?? 0) * f;
    }
    return out;
  };
  const WIN = 1024;
  const HOP = WIN / 4;
  if (srcLen < WIN * 2) return channels.map(stretch);

  const ref = channels[0];
  const outs = channels.map(() => new Float32Array(outLen + WIN));
  const wsum = new Float32Array(outLen + WIN);
  const winFn = new Float32Array(WIN);
  for (let i = 0; i < WIN; i++)
    winFn[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (WIN - 1));
  const overlap = WIN - HOP;
  const corrLen = Math.min(overlap, 384);
  const searchR = WIN / 6;

  let prevPos = 0;
  for (let outPos = 0, frame = 0; outPos < outLen; outPos += HOP, frame++) {
    let pos = frame === 0 ? 0 : prevPos + Math.round(HOP * speed);
    if (frame > 0 && srcLen > WIN) {
      // Classic WSOLA: near the expected position, pick the grain whose
      // start best correlates with the natural continuation of the
      // previous analysis grain (input[prevPos+HOP ..]).
      const lo = Math.max(prevPos + 1, Math.round(pos - searchR));
      const hi = Math.min(srcLen - WIN, Math.round(pos + searchR));
      const refStart = prevPos + HOP;
      let best = pos;
      let bestScore = -Infinity;
      for (let cand = lo; cand <= hi; cand++) {
        let score = 0;
        for (let i = 0; i < corrLen; i++)
          score += (ref[refStart + i] ?? 0) * (ref[cand + i] ?? 0);
        if (score > bestScore) {
          bestScore = score;
          best = cand;
        }
      }
      pos = best;
    }
    pos = Math.max(0, Math.min(pos, Math.max(0, srcLen - WIN)));
    for (let ch = 0; ch < channels.length; ch++) {
      const inp = channels[ch];
      const out = outs[ch];
      for (let i = 0; i < WIN; i++) {
        const o = outPos + i;
        if (o >= outs[ch].length) break;
        out[o] += (inp[pos + i] ?? 0) * winFn[i];
        if (ch === 0) wsum[o] += winFn[i];
      }
    }
    prevPos = pos;
  }
  return outs.map((out) => {
    const res = out.slice(0, outLen);
    for (let i = 0; i < outLen; i++)
      if (wsum[i] > 1e-4) res[i] /= wsum[i];
    return res;
  });
}

/**
 * Processes audio at 44100 Hz: time trimming and resampling via an
 * OfflineAudioContext, tempo via WSOLA (pitch preserved), then
 * mono downmix and volume on the raw samples.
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
  const segLen = Math.max(1, Math.ceil((end - start) * sampleRate));
  const off = new OfflineAudioContext(buf.numberOfChannels, segLen, sampleRate);
  const src = off.createBufferSource();
  src.buffer = buf;
  src.connect(off.destination);
  src.start(0, start, end - start);
  const trimmed = await off.startRendering();

  let data: Float32Array<ArrayBuffer>[] = [];
  for (let ch = 0; ch < trimmed.numberOfChannels; ch++)
    data.push(Float32Array.from(trimmed.getChannelData(ch)));
  if (speed !== 1) data = wsola(data, speed);
  if (s.mono && data.length > 1) {
    const mono = new Float32Array(data[0].length);
    for (const d of data)
      for (let i = 0; i < mono.length; i++) mono[i] += d[i] / data.length;
    data = [mono];
  }
  const gain = clamp((s.volume || 100) / 100, 0, 3);
  if (gain !== 1)
    for (const d of data)
      for (let i = 0; i < d.length; i++) d[i] *= gain;

  const wrapCtx = new OfflineAudioContext(data.length, data[0].length, sampleRate);
  const rendered = wrapCtx.createBuffer(
    data.length,
    data[0].length,
    sampleRate,
  );
  data.forEach((d, ch) => rendered.copyToChannel(d, ch));
  // Anti-clipping guard: boosting volume (up to 3x) would otherwise slam
  // samples into ±1 with harsh distortion. If the peak exceeds full
  // scale, turn the whole buffer down just enough — quiet material is
  // left untouched, loud peaks keep their relative dynamics.
  let peak = 0;
  for (let ch = 0; ch < rendered.numberOfChannels; ch++) {
    const d = rendered.getChannelData(ch);
    for (let i = 0; i < d.length; i++) {
      const a = Math.abs(d[i]);
      if (a > peak) peak = a;
    }
  }
  if (peak > 0.999) {
    const g = 0.999 / peak;
    for (let ch = 0; ch < rendered.numberOfChannels; ch++) {
      const d = rendered.getChannelData(ch);
      for (let i = 0; i < d.length; i++) d[i] *= g;
    }
  }
  return rendered;
}

function floatToInt16(input: Float32Array, out: Int16Array, offset: number) {
  for (let i = 0; i < input.length; i++) {
    const v = clamp(input[i], -1, 1);
    out[offset + i] = v < 0 ? Math.round(v * 32768) : Math.round(v * 32767);
  }
}

/** PCM16 WAV — a lossless encoder written by hand (20 lines of the standard). */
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

export function encodeMp3(
  buffer: AudioBuffer,
  bitrate: number,
  progress: Progress,
): Blob {
  const channels = buffer.numberOfChannels;
  const encoder = new Mp3Encoder(channels, buffer.sampleRate, bitrate || 192);
  const parts: Uint8Array[] = [];
  const leftAll = buffer.getChannelData(0);
  const rightAll = channels > 1 ? buffer.getChannelData(1) : undefined;
  const CHUNK = 57600; // multiple of the MP3 frame size — no extra copies in the encoder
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
