import { ext, stem, type Progress, type Settings } from "../catalog";
import { renderToCanvas } from "./images";
import { render } from "./render";
import {
  containerXml,
  musicxmlToMscx,
  packText,
} from "./notation";

/**
 * Basic optical music recognition (OMR): sheet-music pages given as
 * images (PNG/JPG/…) or PDF are analyzed locally and turned into a
 * MusicXML score (then optionally packed into .mscz/.mxl).
 *
 * Pipeline per page: binarize (Otsu) → find 5-line staves by row
 * projection → remove staff lines → detect barlines and remove them →
 * remove stems (long vertical runs) → remove short horizontal strokes
 * (ledger lines, keeping beams) → connected components on what is left
 * gives noteheads, beams and dots → pitches from vertical position
 * (treble clef for the top staff of a system, bass for the second),
 * durations from filled/hollow heads + stems + beams.
 *
 * Key signatures are detected from glyph positions (validated against
 * the standard sharp/flat placement patterns) and explicit
 * accidental glyphs before noteheads are classified sharp/flat/natural
 * — both still basic. Honest limits: one melodic line per staff
 * (chords sharing a stem are kept), complex engraving/photos may
 * misread.
 * Clean black-on-white exports and scans recognize best.
 */

export const OMR_EXTS = ["pdf", "png", "jpg", "webp", "gif", "bmp", "avif", "svg", "heic", "heif"];
export const NOTATION_OUTPUTS = ["mscz", "mscx", "mxl", "musicxml"];

const TYPE_QUARTERS: Record<string, number> = {
  whole: 4, half: 2, quarter: 1, eighth: 0.5, "16th": 0.25,
};

interface ONote {
  step: string;
  octave: number;
  alter?: number;
  accidental?: string; // explicit glyph: sharp | flat | natural
  tieStart?: boolean;
  dynamics?: string[];
  articulations?: string[];
  slurStart?: boolean;
  slurStop?: boolean;
  tieStop?: boolean;
}
interface OEvent {
  rest: boolean;
  notes: ONote[];
  type: string;
  dots: number;
  quarters: number;
  measureRest?: boolean;
  level?: number; // beam/flag level (1 = eighth, 2 = 16th)
  timeModification?: { actual: number; normal: number };
}

interface OStaff {
  clef: "G" | "F";
  keyFifths?: number;
  timeSig?: { beats: number; beatType: number };
  measures: OEvent[][];
  repeatStarts?: number[]; // local measure indices with a forward repeat
  repeatEnds?: number[]; // local measure indices with a backward repeat
}

// Standard key-signature glyph positions as diatonic offsets from the
// bottom staff line (order of sharps/flats as they are added).
const TREBLE_SHARPS = [8, 5, 9, 6, 3, 7, 4];
const TREBLE_FLATS = [4, 7, 3, 6, 2, 5, 1];
const BASS_SHARPS = [6, 3, 7, 4, 1, 5, 2];
const BASS_FLATS = [2, 5, 1, 4, 0, 3, -1];
const SHARP_STEPS = ["F", "C", "G", "D", "A", "E", "B"];
const FLAT_STEPS = ["B", "E", "A", "D", "G", "C", "F"];

/** Alter implied by the key signature for a step letter. */
function keyAlterFor(step: string, fifths: number): number {
  if (!fifths) return 0;
  if (fifths > 0) return SHARP_STEPS.slice(0, fifths).includes(step) ? 1 : 0;
  return FLAT_STEPS.slice(0, -fifths).includes(step) ? -1 : 0;
}

interface Comp {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  count: number;
  cx: number;
  cy: number;
}

interface StaffGeom {
  top: number;
  spacing: number;
  bottom: number;
  lines: { cy: number; th: number }[];
}

const NO_STAFF_ERROR =
  "No staff lines found. Upload a clear image or PDF of sheet music (black notation on white paper) — for PDF, try 300 DPI resolution.";

function wholeRest(quarters = 4): OEvent {
  return { rest: true, notes: [], type: "whole", dots: 0, quarters, measureRest: true };
}

/** Otsu threshold over a grayscale buffer. */
function otsu(gray: Uint8Array): number {
  const hist = new Uint32Array(256);
  for (const v of gray) hist[v]++;
  const total = gray.length;
  let sum = 0;
  for (let i = 0; i < 256; i++) sum += i * hist[i];
  let sumB = 0;
  let wB = 0;
  let best = -1;
  let threshold = 128;
  for (let i = 0; i < 256; i++) {
    wB += hist[i];
    if (!wB) continue;
    const wF = total - wB;
    if (!wF) break;
    sumB += i * hist[i];
    const mB = sumB / wB;
    const mF = (sum - sumB) / wF;
    const between = wB * wF * (mB - mF) * (mB - mF);
    if (between > best) {
      best = between;
      threshold = i;
    }
  }
  return threshold;
}

/** Connected components of a binary mask; also returns per-pixel labels. */
function componentsOf(mask: Uint8Array, W: number, H: number) {
  const label = new Int32Array(W * H).fill(-1);
  const comps: Comp[] = [];
  const stack: number[] = [];
  for (let start = 0; start < W * H; start++) {
    if (!mask[start] || label[start] !== -1) continue;
    const id = comps.length;
    let count = 0;
    let sumX = 0;
    let sumY = 0;
    let minX = W;
    let maxX = 0;
    let minY = H;
    let maxY = 0;
    stack.length = 0;
    stack.push(start);
    label[start] = id;
    while (stack.length) {
      const idx = stack.pop()!;
      count++;
      const x = idx % W;
      const y = (idx / W) | 0;
      sumX += x;
      sumY += y;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      if (x > 0 && mask[idx - 1] && label[idx - 1] === -1) { label[idx - 1] = id; stack.push(idx - 1); }
      if (x < W - 1 && mask[idx + 1] && label[idx + 1] === -1) { label[idx + 1] = id; stack.push(idx + 1); }
      if (y > 0 && mask[idx - W] && label[idx - W] === -1) { label[idx - W] = id; stack.push(idx - W); }
      if (y < H - 1 && mask[idx + W] && label[idx + W] === -1) { label[idx + W] = id; stack.push(idx + W); }
    }
    comps.push({ minX, maxX, minY, maxY, count, cx: sumX / count, cy: sumY / count });
  }
  return { comps, label };
}

const wOf = (c: Comp) => c.maxX - c.minX + 1;
const hOf = (c: Comp) => c.maxY - c.minY + 1;

function analyzePage(img: ImageData): OStaff[][] {
  const W = img.width;
  const H = img.height;
  const px = img.data;

  // Grayscale + binarize (transparent pixels count as white paper).
  const gray = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) {
    const o = i * 4;
    gray[i] =
      px[o + 3] < 128
        ? 255
        : Math.round(px[o] * 0.299 + px[o + 1] * 0.587 + px[o + 2] * 0.114);
  }
  const t = otsu(gray);
  const bin = new Uint8Array(W * H); // 1 = black ink
  for (let i = 0; i < gray.length; i++) bin[i] = gray[i] <= t ? 1 : 0;

  // Inverted scans (white on black) — flip so ink is black.
  const cornerBlack = (x0: number, y0: number) => {
    let black = 0;
    let all = 0;
    for (let y = y0; y < y0 + 4 && y < H; y++)
      for (let x = x0; x < x0 + 4 && x < W; x++) {
        all++;
        if (bin[y * W + x]) black++;
      }
    return all ? black / all : 0;
  };
  if (
    (cornerBlack(0, 0) + cornerBlack(W - 4, 0) + cornerBlack(0, H - 4) + cornerBlack(W - 4, H - 4)) / 4 > 0.5
  )
    for (let i = 0; i < bin.length; i++) bin[i] = bin[i] ? 0 : 1;

  // --- Staff detection by row projection ---
  const rowCount = new Uint32Array(H);
  for (let y = 0; y < H; y++) {
    let c = 0;
    const row = y * W;
    for (let x = 0; x < W; x++) c += bin[row + x];
    rowCount[y] = c;
  }
  const lineMin = W * 0.35;
  const bands: { cy: number; th: number }[] = [];
  for (let y = 0; y < H; ) {
    if (rowCount[y] < lineMin) {
      y++;
      continue;
    }
    let last = y;
    while (last + 1 < H && rowCount[last + 1] >= lineMin) last++;
    bands.push({ cy: (y + last) / 2, th: last - y + 1 });
    y = last + 1;
  }

  const staves: StaffGeom[] = [];
  for (let i = 0; i + 4 < bands.length; ) {
    const gaps = [1, 2, 3, 4].map((k) => bands[i + k].cy - bands[i + k - 1].cy);
    const base = gaps[0];
    const ok = base >= 3 && gaps.every((g) => g > base * 0.6 && g < base * 1.55);
    if (ok) {
      const lines = bands.slice(i, i + 5);
      staves.push({
        top: lines[0].cy,
        spacing: (lines[4].cy - lines[0].cy) / 4,
        bottom: lines[4].cy,
        lines,
      });
      i += 5;
    } else {
      i++;
    }
  }
  if (!staves.length) throw Error(NO_STAFF_ERROR);
  const sMed = staves.map((s) => s.spacing).sort((a, b) => a - b)[Math.floor(staves.length / 2)] || 10;

  // --- Remove staff lines (keep pixels with ink directly above/below the band) ---
  const clean = Uint8Array.from(bin);
  for (const st of staves) {
    for (const line of st.lines) {
      const top = Math.max(0, Math.round(line.cy - line.th / 2));
      const bot = Math.min(H - 1, top + line.th - 1);
      for (let x = 0; x < W; x++) {
        const above = top > 0 && bin[(top - 1) * W + x];
        const below = bot < H - 1 && bin[(bot + 1) * W + x];
        if (above || below) continue;
        for (let y = top; y <= bot; y++) clean[y * W + x] = 0;
      }
    }
  }

  const nearestStaff = (cy: number): number => {
    let best = 0;
    let bestD = Infinity;
    staves.forEach((st, si) => {
      const d = cy < st.top ? st.top - cy : cy > st.bottom ? cy - st.bottom : 0;
      if (d < bestD) {
        bestD = d;
        best = si;
      }
    });
    return best;
  };

  // --- Barlines: standalone verticals spanning (almost) the whole staff ---
  const cleanLab = componentsOf(clean, W, H);
  const barlineIds = new Set<number>();
  const barlineXByStaff = new Map<number, number[]>();
  cleanLab.comps.forEach((c, id) => {
    const si = nearestStaff(c.cy);
    const st = staves[si];
    const s = st.spacing;
    if (
      hOf(c) >= 3.2 * s &&
      wOf(c) <= 0.55 * s &&
      c.minY <= st.top + 0.7 * s &&
      c.maxY >= st.bottom - 0.7 * s
    ) {
      barlineIds.add(id);
      const arr = barlineXByStaff.get(si) || [];
      arr.push(c.cx);
      barlineXByStaff.set(si, arr);
    }
  });
  for (const arr of barlineXByStaff.values()) arr.sort((a, b) => a - b);
  // A repeat/final sign is a thin+thick bar pair a few px apart;
  // collapse each cluster into one measure boundary.
  for (const [si, arr] of barlineXByStaff) {
    const s = staves[si].spacing;
    const out: number[] = [];
    for (const x of arr) {
      const last = out[out.length - 1];
      if (last !== undefined && x - last < 2.6 * s)
        out[out.length - 1] = (last + x) / 2;
      else out.push(x);
    }
    barlineXByStaff.set(si, out);
  }

  // --- Stems: long vertical runs in thin columns ---
  const stemMask = new Uint8Array(W * H);
  const stemMinLen = 2.2 * sMed;
  for (let x = 0; x < W; x++) {
    let y = 0;
    while (y < H) {
      if (!clean[y * W + x]) {
        y++;
        continue;
      }
      let last = y;
      while (last + 1 < H && clean[(last + 1) * W + x]) last++;
      const len = last - y + 1;
      if (len >= stemMinLen) {
        // Width of the structure along the run — a stem is thin at
        // most rows, but the run also crosses the notehead, ledger
        // lines and possibly a beam, which inflate some rows. Take a
        // low quantile of several samples instead of the middle row.
        const widths: number[] = [];
        for (let k = 0; k < 9; k++) {
          const yy = y + Math.floor(len * (0.06 + 0.11 * k));
          let wdt = 1;
          for (let xx = x - 1; xx >= 0 && clean[yy * W + xx]; xx--) wdt++;
          for (let xx = x + 1; xx < W && clean[yy * W + xx]; xx++) wdt++;
          widths.push(wdt);
        }
        widths.sort((m, n) => m - n);
        if (widths[2] <= 0.6 * sMed + 1.5 || widths[0] <= 0.5 * sMed + 1)
          for (let yy = y; yy <= last; yy++) stemMask[yy * W + x] = 1;
      }
      y = last + 1;
    }
  }
  const stemComps = componentsOf(stemMask, W, H).comps;

  // Ink without stems and barlines.
  const ink0 = Uint8Array.from(clean);
  for (let i = 0; i < W * H; i++)
    if (stemMask[i] || barlineIds.has(cleanLab.label[i])) ink0[i] = 0;

  // Beams first-pass (needed to protect them from ledger-line removal).
  const ink0Lab = componentsOf(ink0, W, H);
  const beams = ink0Lab.comps.filter((c) => {
    const si = nearestStaff(c.cy);
    const s = staves[si].spacing;
    return wOf(c) >= 1.7 * s && hOf(c) >= 0.18 * s && hOf(c) <= 0.85 * s && c.count / (wOf(c) * hOf(c)) > 0.5;
  });
  const beamBoxes = beams.map((b) => ({
    minX: b.minX - 2, maxX: b.maxX + 2, minY: b.minY - 2, maxY: b.maxY + 2,
  }));

  // --- Remove short horizontal strokes (ledger lines) ---
  // A stroke = run of 1.1s..3.2s, thickness ≤ 0.4s, not overlapping a beam.
  // Pixels are kept where ink sits directly above/below the stroke band
  // (the same trick as for staff lines) so noteheads are not sliced.
  const ink = Uint8Array.from(ink0);
  {
    interface Band { minY: number; maxY: number; runs: { y: number; x0: number; x1: number }[] }
    const bandsH: Band[] = [];
    for (let y = 0; y < H; y++) {
      let x = 0;
      while (x < W) {
        if (!ink0[y * W + x]) { x++; continue; }
        let last = x;
        while (last + 1 < W && ink0[y * W + last + 1]) last++;
        const len = last - x + 1;
        if (len >= 1.1 * sMed && len <= 3.2 * sMed) {
          let band = bandsH[bandsH.length - 1];
          if (
            !band || y - band.maxY > 1 ||
            x > band.runs[band.runs.length - 1].x1 + 2 ||
            last < band.runs[band.runs.length - 1].x0 - 2
          ) {
            band = { minY: y, maxY: y, runs: [] };
            bandsH.push(band);
          }
          band.maxY = y;
          band.runs.push({ y, x0: x, x1: last });
        }
        x = last + 1;
      }
    }
    for (const band of bandsH) {
      const th = band.maxY - band.minY + 1;
      if (th > 0.45 * sMed) continue;
      const bx0 = Math.min(...band.runs.map((r) => r.x0));
      const bx1 = Math.max(...band.runs.map((r) => r.x1));
      if (beamBoxes.some((b) => bx0 <= b.maxX && bx1 >= b.minX && band.minY <= b.maxY && band.maxY >= b.minY)) continue;
      for (const r of band.runs) {
        for (let x = r.x0; x <= r.x1; x++) {
          const above = band.minY > 0 && ink0[(band.minY - 1) * W + x];
          const below = band.maxY < H - 1 && ink0[(band.maxY + 1) * W + x];
          if (!above && !below) ink[r.y * W + x] = 0;
        }
      }
    }
  }

  const inkLab = componentsOf(ink, W, H);
  const headsAll = inkLab.comps;

  // Glyph layer for accidentals and key signatures: clean ink minus
  // barlines, but BEFORE stem removal — sharp signs have stem-like
  // vertical strokes that stem removal would erase.
  const glyphInk = Uint8Array.from(clean);
  for (let i = 0; i < glyphInk.length; i++)
    if (barlineIds.has(cleanLab.label[i])) glyphInk[i] = 0;
  const glyphLab = componentsOf(glyphInk, W, H);

  // Classify a sharp/flat/natural glyph by ink distribution in its box:
  // flat = ink concentrated in the left stem + lower bulb; natural =
  // diagonal emphasis (top-left + bottom-right); sharp = two columns
  // with a dense middle band (the slanted bars). Conservative: returns
  // null when unsure, and the note then falls back to key-implied alter.
  const classifyAccidental = (
    c: Comp,
  ): { name: string; alter: number } | null => {
    const midX = (c.minX + c.maxX) / 2;
    const midY = (c.minY + c.maxY) / 2;
    const band0 = c.minY + (c.maxY - c.minY) * 0.38;
    const band1 = c.minY + (c.maxY - c.minY) * 0.62;
    let tl = 0, tr = 0, bl = 0, br = 0, mid = 0, total = 0;
    for (let y = c.minY; y <= c.maxY; y++)
      for (let x = c.minX; x <= c.maxX; x++) {
        if (!glyphInk[y * W + x]) continue;
        total++;
        if (y >= band0 && y <= band1) mid++;
        if (y < midY) { if (x < midX) tl++; else tr++; }
        else { if (x < midX) bl++; else br++; }
      }
    if (!total) return null;
    const left = tl + bl;
    const right = tr + br;
    const top = tl + tr;
    const bottom = bl + br;
    const colRatio = Math.min(left, right) / Math.max(1, Math.max(left, right));
    if (left > right * 1.6 && bottom >= top * 0.95)
      return { name: "flat", alter: -1 };
    if ((tl + br) > (tr + bl) * 1.3 && colRatio > 0.5)
      return { name: "natural", alter: 0 };
    if (colRatio > 0.45 && mid / total > 0.26)
      return { name: "sharp", alter: 1 };
    return null;
  };

  // Classify a time-signature digit (2/3/4/6/8/9) from holes and ink
  // distribution. Conservative: null when unsure (caller falls back
  // to 4/4). "4" may be open (no hole, empty bottom-left) or closed
  // (small centered triangular hole) depending on the font.
  const classifyDigit = (c: Comp): number | null => {
    const x0 = c.minX - 1, x1 = c.maxX + 1, y0 = c.minY - 1, y1 = c.maxY + 1;
    const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
    const isInk = (x: number, y: number) =>
      x >= 0 && y >= 0 && x < W && y < H && glyphInk[y * W + x] === 1;
    const seen = new Uint8Array(bw * bh);
    const stack: number[] = [];
    for (let x = 0; x < bw; x++) stack.push(x, (bh - 1) * bw + x);
    for (let y = 0; y < bh; y++) stack.push(y * bw, y * bw + bw - 1);
    while (stack.length) {
      const i = stack.pop()!;
      if (seen[i]) continue;
      if (isInk(x0 + (i % bw), y0 + Math.floor(i / bw))) continue;
      seen[i] = 1;
      const ix = i % bw, iy = Math.floor(i / bw);
      if (ix > 0) stack.push(i - 1);
      if (ix < bw - 1) stack.push(i + 1);
      if (iy > 0) stack.push(i - bw);
      if (iy < bh - 1) stack.push(i + bw);
    }
    let holes = 0, holeArea = 0, holeSumY = 0;
    const holeSeen = new Uint8Array(bw * bh);
    for (let i = 0; i < bw * bh; i++) {
      if (seen[i] || holeSeen[i]) continue;
      if (isInk(x0 + (i % bw), y0 + Math.floor(i / bw))) { holeSeen[i] = 1; continue; }
      let area = 0, sumY = 0;
      const st2 = [i];
      holeSeen[i] = 1;
      while (st2.length) {
        const j = st2.pop()!;
        area++;
        sumY += y0 + Math.floor(j / bw);
        const jx = j % bw, jy = Math.floor(j / bw);
        const nb = [jx > 0 ? j - 1 : -1, jx < bw - 1 ? j + 1 : -1, jy > 0 ? j - bw : -1, jy < bh - 1 ? j + bw : -1];
        for (const n of nb) {
          if (n < 0 || seen[n] || holeSeen[n]) continue;
          holeSeen[n] = 1;
          if (!isInk(x0 + (n % bw), y0 + Math.floor(n / bw))) st2.push(n);
        }
      }
      if (area >= 3) { holes++; holeArea += area; holeSumY += sumY; }
    }
    const midX = (c.minX + c.maxX) / 2, midY = (c.minY + c.maxY) / 2;
    const hh = Math.max(1, c.maxY - c.minY);
    let TL = 0, BL = 0, BR = 0, midL = 0, midR = 0, tot = 0;
    for (let y = c.minY; y <= c.maxY; y++)
      for (let x = c.minX; x <= c.maxX; x++) {
        if (!isInk(x, y)) continue;
        tot++;
        if (y >= midY) { if (x < midX) BL++; else BR++; }
        else if (x < midX) TL++;
        const fr = (y - c.minY) / hh;
        if (fr >= 0.38 && fr <= 0.62) { if (x < midX) midL++; else midR++; }
      }
    if (!tot) return null;
    const boxArea = wOf(c) * hOf(c);
    if (holes >= 2) return 8;
    if (holes === 1) {
      const off = (holeSumY / Math.max(1, holeArea) - midY) / hh;
      if (holeArea / boxArea < 0.045) return 4;
      if (off < -0.08) return 9;
      if (off > 0.08) return 6;
      return 4;
    }
    if (BL / tot < 0.12 && BR / tot > 0.24) return 4;
    const midLfrac = midL + midR ? midL / (midL + midR) : 0.5;
    return midLfrac < 0.25 ? 2 : 3;
  };

  // Group staves into systems: next staff joins if close below previous.
  const systemsIdx: number[][] = [];
  staves.forEach((st, si) => {
    const cur = systemsIdx[systemsIdx.length - 1];
    if (cur && st.top - staves[cur[cur.length - 1]].bottom < 8 * st.spacing)
      cur.push(si);
    else systemsIdx.push([si]);
  });

  // Dynamics letters (p/m/f/s/z) classified by shape: holes,
  // aspect, stem/corner ink. Only clusters spelling a known
  // dynamic are accepted by the caller.
  const classifyDynLetter = (c: Comp): string | null => {
    const id = glyphLab.comps.indexOf(c);
    if (id < 0) return null;
    const isInk = (x: number, y: number) =>
      x >= 0 && y >= 0 && x < W && y < H && glyphLab.label[y * W + x] === id;
    const dw = wOf(c);
    const dh = hOf(c);
    if (!dw || !dh) return null;
    const aspect = dw / dh;
    const x0 = c.minX - 1;
    const y0 = c.minY - 1;
    const bw = c.maxX + 2 - x0;
    const bh = c.maxY + 2 - y0;
    const seen = new Uint8Array(bw * bh);
    const stack: number[] = [];
    for (let x = 0; x < bw; x++) stack.push(x, (bh - 1) * bw + x);
    for (let y = 0; y < bh; y++) stack.push(y * bw, y * bw + bw - 1);
    while (stack.length) {
      const i = stack.pop()!;
      if (seen[i]) continue;
      const px = x0 + (i % bw);
      const py = y0 + Math.floor(i / bw);
      if (px >= 0 && py >= 0 && px < W && py < H && isInk(px, py)) continue;
      seen[i] = 1;
      const ix = i % bw;
      const iy = Math.floor(i / bw);
      if (ix > 0) stack.push(i - 1);
      if (ix < bw - 1) stack.push(i + 1);
      if (iy > 0) stack.push(i - bw);
      if (iy < bh - 1) stack.push(i + bw);
    }
    let holes = 0;
    let holeSumY = 0;
    let holeArea = 0;
    const hSeen = new Uint8Array(bw * bh);
    for (let i = 0; i < bw * bh; i++) {
      if (seen[i] || hSeen[i]) continue;
      const px = x0 + (i % bw);
      const py = y0 + Math.floor(i / bw);
      if (px >= 0 && py >= 0 && px < W && py < H && isInk(px, py)) {
        hSeen[i] = 1;
        continue;
      }
      let area = 0;
      let sumY = 0;
      const st2 = [i];
      hSeen[i] = 1;
      while (st2.length) {
        const j = st2.pop()!;
        area++;
        sumY += y0 + Math.floor(j / bw);
        const jx = j % bw;
        const jy = Math.floor(j / bw);
        const nb = [
          jx > 0 ? j - 1 : -1,
          jx < bw - 1 ? j + 1 : -1,
          jy > 0 ? j - bw : -1,
          jy < bh - 1 ? j + bw : -1,
        ];
        for (const n of nb) {
          if (n < 0 || seen[n] || hSeen[n]) continue;
          hSeen[n] = 1;
          if (!isInk(x0 + (n % bw), y0 + Math.floor(n / bw))) st2.push(n);
        }
      }
      if (area >= 3) {
        holes++;
        holeArea += area;
        holeSumY += sumY;
      }
    }
    const holeYrel = holes
      ? (holeSumY / Math.max(1, holeArea) - c.minY) / dh
      : 0;
    const band = (
      yf0: number,
      yf1: number,
      xf0: number,
      xf1: number,
    ): number => {
      let ink = 0;
      let tot = 0;
      const yy0 = c.minY + Math.floor(yf0 * dh);
      const yy1 = c.minY + Math.floor(yf1 * dh);
      const xx0 = c.minX + Math.floor(xf0 * dw);
      const xx1 = c.minX + Math.floor(xf1 * dw);
      for (let y = yy0; y <= yy1; y++)
        for (let x = xx0; x <= xx1; x++) {
          tot++;
          if (isInk(x, y)) ink++;
        }
      return tot ? ink / tot : 0;
    };
    if (aspect >= 1.12) return holes === 0 ? "m" : null;
    // p: one bowl hole in the upper part, empty lower-right
    if (holes === 1 && holeYrel < 0.62 && band(0.7, 1, 0.55, 1) < 0.35)
      return "p";
    if (holes > 0) return null;
    // z: solid top and bottom bars (s curves away at the corners)
    if (
      band(0, 0.12, 0, 1) + band(0.88, 1, 0, 1) > 1.22 &&
      band(0, 0.16, 0, 0.34) > 0.4 &&
      band(0.84, 1, 0.66, 1) > 0.35
    )
      return "z";
    // f comes back as provisional "s" here; pass 2 reclassifies by
    // height (ascender above the x-height line).
    return "s";
  };

  const STEPS = ["C", "D", "E", "F", "G", "A", "B"];
  let scoreTimeSig: { beats: number; beatType: number } | null = null;
  const systemsOut: OStaff[][] = systemsIdx.map((sys) =>
    sys.map((siGlobal, staffPos) => {
      const st = staves[siGlobal];
      const s = st.spacing;
      const barlines = barlineXByStaff.get(siGlobal) || [];

      const mine = headsAll.filter((c) => nearestStaff(c.cy) === siGlobal);
      const myStems = stemComps.filter((c) => nearestStaff(c.cy) === siGlobal);
      const myBeams = beams.filter((c) => nearestStaff(c.cy) === siGlobal);

      // Heads inside a tall narrow glyph-layer component at the very
      // left of the staff (a clef) are clef fragments, not notes.
      const staffGlyphsAll = glyphLab.comps.filter(
        (c) => nearestStaff(c.cy) === siGlobal,
      );
      const minGlyphX = staffGlyphsAll.length
        ? Math.min(...staffGlyphsAll.map((c) => c.minX))
        : W;
      const clefBoxes = staffGlyphsAll.filter(
        (c) => hOf(c) > 3.2 * s && wOf(c) < 3.2 * s && c.minX <= minGlyphX + 1.2 * s,
      );
      const inClef = (c: Comp) =>
        clefBoxes.some(
          (b) => c.cx >= b.minX && c.cx <= b.maxX && c.cy >= b.minY && c.cy <= b.maxY,
        );
      // Dynamics letter clusters below the staff (validated words
      // only): their letter fragments must not become noteheads.
      const dynClusters: { word: string; cx: number; boxes: Comp[] }[] = [];
      {
        const cand = glyphLab.comps.filter((c) => {
          if (nearestStaff(c.cy) !== siGlobal) return false;
          const dw = wOf(c);
          const dh = hOf(c);
          return (
            dw >= 0.25 * s &&
            dw <= 2.4 * s &&
            dh >= 0.5 * s &&
            dh <= 3.2 * s &&
            c.minY > st.bottom + 0.3 * s &&
            c.cy <= st.bottom + 4.5 * s &&
            c.count / (dw * dh) > 0.15
          );
        });
        cand.sort((a, b) => a.minX - b.minX);
        const clusters: Comp[][] = [];
        for (const c of cand) {
          const cur = clusters[clusters.length - 1];
          if (cur && c.minX - cur[cur.length - 1].maxX < 0.9 * s) cur.push(c);
          else clusters.push([c]);
        }
        const VALID = new Set([
          "p", "pp", "ppp", "pppp", "mp", "mf", "f", "ff", "fff", "ffff",
          "sf", "sfz", "rf", "rfz", "fp",
        ]);
        // Pass 1 + pass 2 (f by ascender height vs the staff's
        // x-height letters).
        const letterOf = new Map<Comp, string | null>();
        for (const c of cand) letterOf.set(c, classifyDynLetter(c));
        const medOf = (arr: number[]) => {
          if (!arr.length) return 0;
          const a = [...arr].sort((x, y) => x - y);
          return a[Math.floor(a.length / 2)];
        };
        const xHeights = cand
          .filter((c) => ["m", "s", "z"].includes(letterOf.get(c) || ""))
          .map((c) => hOf(c));
        const staffX = medOf(xHeights);
        const refTop = medOf(
          cand
            .filter((c) => ["m", "s", "z", "p"].includes(letterOf.get(c) || ""))
            .map((c) => c.minY),
        );
        if (staffX > 0)
          for (const c of cand)
            if (
              letterOf.get(c) === "s" &&
              hOf(c) > 1.3 * staffX &&
              c.minY < refTop - 0.12 * hOf(c)
            )
              letterOf.set(c, "f");
        for (const cl of clusters) {
          const letters = cl.map((c) => letterOf.get(c) ?? null);
          if (letters.some((l) => !l)) continue;
          const word = letters.join("");
          if (!VALID.has(word)) continue;
          dynClusters.push({
            word,
            cx: cl.reduce((a, c) => a + c.cx, 0) / cl.length,
            boxes: cl,
          });
        }
      }
      const heads = mine.filter((c) => {
        if (inClef(c)) return false;
        // Heads centred inside a validated dynamics letter are
        // letter fragments (e.g. the bowl of "p" after stem masking).
        if (
          dynClusters.some((cl) =>
            cl.boxes.some(
              (b) =>
                c.cx >= b.minX - 0.15 * s &&
                c.cx <= b.maxX + 0.15 * s &&
                c.cy >= b.minY - 0.15 * s &&
                c.cy <= b.maxY + 0.15 * s,
            ),
          )
        )
          return false;
        // Far from the staff a real head sits on the diatonic grid;
        // text fragments generally do not.
        if (c.cy > st.bottom + 2.2 * s || c.cy < st.top - 2.2 * s) {
          const steps = Math.abs((st.bottom - c.cy) / (s / 2));
          if (Math.abs(steps - Math.round(steps)) * (s / 2) > 0.18 * s)
            return false;
        }
        const w = wOf(c);
        const h = hOf(c);
        if (w < 0.75 * s || w > 2.3 * s || h < 0.45 * s || h > 1.5 * s) return false;
        const aspect = w / h;
        if (aspect < 0.6 || aspect > 2.6) return false;
        const fill = c.count / (w * h);
        if (!(fill > 0.22 && fill < 0.95)) return false;
        // Accent/marcato glyphs can pass the size gates; a real
        // (possibly open) head has ink at the top/bottom midpoints
        // of its bbox, an accent or marcato does not.
        if (fill < 0.55 && w >= 1.05 * s) {
          const id = headsAll.indexOf(c);
          if (id >= 0) {
            const inkAt = (x: number, y: number) =>
              inkLab.label[y * W + x] === id;
            const midInk = (y0: number, y1: number) => {
              const mx0 = c.minX + Math.floor(0.35 * w);
              const mx1 = c.minX + Math.floor(0.65 * w);
              for (let y = y0; y <= y1; y++)
                for (let x = mx0; x <= mx1; x++) if (inkAt(x, y)) return true;
              return false;
            };
            const topMid = midInk(c.minY, c.minY + Math.max(1, Math.floor(0.08 * h)));
            const botMid = midInk(
              c.maxY - Math.max(1, Math.floor(0.08 * h)),
              c.maxY,
            );
            if (!(topMid && botMid)) return false;
          }
        }
        return true;
      });
      // Merged heads: two heads a third apart often touch into one
      // tall component; a head can also stay glued to flags above or
      // below. Split at the row-projection valley and keep the parts
      // that look like heads (a flag remnant is taller, a stem
      // remnant is thin), instead of discarding the note entirely.
      {
        const headCompSet = new Set(heads);
        for (const c of mine) {
          if (headCompSet.has(c) || inClef(c)) continue;
          const w = wOf(c);
          const h = hOf(c);
          if (h <= 1.5 * s || h > 4.2 * s || w < 0.7 * s || w > 2.3 * s) continue;
          if (c.count / (w * h) <= 0.25) continue;
          const id = headsAll.indexOf(c);
          if (id < 0) continue;
          const rows = new Int32Array(h);
          for (let yy = c.minY; yy <= c.maxY; yy++) {
            let n = 0;
            const rowOff = yy * W;
            for (let xx = c.minX; xx <= c.maxX; xx++)
              if (inkLab.label[rowOff + xx] === id) n++;
            rows[yy - c.minY] = n;
          }
          let valley = -1;
          let valleyVal = Infinity;
          const lo = Math.floor(h * 0.22);
          const hi = Math.ceil(h * 0.78);
          for (let k = lo; k <= hi && k < h; k++)
            if (rows[k] < valleyVal) {
              valleyVal = rows[k];
              valley = k;
            }
          if (valley < 0) continue;
          const upper = rows.slice(0, valley + 1);
          const lower = rows.slice(valley + 1);
          const maxOf = (arr: Int32Array) => arr.reduce((m, v) => Math.max(m, v), 0);
          const maxUp = maxOf(upper);
          const maxLo = maxOf(lower);
          const headLike = (partRows: Int32Array) => {
            const ph = partRows.length;
            const mx = maxOf(partRows);
            // A head is an ellipse: width comparable to its height.
            // (A flat sign's bulb part is tall and narrow.)
            return (
              ph >= 0.5 * s && ph <= 1.7 * s &&
              mx >= 0.55 * s && mx <= 2.3 * s &&
              w >= 0.8 * ph
            );
          };
          const upLike = headLike(upper);
          const loLike = headLike(lower);
          if (!upLike && !loLike) continue;
          const valleyOk = valleyVal <= 0.55 * Math.min(maxUp, maxLo);
          const thinSide = Math.min(maxUp, maxLo) <= 0.35 * s;
          if (!valleyOk && !thinSide) continue;
          const mkPart = (partRows: Int32Array, y0: number): Comp => {
            let cnt = 0;
            let sumY = 0;
            partRows.forEach((n, k) => {
              cnt += n;
              sumY += n * (y0 + k);
            });
            return {
              minX: c.minX,
              maxX: c.maxX,
              minY: y0,
              maxY: y0 + partRows.length - 1,
              count: cnt,
              cx: c.cx,
              cy: cnt ? sumY / cnt : y0,
            };
          };
          if (upLike) heads.push(mkPart(upper, c.minY));
          if (loLike) heads.push(mkPart(lower, c.minY + valley + 1));
        }
      }

      const dots = mine.filter((c) => {
        const w = wOf(c);
        const h = hOf(c);
        return w >= 0.1 * s && w <= 0.5 * s && h >= 0.1 * s && h <= 0.55 * s && c.count / (w * h) > 0.55;
      });

      const glyphsPrelim = staffGlyphsAll.filter((c) => {
        const w = wOf(c);
        const h = hOf(c);
        if (h < 1.1 * s || h > 3.2 * s || w < 0.3 * s || w > 1.2 * s) return false;
        if (c.count / (w * h) <= 0.12) return false;
        if (
          heads.some(
            (hd) =>
              c.minX <= hd.maxX && c.maxX >= hd.minX &&
              c.minY <= hd.maxY && c.maxY >= hd.minY,
          )
        )
          return false;
        return true;
      });

      const firstHeadX = heads.length ? Math.min(...heads.map((c) => c.minX)) : W;
      // Key signature: candidate glyphs well before the first notehead,
      // scored against the standard sharp/flat placement patterns.
      let keyFifths = 0;
      let matchedKeyGlyphs: Comp[] = [];
      {
        const isBass = staffPos === 1;
        const sharpPos = isBass ? BASS_SHARPS : TREBLE_SHARPS;
        const flatPos = isBass ? BASS_FLATS : TREBLE_FLATS;
        const candGlyphs = glyphsPrelim.filter((c) => c.maxX < firstHeadX - 1.8 * s);
        const cands = candGlyphs.map((c) => (st.bottom - c.cy) / (s / 2));
        let bestScore = 0;
        let bestUsed: number[] = [];
        for (let f = -7; f <= 7; f++) {
          if (!f) continue;
          const expected = (f > 0 ? sharpPos : flatPos).slice(0, Math.abs(f));
          const usedCand = new Set<number>();
          let matched = 0;
          for (const pos of expected) {
            const ci = cands.findIndex(
              (off, i) => !usedCand.has(i) && Math.abs(off - pos) <= 0.75,
            );
            if (ci >= 0) {
              usedCand.add(ci);
              matched++;
            }
          }
          const score = matched - cands.length * 0.25 - (expected.length - matched) * 0.75;
          if (matched >= Math.ceil(expected.length * 0.6) && score > bestScore) {
            bestScore = score;
            keyFifths = f;
            bestUsed = [...usedCand];
          }
        }
        if (bestScore <= 0) keyFifths = 0;
        matchedKeyGlyphs = keyFifths ? bestUsed.map((i) => candGlyphs[i]) : [];
      }


      // Time signature: stacked digit glyphs in the zone after the
      // clef/key and before the first notehead. Only a validated
      // numerator/denominator pair is accepted; otherwise 4/4 stands.
      let timeSig: { beats: number; beatType: number } | null = null;
      const digitBoxes: Comp[] = [];
      {
        const zoneStart = Math.max(
          0,
          ...clefBoxes.map((c) => c.maxX),
          ...matchedKeyGlyphs.map((c) => c.maxX),
        );
        const digitCands = staffGlyphsAll.filter((c) => {
          const w = wOf(c);
          const h = hOf(c);
          if (h < 1.0 * s || h > 2.8 * s || w < 0.55 * s || w > 1.8 * s) return false;
          if (c.count / (w * h) <= 0.28) return false;
          if (c.minX <= zoneStart + 0.2 * s) return false;
          if (c.maxX >= firstHeadX + 2.5 * s) return false;
          if (c.cy < st.top - 0.3 * s || c.cy > st.bottom + 0.3 * s) return false;
          return true;
        });
        if (digitCands.length === 2) {
          const up = digitCands[0].cy <= digitCands[1].cy ? digitCands[0] : digitCands[1];
          const lo = up === digitCands[0] ? digitCands[1] : digitCands[0];
          if (
            Math.abs(up.cx - lo.cx) <= 0.55 * s &&
            up.cy <= st.top + 2 * s &&
            lo.cy >= st.top + 2 * s
          ) {
            const num = classifyDigit(up);
            const den = classifyDigit(lo);
            if (num && den && [2, 3, 4, 6, 9].includes(num) && [2, 4, 8].includes(den)) {
              timeSig = { beats: num, beatType: den };
              digitBoxes.push(up, lo);
            }
          }
        }
      }
      if (!scoreTimeSig && timeSig) scoreTimeSig = timeSig;
      const effTs = timeSig ?? scoreTimeSig;
      const quartersPerMeasure = effTs ? (effTs.beats * 4) / effTs.beatType : 4;
      // Digit fragments can be misread as noteheads (staff-line
      // removal may sever a digit stroke); drop heads on the digits.
      if (digitBoxes.length) {
        for (let i = heads.length - 1; i >= 0; i--) {
          const hd = heads[i];
          if (
            digitBoxes.some(
              (db) =>
                hd.minX <= db.maxX && hd.maxX >= db.minX &&
                hd.minY <= db.maxY && hd.maxY >= db.minY,
            )
          )
            heads.splice(i, 1);
        }
      }
      // Same for digit-shaped glyphs anywhere (tuplet numbers):
      // drop heads centred inside such a component.
      {
        const digitLike = glyphLab.comps.filter((c) => {
          if (nearestStaff(c.cy) !== siGlobal) return false;
          const dw = wOf(c);
          const dh = hOf(c);
          if (dh < 0.7 * s || dh > 2.8 * s || dw < 0.45 * s || dw > 1.8 * s) return false;
          // A stemless notehead glyph (wide ellipse) is not a digit:
          // digits are taller than wide. Without this, whole/half
          // heads would be eaten by their own glyph components.
          if (dh <= 1.15 * s && dw >= 1.05 * dh) return false;
          return c.count / (dw * dh) > 0.22;
        });
        for (let i = heads.length - 1; i >= 0; i--) {
          const hd = heads[i];
          if (
            digitLike.some(
              (db) =>
                hd.cx >= db.minX - 0.2 * s && hd.cx <= db.maxX + 0.2 * s &&
                hd.cy >= db.minY - 0.2 * s && hd.cy <= db.maxY + 0.2 * s &&
                hOf(hd) <= hOf(db) * 1.15 &&
                wOf(hd) <= wOf(db) * 1.5,
            )
          )
            heads.splice(i, 1);
        }
      }

      // Rests: whole/half are solid rectangles hanging from an upper
      // line (whole) or sitting on a lower line (half); eighth is a
      // bulb + diagonal stroke; quarter is a tall zigzag. Candidates
      // must sit after the clef/key zone, clear of stems (flags) and
      // not hugging a notehead on the left (accidentals).
      const restEvents: (OEvent & { x: number })[] = [];
      const restBoxes: Comp[] = [];
      {
        const headCfg = new Set(heads);
        const dotCfg = new Set(dots);
        // Rests must sit outside the clef/key zone: glyphs before
        // the key's end are key accidentals or clef parts, not rests.
        const keyZoneEnd = Math.max(
          0,
          ...clefBoxes.map((c) => c.maxX),
          ...matchedKeyGlyphs.map((c) => c.maxX),
        );
        const overlapsBeam = (c: Comp) =>
          myBeams.some(
            (bm) =>
              c.minX <= bm.maxX + 2 && c.maxX >= bm.minX - 2 &&
              c.minY <= bm.maxY + 2 && c.maxY >= bm.minY - 2,
          );
        const overlapsStem = (c: Comp) =>
          myStems.some(
            (sm) =>
              c.minX <= sm.maxX + 0.15 * s && c.maxX >= sm.minX - 0.15 * s &&
              c.minY <= sm.maxY + 0.15 * s && c.maxY >= sm.minY - 0.15 * s,
          );
        const hugsHead = (c: Comp) =>
          heads.some((hd) => {
            const gap = hd.minX - c.maxX;
            return gap >= -0.3 * s && gap <= 1.3 * s && Math.abs(hd.cy - c.cy) <= 1.3 * s;
          });
        const slabOffsets = (c: Comp, id: number, slabs: number): number[] => {
          const sums = new Float64Array(slabs);
          const cnts = new Int32Array(slabs);
          const hgt = hOf(c);
          for (let yy = c.minY; yy <= c.maxY; yy++) {
            const k = Math.min(slabs - 1, Math.floor(((yy - c.minY) / Math.max(1, hgt)) * slabs));
            let sx = 0;
            let n = 0;
            const rowOff = yy * W;
            for (let xx = c.minX; xx <= c.maxX; xx++)
              if (inkLab.label[rowOff + xx] === id) {
                sx += xx;
                n++;
              }
            if (n) {
              sums[k] += sx / n;
              cnts[k]++;
            }
          }
          const midX = (c.minX + c.maxX) / 2;
          return Array.from(sums, (v, i) => (cnts[i] ? (v / cnts[i] - midX) / wOf(c) : 0));
        };
        const addRest = (c: Comp, type: string, quarters: number) => {
          restEvents.push({ rest: true, notes: [], type, dots: 0, quarters, x: c.cx });
          restBoxes.push(c);
        };
        for (const c of mine) {
          if (headCfg.has(c) || dotCfg.has(c) || inClef(c)) continue;
          if (
            digitBoxes.some(
              (db) =>
                c.minX <= db.maxX + 0.15 * s && c.maxX >= db.minX - 0.15 * s &&
                c.minY <= db.maxY + 0.15 * s && c.maxY >= db.minY - 0.15 * s,
            )
          )
            continue;
          if (c.minX <= keyZoneEnd + 0.3 * s) continue;
          const w = wOf(c);
          const h = hOf(c);
          const fill = c.count / (w * h);
          // Whole/half rests: solid rectangles on a line edge.
          if (w >= 0.7 * s && w <= 1.6 * s && h >= 0.25 * s && h <= 0.8 * s && w / h >= 1.5 && fill > 0.82) {
            if (overlapsBeam(c) || overlapsStem(c)) continue;
            const lineCys = st.lines.map((l) => l.cy);
            const topOnUpperLine = lineCys.some((cy, i) => i <= 1 && Math.abs(c.minY - cy) <= 0.35 * s);
            const botOnLowerLine = lineCys.some((cy, i) => i >= 2 && Math.abs(c.maxY - cy) <= 0.35 * s);
            if (topOnUpperLine) addRest(c, "whole", 4);
            else if (botOnLowerLine) addRest(c, "half", 2);
            continue;
          }
          // Quarter rest: tall zigzag (centroid alternates by slab).
          // Eighth rest: bulb upper-left + diagonal stroke.
          if (h < 1.3 * s || h > 3.4 * s || w < 0.45 * s || w > 1.45 * s) continue;
          if (fill < 0.15 || fill > 0.6) continue;
          if (c.cy < st.top - 0.4 * s || c.cy > st.bottom + 0.2 * s) continue;
          if (overlapsBeam(c) || overlapsStem(c) || hugsHead(c)) continue;
          const id = headsAll.indexOf(c);
          if (id < 0) continue;
          if (h >= 2.0 * s) {
            const offs = slabOffsets(c, id, 8);
            let changes = 0;
            let prevSign = 0;
            let maxAbs = 0;
            for (const o of offs) {
              maxAbs = Math.max(maxAbs, Math.abs(o));
              const sg = o > 0.04 ? 1 : o < -0.04 ? -1 : 0;
              if (sg && prevSign && sg !== prevSign) changes++;
              if (sg) prevSign = sg;
            }
            if (changes >= 3 && maxAbs >= 0.12) {
              addRest(c, "quarter", 1);
              continue;
            }
          }
          if (h <= 2.8 * s) {
            const thirds = slabOffsets(c, id, 3);
            if (thirds[0] < -0.05 && thirds[2] - thirds[0] > 0.18) addRest(c, "eighth", 0.5);
          }
        }
      }

      // Tall narrow glyphs from the pre-stem-removal layer: key-signature
      // sharps/flats, accidentals, clef parts, time-signature digits.
      // Components overlapping a notehead are head+stem constructs of
      // that layer, not standalone glyphs.

      const glyphs = glyphsPrelim.filter(
        (c) =>
          ![...restBoxes, ...digitBoxes].some(
            (rb) =>
              c.minX <= rb.maxX + 0.15 * s && c.maxX >= rb.minX - 0.15 * s &&
              c.minY <= rb.maxY + 0.15 * s && c.maxY >= rb.minY - 0.15 * s,
          ),
      );

      interface HeadInfo {
        comp: Comp;
        filled: boolean;
        stem?: Comp;
        beamed: boolean;
        flagged: boolean;
        level: number; // 0 = quarter, 1 = eighth, 2 = sixteenth
        step: string;
        octave: number;
        x: number;
        accidental?: string;
        accAlter?: number;
        articulations?: string[];
      }
      const baseIndex = staffPos === 1 ? 2 * 7 + 4 : 4 * 7 + 2; // bass G2=18, treble E4=30
      const centerFilled = (c: Comp): boolean => {
        const hw = Math.max(1, Math.round(wOf(c) * 0.18));
        const hh = Math.max(1, Math.round(hOf(c) * 0.22));
        let black = 0;
        let all = 0;
        for (let yy = Math.round(c.cy) - hh; yy <= Math.round(c.cy) + hh; yy++)
          for (let xx = Math.round(c.cx) - hw; xx <= Math.round(c.cx) + hw; xx++) {
            if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
            all++;
            if (ink[yy * W + xx]) black++;
          }
        return all ? black / all > 0.45 : false;
      };

      const headSetAll = new Set(heads);
      const dotSetAll = new Set(dots);
      const headInfos: HeadInfo[] = heads.map((c) => {
        let stem: Comp | undefined;
        let stemDist = Infinity;
        for (const stm of myStems) {
          const overlapX = stm.minX <= c.maxX + 0.3 * s && stm.maxX >= c.minX - 0.3 * s;
          const overlapY = stm.minY <= c.cy + 0.3 * s && stm.maxY >= c.cy - 0.3 * s;
          if (!overlapX || !overlapY) continue;
          const dist = stm.cx < c.cx ? c.minX - stm.maxX : stm.minX - c.maxX;
          if (dist < stemDist) {
            stemDist = dist;
            stem = stm;
          }
        }
        const touchingBeams = stem
          ? myBeams.filter(
              (b) =>
                stem!.maxX >= b.minX - 0.35 * s &&
                stem!.minX <= b.maxX + 0.35 * s &&
                stem!.minY <= b.maxY + 0.35 * s &&
                stem!.maxY >= b.minY - 0.35 * s,
            )
          : [];
        const beamed = touchingBeams.length > 0;
        // Beams reach the ink layer as segments between stems; count
        // distinct vertical bands (one per beam row), not segments.
        let beamBands = 0;
        {
          const bands: Comp[] = [];
          for (const b of touchingBeams)
            if (!bands.some((x) => b.minY <= x.maxY + 2 && b.maxY >= x.minY - 2)) bands.push(b);
          beamBands = bands.length;
        }
        // Flagged eighth: a flag component (still in the ink layer,
        // since only stem columns were removed) hugging the right of
        // the stem's far end.
        let flagged = false;
        let flagCount = 0;
        if (stem && !beamed) {
          const upExt = c.minY - stem.minY;
          const downExt = stem.maxY - c.maxY;
          const up = upExt > downExt && upExt > 0.25 * s;
          const endY = up ? stem.minY : stem.maxY;
          for (const fc of mine) {
            if (headSetAll.has(fc) || dotSetAll.has(fc)) continue;
            if (
              myBeams.some(
                (bm) =>
                  fc.minX <= bm.maxX + 2 && fc.maxX >= bm.minX - 2 &&
                  fc.minY <= bm.maxY + 2 && fc.maxY >= bm.minY - 2,
              )
            )
              continue;
            // Not a (part of a) notehead — e.g. a merged chord comp
            // that was later split into pseudo-heads.
            if (
              heads.some((hd) => {
                const ox = Math.min(fc.maxX, hd.maxX) - Math.max(fc.minX, hd.minX) + 1;
                const oy = Math.min(fc.maxY, hd.maxY) - Math.max(fc.minY, hd.minY) + 1;
                return ox > 0.35 * s && oy > 0.25 * s;
              })
            )
              continue;
            const fw = wOf(fc);
            const fh = hOf(fc);
            if (fh < 0.9 * s || fh > 3.1 * s || fw < 0.25 * s || fw > 1.3 * s) continue;
            if (fc.count / (fw * fh) <= 0.15) continue;
            if (fc.minX > stem.maxX + 0.2 * s || fc.maxX < stem.cx) continue;
            if (up) {
              if (fc.minY > endY + 0.35 * s || fc.maxY < endY + 0.5 * s) continue;
              if (fc.minY > endY + 1.6 * s) continue;
            } else {
              if (fc.maxY < endY - 0.35 * s || fc.minY > endY - 0.5 * s) continue;
              if (fc.maxY < endY - 1.6 * s) continue;
            }
            flagged = true;
            // Two flags of a 16th often touch into one tall component;
            // a single flag is at most ~2 staff spaces tall.
            flagCount += fh > 2.15 * s ? 2 : 1;
            if (flagCount >= 2) break;
          }
        }
        const stepOffset = Math.round((st.bottom - c.cy) / (s / 2));
        const diatonic = baseIndex + stepOffset;
        // Explicit accidental glyph immediately left of this head?
        let accidental: string | undefined;
        let accAlter: number | undefined;
        let bestGap = Infinity;
        for (const g of glyphs) {
          const gap = c.minX - g.maxX;
          if (gap < -0.2 * s || gap > 1.4 * s) continue;
          if (Math.abs(g.cy - c.cy) > 1.15 * s) continue;
          if (gap < bestGap) {
            const cls = classifyAccidental(g);
            if (cls) {
              bestGap = gap;
              accidental = cls.name;
              accAlter = cls.alter;
            }
          }
        }
        return {
          comp: c,
          filled: centerFilled(c),
          stem,
          beamed,
          flagged,
          level: Math.min(2, Math.max(beamBands, flagCount)),
          step: STEPS[((diatonic % 7) + 7) % 7],
          octave: Math.floor(diatonic / 7),
          x: c.cx,
          accidental,
          accAlter,
        };
      });

      const headNote = new Map<HeadInfo, ONote>();
      function eventFromHeads(list: HeadInfo[]): OEvent & { x: number } {
        const first = list[0];
        const hasStem = !!first.stem;
        const level = Math.max(0, ...list.map((h) => h.level));
        let type: string;
        if (!first.filled && !hasStem) type = "whole";
        else if (!first.filled) type = "half";
        else if (level >= 2) type = "16th";
        else if (level === 1) type = "eighth";
        else type = "quarter";
        const notes: ONote[] = list.map((h) => ({
          step: h.step,
          octave: h.octave,
          ...(h.accidental
            ? { alter: h.accAlter ?? 0, accidental: h.accidental }
            : {}),
        }));
        const art = list.find((h) => h.articulations?.length)?.articulations;
        if (art?.length && notes.length) notes[0].articulations = art;
        notes.forEach((n, i) => headNote.set(list[i], n));
        return {
          rest: false,
          notes,
          type,
          dots: 0,
          quarters: TYPE_QUARTERS[type],
          level,
          x: Math.min(...list.map((h) => h.comp.cx)),
        };
      }

      // Heads sharing one stem form a chord event.
      const events: (OEvent & { x: number })[] = [];
      const byStem = new Map<Comp, HeadInfo[]>();
      for (const hi of headInfos)
        if (hi.stem) {
          const list = byStem.get(hi.stem) || [];
          list.push(hi);
          byStem.set(hi.stem, list);
        }
      const inChord = new Set<HeadInfo>();
      for (const list of byStem.values())
        if (list.length > 1) list.forEach((hi) => inChord.add(hi));
      for (const hi of headInfos) if (!inChord.has(hi)) events.push(eventFromHeads([hi]));
      for (const list of byStem.values())
        if (list.length > 1) events.push(eventFromHeads(list));
      events.push(...restEvents);

      // Augmentation dots.
      const usedDots = new Set<Comp>();
      for (const d of dots) {
        let bestEv: (OEvent & { x: number }) | undefined;
        let bestDx = Infinity;
        for (const ev of events) {
          const dx = d.cx - ev.x;
          if (dx <= 0 || dx > 2.4 * s) continue;
          const headCys = headInfos
            .filter((h) => ev.notes.some((n) => n.step === h.step && n.octave === h.octave))
            .map((h) => h.comp.cy);
          if (!headCys.length) continue;
          if (Math.abs(d.cy - Math.min(...headCys)) > 0.8 * s) continue;
          if (dx < bestDx) {
            bestDx = dx;
            bestEv = ev;
          }
        }
        if (bestEv && !bestEv.dots) {
          bestEv.dots = 1;
          bestEv.quarters *= 1.5;
          usedDots.add(d);
        }
      }

      // Articulations: staccato dots and tenuto/accent/marcato
      // glyphs on the notehead side (opposite the stem).
      {
        const spreadOf = (ac: Comp, x0: number, x1: number) => {
          const id = glyphLab.comps.indexOf(ac);
          let mn = Infinity;
          let mx = -Infinity;
          for (let yy = ac.minY; yy <= ac.maxY; yy++)
            for (let xx = x0; xx <= x1; xx++)
              if (glyphLab.label[yy * W + xx] === id) {
                if (yy < mn) mn = yy;
                if (yy > mx) mx = yy;
              }
          return mx >= mn ? mx - mn : 0;
        };
        for (const hi of headInfos) {
          const hc = hi.comp;
          const stemUp = hi.stem ? hi.stem.minY < hc.minY - 0.3 * s : false;
          const stemDown =
            hi.stem && !stemUp ? hi.stem.maxY > hc.maxY + 0.3 * s : false;
          const inZone = (ac: Comp) => {
            if (Math.abs(ac.cx - hc.cx) > 0.7 * s) return false;
            const below =
              ac.cy >= hc.maxY - 0.15 * s && ac.cy <= hc.maxY + 2.2 * s;
            const above =
              ac.cy <= hc.minY + 0.35 * s && ac.cy >= hc.minY - 2.2 * s;
            if (stemUp) return below;
            if (stemDown) return above;
            return below || above;
          };
          const arts: string[] = [];
          for (const ac of glyphLab.comps) {
            if (nearestStaff(ac.cy) !== siGlobal) continue;
            if (!inZone(ac)) continue;
            if (
              myBeams.some(
                (bm) =>
                  ac.minX <= bm.maxX && ac.maxX >= bm.minX &&
                  ac.minY <= bm.maxY && ac.maxY >= bm.minY,
              )
            )
              continue;
            const aw = wOf(ac);
            const ah = hOf(ac);
            const fill = ac.count / (aw * ah);
            if (
              aw >= 0.7 * s && aw <= 1.7 * s &&
              ah >= 0.08 * s && ah <= 0.34 * s && fill > 0.5
            ) {
              arts.push("tenuto");
              continue;
            }
            if (
              aw >= 0.8 * s && aw <= 2.0 * s &&
              ah >= 0.3 * s && ah <= 0.85 * s && fill >= 0.18 && fill <= 0.7 &&
              spreadOf(ac, ac.minX, ac.minX + 1) > 0.55 * ah &&
              spreadOf(ac, ac.maxX - 1, ac.maxX) < 0.4 * ah
            ) {
              arts.push("accent");
              continue;
            }
            if (
              aw >= 0.6 * s && aw <= 1.6 * s &&
              ah >= 0.35 * s && ah <= 1.0 * s && fill >= 0.22 && fill <= 0.7 &&
              spreadOf(ac, ac.minX, ac.minX + 1) < 0.6 * ah &&
              spreadOf(ac, ac.maxX - 1, ac.maxX) < 0.6 * ah &&
              spreadOf(ac, ac.minX, ac.maxX) > 0.7 * ah
            ) {
              arts.push("marcato");
              continue;
            }
          }
          if (!arts.length) {
            for (const d of dots) {
              if (usedDots.has(d)) continue;
              if (inZone(d)) {
                arts.push("staccato");
                usedDots.add(d);
                break;
              }
            }
          }
          if (arts.length) {
            hi.articulations = [...new Set(arts)];
            const on = headNote.get(hi);
            if (on && !on.articulations) on.articulations = hi.articulations;
          }
        }
      }

      events.sort((a, b) => a.x - b.x);

      let measures: OEvent[][];
      let boundaryOffset = 0; // leading empty measures dropped below
      if (barlines.length) {
        measures = Array.from({ length: barlines.length + 1 }, () => []);
        for (const ev of events) {
          let mi = 0;
          while (mi < barlines.length && ev.x > barlines[mi]) mi++;
          measures[mi].push(ev);
        }
        while (measures.length > 1 && !measures[measures.length - 1].length)
          measures.pop();
        while (measures.length > 1 && !measures[0].length) {
          measures.shift();
          boundaryOffset++;
        }
      } else {
        measures = [[]];
        let sum = 0;
        for (const ev of events) {
          if (sum > 0 && sum + ev.quarters > quartersPerMeasure + 1e-6) {
            measures.push([]);
            sum = 0;
          }
          measures[measures.length - 1].push(ev);
          sum += ev.quarters;
        }
      }
      // Apply accidentals: explicit glyphs win, then same-pitch
      // carry-over within the measure, then the key signature.
      for (const m of measures) {
        const carry = new Map<number, number>();
        for (const ev of m) {
          if (ev.rest) continue;
          for (const n of ev.notes) {
            const dia = n.octave * 7 + STEPS.indexOf(n.step);
            if (n.accidental) {
              carry.set(dia, n.alter ?? 0);
            } else if (carry.has(dia)) {
              const a = carry.get(dia)!;
              if (a) n.alter = a;
            } else {
              const ka = keyAlterFor(n.step, keyFifths);
              if (ka) n.alter = ka;
            }
          }
        }
      }
      measures = measures.map((m) => (m.length ? m : [wholeRest(quartersPerMeasure)]));

      // Ties: a thin arc component bridging two consecutive
      // same-pitch notes (slurs over differing pitches are not ties).
      {
        const flatEvs = measures.flat() as (OEvent & { x: number })[];
        const usedArcs = new Set<Comp>();
        for (let i = 0; i + 1 < flatEvs.length; i++) {
          const e1 = flatEvs[i];
          const e2 = flatEvs[i + 1];
          if (e1.rest || e2.rest) continue;
          for (const n1 of e1.notes) {
            if (n1.tieStart) continue;
            const n2 = e2.notes.find(
              (n) =>
                n.step === n1.step &&
                n.octave === n1.octave &&
                (n.alter ?? 0) === (n1.alter ?? 0),
            );
            if (!n2) continue;
            const dia = n1.octave * 7 + STEPS.indexOf(n1.step);
            const hcy = st.bottom - (dia - baseIndex) * (s / 2);
            for (const ac of glyphLab.comps) {
              if (usedArcs.has(ac) || nearestStaff(ac.cy) !== siGlobal) continue;
              // Exclude glyph-layer head+stem constructs (they contain
              // a whole head), but not arcs merely clipping a corner.
              if (
                heads.some((hd) => {
                  const ox = Math.min(ac.maxX, hd.maxX) - Math.max(ac.minX, hd.minX) + 1;
                  const oy = Math.min(ac.maxY, hd.maxY) - Math.max(ac.minY, hd.minY) + 1;
                  return ox > 0.35 * s && oy > 0.25 * s;
                })
              )
                continue;
              const aw = wOf(ac);
              const ah = hOf(ac);
              const gapX = e2.x - e1.x;
              if (aw < 0.4 * gapX || aw > gapX + 0.8 * s || ah < 0.2 * s || ah > 1.0 * s) continue;
              const fillA = ac.count / (aw * ah);
              if (fillA < 0.1 || fillA > 0.6) continue;
              if (ac.minX < e1.x + 0.1 * s || ac.minX > e1.x + 1.6 * s) continue;
              if (ac.maxX < e2.x - 1.6 * s || ac.maxX > e2.x + 0.3 * s) continue;
              if (Math.abs(ac.cy - hcy) > 1.15 * s) continue;
              if (
                myBeams.some(
                  (bm) =>
                    ac.minX <= bm.maxX && ac.maxX >= bm.minX &&
                    ac.minY <= bm.maxY && ac.maxY >= bm.minY,
                )
              )
                continue;
              n1.tieStart = true;
              n2.tieStop = true;
              usedArcs.add(ac);
              break;
            }
          }
        }
        // Phrase slurs: remaining wide thin arcs whose ends hug
        // noteheads (spanning differing pitches or 3+ notes).
        {
          const evs = flatEvs.filter((e) => !e.rest && e.notes.length);
          const headCyOf = (ev: OEvent) => {
            const n = ev.notes[0];
            const dia = n.octave * 7 + STEPS.indexOf(n.step);
            return st.bottom - (dia - baseIndex) * (s / 2);
          };
          const nearIdx = (edgeX: number) => {
            let best = -1;
            let bd = Infinity;
            evs.forEach((e, i) => {
              const d = Math.abs(e.x - edgeX);
              if (d < bd) {
                bd = d;
                best = i;
              }
            });
            return bd <= 1.6 * s ? best : -1;
          };
          for (const ac of glyphLab.comps) {
            if (usedArcs.has(ac) || nearestStaff(ac.cy) !== siGlobal) continue;
            const aw = wOf(ac);
            const ah = hOf(ac);
            if (aw < 1.6 * s || ah < 0.15 * s || ah > 3.0 * s) continue;
            const fillA = ac.count / (aw * ah);
            if (fillA < 0.03 || fillA > 0.4) continue;
            if (
              heads.some((hd) => {
                const ox = Math.min(ac.maxX, hd.maxX) - Math.max(ac.minX, hd.minX) + 1;
                const oy = Math.min(ac.maxY, hd.maxY) - Math.max(ac.minY, hd.minY) + 1;
                return ox > 0.35 * s && oy > 0.25 * s;
              })
            )
              continue;
            if (
              myBeams.some(
                (bm) =>
                  ac.minX <= bm.maxX && ac.maxX >= bm.minX &&
                  ac.minY <= bm.maxY && ac.maxY >= bm.minY,
              )
            )
              continue;
            const si2 = nearIdx(ac.minX);
            const ei2 = nearIdx(ac.maxX);
            if (si2 < 0 || ei2 < 0 || ei2 - si2 < 1) continue;
            void headCyOf;
            // The arc must hug the staff band (slurs over stemmed
            // notes sit above the stem ends, far from the heads).
            if (ac.cy < st.top - 4.5 * s || ac.cy > st.bottom + 4.5 * s) continue;
            // A same-pitch arc between adjacent notes is a tie the
            // tie pass missed, not a phrase slur.
            if (ei2 - si2 === 1) {
              const a = evs[si2].notes[0];
              const b = evs[ei2].notes[0];
              if (
                a.step === b.step &&
                a.octave === b.octave &&
                (a.alter ?? 0) === (b.alter ?? 0)
              )
                continue;
            }
            // Hairpins (crescendo/decrescendo) open at one end: the
            // ink spread across the end columns is large there,
            // while a slur's ends are single points.
            {
              const acId = glyphLab.comps.indexOf(ac);
              const endSpread = (x0: number, x1: number) => {
                let mn = Infinity;
                let mx = -Infinity;
                for (let yy = ac.minY; yy <= ac.maxY; yy++)
                  for (let xx = x0; xx <= x1; xx++)
                    if (glyphLab.label[yy * W + xx] === acId) {
                      if (yy < mn) mn = yy;
                      if (yy > mx) mx = yy;
                    }
                return mx >= mn ? mx - mn : 0;
              };
              if (
                endSpread(ac.minX, ac.minX + 2) > 0.45 * ah + 3 ||
                endSpread(ac.maxX - 2, ac.maxX) > 0.45 * ah + 3
              )
                continue;
            }
            const sn = evs[si2].notes[0];
            const en = evs[ei2].notes[0];
            if (!sn || !en || sn.slurStart || en.slurStop) continue;
            sn.slurStart = true;
            en.slurStop = true;
            usedArcs.add(ac);
          }
        }
      }
      // Dynamics: validated clusters attach to the nearest event.
      {
        const flatEvs = measures.flat() as (OEvent & { x: number })[];
        for (const cl of dynClusters) {
          let best: (OEvent & { x: number }) | null = null;
          let bd = Infinity;
          for (const e of flatEvs) {
            if (e.rest) continue;
            const d = Math.abs(e.x - cl.cx);
            if (d < bd) {
              bd = d;
              best = e;
            }
          }
          if (!best || bd > 2.0 * s || !best.notes.length) continue;
          if (!best.notes[0].dynamics) best.notes[0].dynamics = [cl.word];
        }
      }
      // Tuplets: a small "3" digit glyph near a beamed/flagged group
      // of three notes. The digit sits by the beam, well away from
      // the noteheads (unlike accidentals, which hug them).
      {
        const headCyOf = (ev: OEvent) => {
          const n = ev.notes[0];
          if (!n) return 0;
          const dia = n.octave * 7 + STEPS.indexOf(n.step);
          return st.bottom - (dia - baseIndex) * (s / 2);
        };
        for (const dc of glyphLab.comps) {
          if (nearestStaff(dc.cy) !== siGlobal) continue;
          const dw = wOf(dc);
          const dh = hOf(dc);
          if (dh < 0.7 * s || dh > 2.2 * s || dw < 0.45 * s || dw > 1.6 * s) continue;
          if (dc.count / (dw * dh) <= 0.22) continue;
          if (
            digitBoxes.some(
              (db) =>
                dc.minX <= db.maxX + 0.15 * s && dc.maxX >= db.minX - 0.15 * s &&
                dc.minY <= db.maxY + 0.15 * s && dc.maxY >= db.minY - 0.15 * s,
            )
          )
            continue;
          if (classifyDigit(dc) !== 3) continue;
          let best: { grp: (OEvent & { x: number })[]; dist: number } | null = null;
          for (const m of measures) {
            const evs = m as (OEvent & { x: number })[];
            for (let i = 0; i + 2 < evs.length; i++) {
              const grp = [evs[i], evs[i + 1], evs[i + 2]];
              if (grp.some((e) => e.rest || !e.level || e.timeModification)) continue;
              if (!grp.every((e) => e.level === grp[0].level)) continue;
              if (dc.cx < grp[0].x - 0.5 * s || dc.cx > grp[2].x + 0.5 * s) continue;
              {
                // The digit labels a whole beamed group: if more than
                // three same-level notes fall inside the window, this
                // digit belongs to a different group.
                const nInside = evs.filter(
                  (e) =>
                    !e.rest &&
                    e.level === grp[0].level &&
                    e.x >= grp[0].x - 0.15 * s &&
                    e.x <= grp[2].x + 0.15 * s,
                ).length;
                if (nInside !== 3) continue;
              }
              const minDist = Math.min(...grp.map((e) => Math.abs(dc.cy - headCyOf(e))));
              if (minDist < 1.6 * s) continue;
              // Prefer the triple whose centre is closest to the digit.
              const centre = (grp[0].x + grp[1].x + grp[2].x) / 3;
              const dist = Math.abs(dc.cx - centre);
              if (!best || dist < best.dist) best = { grp, dist };
            }
          }
          if (best) {
            for (const e of best.grp) {
              e.timeModification = { actual: 3, normal: 2 };
              e.quarters *= 2 / 3;
            }
          }
        }
      }
      // Repeat signs: a thick bar with a vertically paired pair of
      // dots in the middle spaces on one side. Dots to the left of
      // the thick bar = backward repeat; to the right = forward.
      const repeatStarts: number[] = [];
      const repeatEnds: number[] = [];
      if (barlines.length) {
        const dots = glyphLab.comps.filter((c) => {
          if (nearestStaff(c.cy) !== siGlobal) return false;
          const dw = wOf(c);
          const dh = hOf(c);
          return (
            dw >= 0.12 * s &&
            dw <= 0.8 * s &&
            dh >= 0.12 * s &&
            dh <= 0.8 * s &&
            c.count / (dw * dh) > 0.45 &&
            c.cy >= st.top + 1.0 * s &&
            c.cy <= st.top + 3.0 * s
          );
        });
        const hasDotPair = (x0: number, x1: number) => {
          const inX = dots.filter((d) => d.cx >= x0 && d.cx <= x1);
          return inX.some(
            (u) =>
              u.cy < st.top + 2 * s &&
              inX.some(
                (l) =>
                  l.cy >= st.top + 2 * s && Math.abs(l.cx - u.cx) <= 0.5 * s,
              ),
          );
        };
        for (const c of cleanLab.comps) {
          if (nearestStaff(c.cy) !== siGlobal) continue;
          const bw = wOf(c);
          if (bw < 0.18 * s || bw > 0.55 * s) continue;
          if (
            hOf(c) < 3.2 * s ||
            c.minY > st.top + 0.7 * s ||
            c.maxY < st.bottom - 0.7 * s
          )
            continue;
          let bi = -1;
          let bd = Infinity;
          barlines.forEach((bx, i) => {
            const d = Math.abs(bx - c.cx);
            if (d < bd) {
              bd = d;
              bi = i;
            }
          });
          if (bi < 0 || bd > 1.6 * s) continue;
          const off = boundaryOffset;
          if (hasDotPair(c.minX - 1.9 * s, c.minX - 0.15 * s)) {
            const mi2 = bi - off;
            if (mi2 >= 0 && mi2 < measures.length && !repeatEnds.includes(mi2))
              repeatEnds.push(mi2);
          }
          if (hasDotPair(c.maxX + 0.15 * s, c.maxX + 1.9 * s)) {
            const mi2 = bi + 1 - off;
            if (mi2 >= 0 && mi2 < measures.length && !repeatStarts.includes(mi2))
              repeatStarts.push(mi2);
          }
        }
      }
      return {
        clef: (staffPos === 1 ? "F" : "G") as "G" | "F",
        keyFifths: keyFifths || undefined,
        timeSig: effTs || undefined,
        measures,
        repeatStarts: repeatStarts.length ? repeatStarts : undefined,
        repeatEnds: repeatEnds.length ? repeatEnds : undefined,
      };
    }),
  );
  return systemsOut;
}

/* ------------------------- MusicXML generation ------------------------- */

function buildMusicXml(systems: OStaff[][]): string {
  const maxPos = Math.max(1, ...systems.map((s) => s.length));
  const parts: {
    clef: "G" | "F";
    keyFifths?: number;
    timeSig?: { beats: number; beatType: number };
    measures: OEvent[][];
    repeatStarts?: Set<number>;
    repeatEnds?: Set<number>;
  }[] = [];
  for (let pos = 0; pos < maxPos; pos++) {
    const kf = systems.map((sys) => sys[pos]?.keyFifths).find((v) => v !== undefined);
    const ts =
      systems.map((sys) => sys[pos]?.timeSig).find((v) => v !== undefined) ??
      systems.flat().find((st) => st.timeSig)?.timeSig;
    const qpm = ts ? (ts.beats * 4) / ts.beatType : 4;
    const measures: OEvent[][] = [];
    const repeatStarts = new Set<number>();
    const repeatEnds = new Set<number>();
    for (const sys of systems) {
      const offset = measures.length;
      const refCount = Math.max(1, ...sys.map((st) => st.measures.length));
      const own = sys[pos]?.measures || [];
      for (const idx of sys[pos]?.repeatStarts ?? [])
        if (offset + idx < offset + refCount) repeatStarts.add(offset + idx);
      for (const idx of sys[pos]?.repeatEnds ?? [])
        if (offset + idx < offset + refCount) repeatEnds.add(offset + idx);
      for (let i = 0; i < refCount; i++)
        measures.push(own[i]?.length ? own[i] : [wholeRest(qpm)]);
    }
    parts.push({
      clef: systems[0]?.[pos]?.clef || "G",
      keyFifths: kf,
      timeSig: ts,
      measures,
      repeatStarts: repeatStarts.size ? repeatStarts : undefined,
      repeatEnds: repeatEnds.size ? repeatEnds : undefined,
    });
  }
  const maxMeasures = Math.max(1, ...parts.map((p) => p.measures.length));
  for (const p of parts)
    while (p.measures.length < maxMeasures)
      p.measures.push([wholeRest(p.timeSig ? (p.timeSig.beats * 4) / p.timeSig.beatType : 4)]);

  // A key signature is printed on every staff of a system, so if one
  // staff's detection failed but a sibling found a key, borrow it and
  // apply its implied alters to notes that have none yet.
  const scoreKey = parts.map((p) => p.keyFifths).find((v) => v !== undefined);
  if (scoreKey) {
    for (const p of parts) {
      if (p.keyFifths) continue;
      p.keyFifths = scoreKey;
      for (const m of p.measures)
        for (const ev of m) {
          if (ev.rest) continue;
          for (const n of ev.notes) {
            if (n.alter === undefined && !n.accidental) {
              const ka = keyAlterFor(n.step, scoreKey);
              if (ka) n.alter = ka;
            }
          }
        }
    }
  }

  const DIV = 12;
  const DYN_TAGS = new Set([
    "p", "pp", "ppp", "pppp", "mp", "mf", "f", "ff", "fff", "ffff",
    "sf", "sfz", "rf", "rfz",
  ]);
  const esc = (s: string) =>
    s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const partName = (i: number, total: number) =>
    total > 1 ? (i === 0 ? "Piano (treble)" : i === 1 ? "Piano (bass)" : `Part ${i + 1}`) : "Music";

  const partList = parts
    .map(
      (_p, i) =>
        `<score-part id="P${i + 1}"><part-name>${esc(partName(i, parts.length))}</part-name></score-part>`,
    )
    .join("");

  const partsXml = parts
    .map((p, pi) => {
      const measuresXml = p.measures
        .map((events, mi) => {
          let inner = "";
          if (mi === 0) {
            inner += `<attributes><divisions>${DIV}</divisions>${p.keyFifths ? `<key><fifths>${p.keyFifths}</fifths></key>` : ""}<time><beats>${p.timeSig?.beats ?? 4}</beats><beat-type>${p.timeSig?.beatType ?? 4}</beat-type></time><clef><sign>${p.clef}</sign><line>${p.clef === "F" ? 4 : 2}</line></clef></attributes>`;
          }
          for (const ev of events) {
            const dur = Math.max(1, Math.round(ev.quarters * DIV));
            const dotXml = ev.dots ? "<dot/>".repeat(ev.dots) : "";
            if (ev.rest) {
              inner += `<note><rest${ev.measureRest ? ' measure="yes"' : ""}/><duration>${dur}</duration><voice>1</voice><type>${ev.measureRest ? "whole" : ev.type}</type>${dotXml}</note>`;
            } else {
              const dynNames = (ev.notes[0]?.dynamics ?? []).filter((d) =>
                DYN_TAGS.has(d),
              );
              if (dynNames.length)
                inner += `<direction><direction-type><dynamics>${dynNames
                  .map((d) => `<${d}/>`)
                  .join("")}</dynamics></direction-type></direction>`;
              ev.notes.forEach((n, ni) => {
                const tieXml = `${n.tieStop ? '<tie type="stop"/>' : ""}${n.tieStart ? '<tie type="start"/>' : ""}`;
                const slurXml = `${n.slurStop ? '<slur type="stop"/>' : ""}${n.slurStart ? '<slur type="start"/>' : ""}`;
                const articNames = (n.articulations ?? []).filter((a) =>
                  ["staccato", "accent", "tenuto", "marcato", "strong-accent"].includes(a),
                );
                const articXml = articNames.length
                  ? `<articulations>${articNames.map((a) => `<${a}/>`).join("")}</articulations>`
                  : "";
                const tiedXml =
                  n.tieStop || n.tieStart || n.slurStop || n.slurStart || articXml
                    ? `<notations>${n.tieStop ? '<tied type="stop"/>' : ""}${n.tieStart ? '<tied type="start"/>' : ""}${slurXml}${articXml}</notations>`
                    : "";
                const tmXml = ev.timeModification
                  ? `<time-modification><actual-notes>${ev.timeModification.actual}</actual-notes><normal-notes>${ev.timeModification.normal}</normal-notes></time-modification>`
                  : "";
                inner += `<note>${ni > 0 ? "<chord/>" : ""}<pitch><step>${n.step}</step>${n.alter ? `<alter>${n.alter}</alter>` : ""}<octave>${n.octave}</octave></pitch><duration>${dur}</duration>${tieXml}<voice>1</voice><type>${ev.type}</type>${dotXml}${n.accidental ? `<accidental>${n.accidental}</accidental>` : ""}${tmXml}${tiedXml}</note>`;
              });
            }
          }
          if (p.repeatStarts?.has(mi))
            inner += `<barline location="left"><bar-style>heavy-light</bar-style><repeat direction="forward"/></barline>`;
          if (p.repeatEnds?.has(mi))
            inner += `<barline location="right"><bar-style>light-heavy</bar-style><repeat direction="backward"/></barline>`;
          return `<measure number="${mi + 1}">${inner}</measure>`;
        })
        .join("");
      return `<part id="P${pi + 1}">${measuresXml}</part>`;
    })
    .join("");

  return (
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">\n` +
    `<score-partwise version="4.0"><work><work-title>Recognized from sheet music</work-title></work><identification><encoding><software>Forma OMR</software></encoding></identification><part-list>${partList}</part-list>${partsXml}</score-partwise>`
  );
}

/* ------------------------------ entry point ------------------------------ */

export async function convertOcr(
  files: File[],
  to: string,
  s: Settings,
  progress: Progress,
): Promise<File[]> {
  if (!files.length) throw Error("No files");

  const pages: File[] = [];
  for (const [i, f] of files.entries()) {
    if (ext(f) === "pdf") {
      const rendered = await render(f, "png", { ...s, dpi: s.dpi || 200 }, (n) =>
        progress(((i + n / 100) / files.length) * 40),
      );
      pages.push(...rendered);
    } else {
      pages.push(f);
    }
  }
  if (!pages.length) throw Error(NO_STAFF_ERROR);

  const systems: OStaff[][] = [];
  for (const [i, pageFile] of pages.entries()) {
    const canvas = await renderToCanvas(pageFile, {
      maxSide: s.maxSide > 0 ? s.maxSide : 2600,
    });
    try {
      const ctx = canvas.getContext("2d");
      if (!ctx) throw Error("Couldn't create the image");
      const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      systems.push(...analyzePage(imageData));
    } finally {
      canvas.width = 0;
      canvas.height = 0;
    }
    progress(40 + ((i + 1) / pages.length) * 40);
  }

  const noteCount = systems
    .flat()
    .flatMap((st) => st.measures)
    .flat()
    .reduce((a, e) => a + e.notes.length, 0);
  if (!noteCount)
    throw Error(
      "No notes recognized. Try a clearer scan or a good export image of the sheet music (black on white, staff lines sharp).",
    );

  const musicxml = buildMusicXml(systems);
  progress(85);
  const base = stem(files[0]);

  if (to === "musicxml") {
    progress(100);
    return [
      new File([musicxml], `${base}.musicxml`, {
        type: "application/vnd.recordare.musicxml+xml",
      }),
    ];
  }
  if (to === "mscx") {
    const mscx = musicxmlToMscx(musicxml);
    progress(100);
    return [new File([mscx], `${base}.mscx`, { type: "text/xml" })];
  }
  if (to === "mscz") {
    const mscx = musicxmlToMscx(musicxml);
    const inner = `${base}.mscx`;
    return packText(mscx, inner, containerXml(inner), "mscz", base, progress);
  }
  const inner = `${base}.musicxml`;
  return packText(
    musicxml,
    inner,
    containerXml(inner, "application/vnd.recordare.musicxml+xml"),
    "mxl",
    base,
    progress,
  );
}
