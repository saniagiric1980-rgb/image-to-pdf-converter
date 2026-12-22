import JSZip from "jszip";
import { ext, stem, type Progress } from "../catalog";

/**
 * Notation formats are ZIP containers with XML inside:
 *  .mscz  = MuseScore: .mscx (XML) + META-INF/container.xml
 *  .mxl   = MusicXML compressed: .musicxml + META-INF/container.xml
 *
 * Conversions within a pair (.mscz↔.mscx, .mxl↔.musicxml) are done by
 * unpacking/repacking with zero data loss. Cross-conversions between
 * MuseScore and MusicXML (.mscx↔.musicxml and their containers) go
 * through a shared note model: pitches (MIDI + tpc), rhythms with dots
 * and simple tuplets, multiple voices/staves/parts, clefs, key and time
 * signatures, plus ties, beams, explicit accidentals, common
 * articulations, dynamics, slurs, lyrics and grace notes. Layout and
 * fonts are not preserved in cross-conversions.
 */

const DIV = 480; // MusicXML divisions per quarter note in generated files

interface Tuplet {
  actual: number;
  normal: number;
}
interface NNote {
  pitch: number; // MIDI
  tpc: number; // tonal pitch class (C=14) — keeps enharmonic spelling
  tieStart?: boolean;
  tieStop?: boolean;
  accidental?: string; // canonical MusicXML name: sharp, flat, natural, double-sharp, flat-flat…
  slurStart?: boolean;
  slurStop?: boolean;
  lyrics?: string[]; // one entry per verse
  // Emit-time scratch (set by emitMscx, never parsed):
  slurNextFrac?: string;
  slurPrevFrac?: string;
}
interface NEvent {
  rest: boolean;
  notes: NNote[];
  type: string; // canonical MusicXML type: quarter, eighth, 16th, whole…
  dots: number;
  quarters: number; // actual length in quarter notes (tuplets applied); 0 for grace notes
  tuplet?: Tuplet;
  measureRest?: boolean;
  beam?: "begin" | "continue" | "end";
  stem?: "up" | "down";
  articulations?: string[]; // canonical names (staccato, tenuto, accent…)
  dynamics?: string[]; // dynamic markings (mf, f, pp, sfz…)
  grace?: boolean;
}
interface NMeasure {
  voices: NEvent[][];
  clef?: string; // sign letter: G, F, C…
  keyFifths?: number;
  timeSig?: [number, number];
  repeatStart?: boolean;
  repeatEnd?: number; // total number of plays (2 = repeat once)
}
interface NStaff {
  name: string;
  group: number; // part index (staves of one part share a group)
  measures: NMeasure[];
}

const TYPE_QUARTERS: Record<string, number> = {
  long: 16, breve: 8, whole: 4, half: 2, quarter: 1, eighth: 0.5,
  "16th": 0.25, "32nd": 0.125, "64th": 0.0625, "128th": 0.03125,
  "256th": 0.015625,
};
// MuseScore durationType tokens (numeric in v4, names in older files)
const MSCX_TOKEN_TO_TYPE: Record<string, string> = {
  "1": "whole", "2": "half", "4": "quarter", "8": "eighth", "16": "16th",
  "32": "32nd", "64": "64th", "128": "128th", "256": "256th",
  breve: "breve", long: "long", whole: "whole", half: "half",
  quarter: "quarter", eighth: "eighth", "16th": "16th", "32nd": "32nd",
  "64th": "64th", "128th": "128th", "256th": "256th",
};
const TYPE_TO_MSCX: Record<string, string> = {
  whole: "1", half: "2", quarter: "4", eighth: "8", "16th": "16",
  "32nd": "32", "64th": "64", "128th": "128", "256th": "256",
  breve: "breve", long: "long",
};
const CLEF_LINE: Record<string, number> = { G: 2, F: 4, C: 3 };

function quartersOf(type: string, dots: number): number {
  let q = TYPE_QUARTERS[type] ?? 1;
  let add = q / 2;
  for (let i = 0; i < dots; i++) {
    q += add;
    add /= 2;
  }
  return q;
}

/** "3/4" → length in quarter notes (3), or null when not a fraction. */
function fracQuarters(s: string | null): number | null {
  const m = s?.trim().match(/^(\d+)\/(\d+)$/);
  if (!m) return null;
  const d = Number(m[2]);
  return d ? (Number(m[1]) / d) * 4 : null;
}

const STEP_SEMI: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const STEP_FIFTHS: Record<string, number> = { F: -1, C: 0, G: 1, D: 2, A: 3, E: 4, B: 5 };

function musicPitch(step: string, alter: number, octave: number): NNote {
  return {
    pitch: (octave + 1) * 12 + (STEP_SEMI[step] ?? 0) + alter,
    tpc: 14 + (STEP_FIFTHS[step] ?? 0) + 7 * alter,
  };
}

function pitchFromTpc(pitch: number, tpc: number) {
  const fifths = tpc - 14;
  const byResidue = ["C", "G", "D", "A", "E", "B", "F"];
  const step = byResidue[((fifths % 7) + 7) % 7];
  const alter = (fifths - STEP_FIFTHS[step]) / 7;
  const octave = Math.round((pitch - STEP_SEMI[step] - alter) / 12) - 1;
  return { step, alter, octave };
}

/** Fallback tpc from MIDI pitch class (sharp spelling) when tpc is absent. */
function tpcFromMidi(pitch: number): number {
  return [14, 21, 16, 23, 18, 13, 20, 15, 22, 17, 24, 19][((pitch % 12) + 12) % 12];
}

/* ---------- ties / beams / accidentals / articulations ---------- */

/** Length in whole-note units as a reduced fraction ("1/4", "3/8", "2") — MuseScore <fractions> form. */

const ALTER_TO_ACCID: Record<number, string> = {
  1: "sharp", "-1": "flat", 2: "double-sharp", "-2": "flat-flat",
};
const MSCX_SUBTYPE_TO_ACCID: Record<string, string> = {
  accidentalSharp: "sharp",
  accidentalFlat: "flat",
  accidentalNatural: "natural",
  accidentalDoubleSharp: "double-sharp",
  accidentalDoubleFlat: "flat-flat",
};
// MuseScore 3 stored the same names directly (sharp/flat/natural/…).
const ACCID_TO_MSCX_SUBTYPE: Record<string, string> = Object.fromEntries(
  Object.entries(MSCX_SUBTYPE_TO_ACCID).map(([k, v]) => [v, k]),
);

// Canonical (MusicXML) articulation name → MuseScore <Articulation name="…">.
const ARTIC_TO_MSCX: Record<string, string> = {
  staccato: "staccato",
  staccatissimo: "staccatissimo",
  tenuto: "tenuto",
  accent: "accent",
  "strong-accent": "accent",
  marcato: "marcato",
  portato: "portato",
  "breath-mark": "breath",
};
const ARTIC_GATE: Record<string, number> = {
  staccatissimo: 33, staccato: 50, portato: 67,
};
// MuseScore name → canonical when reading .mscx (identity except breath).
const MSCX_TO_ARTIC: Record<string, string> = {
  staccato: "staccato",
  staccatissimo: "staccatissimo",
  tenuto: "tenuto",
  accent: "accent",
  marcato: "marcato",
  portato: "portato",
  breath: "breath-mark",
};
const MUSICXML_ARTICS = new Set([
  "accent", "strong-accent", "staccatissimo", "staccato", "tenuto", "marcato",
]);

// Dynamic marking → MuseScore playback velocity (approximate standards).
const DYN_VELOCITY: Record<string, number> = {
  pppp: 8, ppp: 16, pp: 33, p: 49, mp: 64, mf: 80, f: 96, ff: 112,
  fff: 127, sfz: 119, sf: 119, fp: 96, rfz: 119, sfpp: 40,
};

/** Model articulations → MusicXML element names (portato expands to staccato+tenuto). */
function musicxmlArtics(list: string[] | undefined): string[] {
  const out: string[] = [];
  for (const a of list ?? []) {
    const names = a === "portato" ? ["staccato", "tenuto"] : [a];
    for (const n of names)
      if (MUSICXML_ARTICS.has(n) && !out.includes(n)) out.push(n);
  }
  return out;
}

function esc(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/* ---------------- XML helpers (no querySelector — portable) ---------------- */

function parseXml(text: string): XMLDocument {
  let doc: XMLDocument;
  try {
    doc = new DOMParser().parseFromString(text, "text/xml");
  } catch {
    throw Error("Couldn't parse the XML inside the file.");
  }
  if (!doc.documentElement || doc.getElementsByTagName("parsererror").length)
    throw Error("Couldn't parse the XML inside the file.");
  return doc;
}

function kids(el: Element, tag: string): Element[] {
  const out: Element[] = [];
  for (const n of Array.from(el.childNodes))
    if (n.nodeType === 1 && (n as Element).localName === tag)
      out.push(n as Element);
  return out;
}
function kid(el: Element, tag: string): Element | undefined {
  return kids(el, tag)[0];
}
function txt(el: Element | null | undefined, tag: string): string | null {
  if (!el) return null;
  const v = kid(el, tag)?.textContent?.trim();
  return v ? v : null;
}
function intTxt(el: Element | null | undefined, tag: string): number | null {
  const v = txt(el, tag);
  if (v === null) return null;
  const n = parseInt(v, 10);
  return Number.isFinite(n) ? n : null;
}

/* ------------------------- MusicXML → note model ------------------------- */

function parseMusicXml(text: string): NStaff[] {
  const doc = parseXml(text);
  let root: Element = doc.documentElement;
  if (root.localName === "opus") {
    const pw = doc.getElementsByTagName("score-partwise")[0];
    if (pw) root = pw as Element;
  }
  if (root.localName === "score-timewise")
    throw Error(
      "This is score-timewise MusicXML, which isn't supported. Re-export it as partwise MusicXML and try again.",
    );
  if (root.localName !== "score-partwise")
    throw Error("This doesn't look like MusicXML: no <score-partwise> tag found.");

  const names = new Map<string, string>();
  for (const list of kids(root, "part-list"))
    for (const sp of kids(list, "score-part")) {
      const id = sp.getAttribute("id");
      const nm = txt(sp, "part-name") || txt(sp, "part-abbreviation");
      if (id && nm) names.set(id, nm);
    }

  const out: NStaff[] = [];
  kids(root, "part").forEach((partEl, pi) => {
    const name = names.get(partEl.getAttribute("id") || "") || `Part ${pi + 1}`;
    let divisions = 1;
    const byStaff = new Map<number, NMeasure[]>();
    const attrDefaults: {
      mi: number;
      clef?: string;
      keyFifths?: number;
      timeSig?: [number, number];
    }[] = [];

    const ensure = (sn: number, mi: number): NMeasure => {
      let arr = byStaff.get(sn);
      if (!arr) {
        arr = [];
        byStaff.set(sn, arr);
      }
      while (arr.length <= mi) arr.push({ voices: [] });
      return arr[mi];
    };
    const voiceIdx = new Map<string, number>();
    let pendingDyn: string[] = []; // dynamics from <direction>, attach to next event
    const getVoice = (sn: number, mi: number, voice: string): NEvent[] => {
      const m = ensure(sn, mi);
      const key = `${sn}|${mi}|${voice}`;
      let idx = voiceIdx.get(key);
      if (idx === undefined) {
        idx = m.voices.length;
        voiceIdx.set(key, idx);
        m.voices.push([]);
      }
      return m.voices[idx];
    };

    kids(partEl, "measure").forEach((measureEl, mi) => {
      for (const node of Array.from(measureEl.childNodes)) {
        if (node.nodeType !== 1) continue;
        const el = node as Element;

        if (el.localName === "barline") {
          const rep = kid(el, "repeat");
          if (rep) {
            const dir = rep.getAttribute("direction");
            const meas = ensure(0, mi);
            if (dir === "forward") meas.repeatStart = true;
            if (dir === "backward") {
              const times = parseInt(rep.getAttribute("times") || "", 10);
              meas.repeatEnd = times > 0 ? times : 2;
            }
          }
          continue;
        }

        if (el.localName === "attributes") {
          const d = intTxt(el, "divisions");
          if (d) divisions = d;
          const clefEl = kid(el, "clef");
          const keyEl = kid(el, "key");
          const timeEl = kid(el, "time");
          const clef = clefEl ? (txt(clefEl, "sign") || undefined) : undefined;
          const keyFifths = keyEl ? intTxt(keyEl, "fifths") ?? undefined : undefined;
          let timeSig: [number, number] | undefined;
          if (timeEl) {
            const beats = kids(timeEl, "beats");
            const bt = intTxt(timeEl, "beat-type");
            const sum = beats.reduce(
              (a, b) => a + (parseInt(b.textContent || "0", 10) || 0),
              0,
            );
            if (sum && bt) timeSig = [sum, bt];
          }
          const staffTxt = txt(el, "staff");
          if (staffTxt) {
            const m = ensure(parseInt(staffTxt, 10) || 1, mi);
            if (clef && !m.clef) m.clef = clef;
            if (keyFifths !== undefined && m.keyFifths === undefined)
              m.keyFifths = keyFifths;
            if (timeSig && !m.timeSig) m.timeSig = timeSig;
          } else {
            attrDefaults.push({ mi, clef, keyFifths, timeSig });
          }
        } else if (el.localName === "direction") {
          const dtEl = kid(el, "direction-type");
          const dynEl = dtEl ? kid(dtEl, "dynamics") : undefined;
          if (dynEl)
            for (const d of Array.from(dynEl.childNodes))
              if (d.nodeType === 1) pendingDyn.push((d as Element).localName);
        } else if (el.localName === "note") {
          const isGrace = !!kid(el, "grace");
          const sn = intTxt(el, "staff") || 1;
          const list = getVoice(sn, mi, txt(el, "voice") || "1");
          const type = txt(el, "type") || "";
          const dots = kids(el, "dot").length;
          const dur = intTxt(el, "duration") || 0;
          const tm = kid(el, "time-modification");
          const a = tm ? intTxt(tm, "actual-notes") : null;
          const n = tm ? intTxt(tm, "normal-notes") : null;
          const tuplet: Tuplet | undefined =
            a && n ? { actual: a, normal: n } : undefined;
          let quarters = type
            ? quartersOf(type, dots)
            : divisions
              ? dur / divisions
              : 1;
          if (tuplet) quarters *= tuplet.normal / tuplet.actual;
          if (isGrace) quarters = 0; // ornaments don't consume measure time

          if (kid(el, "rest")) {
            const ev: NEvent = {
              rest: true,
              notes: [],
              type: type || "whole",
              dots,
              quarters,
              tuplet,
              measureRest: !type,
            };
            if (pendingDyn.length) {
              ev.dynamics = pendingDyn;
              pendingDyn = [];
            }
            list.push(ev);
          } else {
            const pitchEl = kid(el, "pitch");
            if (!pitchEl) continue;
            const step = txt(pitchEl, "step") || "C";
            const alter = parseFloat(txt(pitchEl, "alter") || "0") || 0;
            const octave = intTxt(pitchEl, "octave") ?? 4;
            const note = musicPitch(step, alter, octave);
            // Ties: <tie type="start|stop"/> and <notations><tied …/>
            const notationsEl = kid(el, "notations");
            let tieStart = false;
            let tieStop = false;
            const readTie = (ty: string) => {
              if (ty === "start") tieStart = true;
              if (ty === "stop") tieStop = true;
            };
            for (const t of kids(el, "tie")) readTie(t.getAttribute("type") || "");
            if (notationsEl)
              for (const t of kids(notationsEl, "tied"))
                readTie(t.getAttribute("type") || "");
            if (tieStart) note.tieStart = true;
            if (tieStop) note.tieStop = true;
            if (notationsEl)
              for (const s of kids(notationsEl, "slur")) {
                const ty = s.getAttribute("type") || "";
                if (ty === "start") note.slurStart = true;
                if (ty === "stop") note.slurStop = true;
              }
            note.accidental =
              txt(el, "accidental") || ALTER_TO_ACCID[alter] || undefined;
            const lyrics = kids(el, "lyric")
              .map((l) => txt(l, "text"))
              .filter((t): t is string => !!t);
            if (lyrics.length) note.lyrics = lyrics;
            const stemTxt = (txt(el, "stem") || "").trim();
            const stem: NEvent["stem"] =
              stemTxt === "up" || stemTxt === "down" ? stemTxt : undefined;
            // Beam (first <beam> of the note) and articulations are event-level.
            const beamTxt = (kid(el, "beam")?.textContent || "").trim();
            const beam: NEvent["beam"] =
              beamTxt === "begin" || beamTxt === "continue" || beamTxt === "end"
                ? beamTxt
                : undefined;
            let articulations: string[] | undefined;
            const articEl = notationsEl ? kid(notationsEl, "articulations") : undefined;
            if (articEl) {
              articulations = Array.from(articEl.childNodes)
                .filter((n) => n.nodeType === 1)
                .map((n) => (n as Element).localName);
              if (!articulations.length) articulations = undefined;
            }
            const last = list[list.length - 1];
            if (kid(el, "chord") && last && !last.rest) {
              last.notes.push(note);
              if (beam && !last.beam) last.beam = beam;
              if (stem && !last.stem) last.stem = stem;
              if (articulations && !last.articulations)
                last.articulations = articulations;
            } else {
              const ev: NEvent = {
                rest: false,
                notes: [note],
                type: type || "quarter",
                dots,
                quarters,
                tuplet,
                beam,
                stem,
                articulations,
                grace: isGrace || undefined,
              };
              if (pendingDyn.length) {
                ev.dynamics = pendingDyn;
                pendingDyn = [];
              }
              list.push(ev);
            }
          }
        }
        // backup / forward / direction / harmony: voices are told apart
        // by their explicit <voice>, so backup/forward need no handling.
      }
      ensure(1, mi); // every part has at least staff 1 in every measure
    });

    for (const d of attrDefaults)
      for (const arr of byStaff.values()) {
        const m = arr[d.mi];
        if (!m) continue;
        if (d.clef && !m.clef) m.clef = d.clef;
        if (d.keyFifths !== undefined && m.keyFifths === undefined)
          m.keyFifths = d.keyFifths;
        if (d.timeSig && !m.timeSig) m.timeSig = d.timeSig;
      }

    [...byStaff.keys()]
      .sort((a, b) => a - b)
      .forEach((sn) => {
        const measures = byStaff.get(sn)!;
        for (const m of measures) {
          m.voices = m.voices.filter((v) => v.length);
          if (!m.voices.length) m.voices = [[]];
        }
        out.push({ name, group: pi, measures });
      });
  });

  if (!out.length) throw Error("No parts found in the MusicXML file.");
  return out;
}

/* -------------------------- MuseScore → note model -------------------------- */

function parseMscx(text: string): NStaff[] {
  const doc = parseXml(text);
  const root = doc.documentElement;
  if (root.localName !== "museScore")
    throw Error("This doesn't look like a MuseScore file: no <museScore> tag found.");
  const score = kid(root, "Score");
  if (!score) throw Error("No <Score> found in the MuseScore file.");

  const partNames: string[] = [];
  const byStaffId = new Map<string, { name: string; group: number }>();
  kids(score, "Part").forEach((p, pi) => {
    const inst = kid(p, "Instrument");
    const nm =
      txt(inst, "trackName") || txt(inst, "longName") || `Part ${pi + 1}`;
    partNames.push(nm);
    for (const s of kids(p, "Staff")) {
      const id = s.getAttribute("id");
      if (id !== null) byStaffId.set(id, { name: nm, group: pi });
    }
  });

  // MuseScore 4.8 ties: a <Tie> inside the starting note references the
  // receiving note by <eid> (<endElement>). Collected here, resolved
  // after all staves are parsed (notes are shared object references).
  const notesByEid = new Map<string, NNote>();
  const tieStopEids: string[] = [];
  const tieStartEids: string[] = [];
  const slurPairs: [string, string][] = []; // [startEid, endEid] from <SpannerMap>
  const slurStopEids: string[] = []; // end eids from note-level <Slur> elements

  const out: NStaff[] = kids(score, "Staff").map((staffEl, si) => {
    const mapped = byStaffId.get(staffEl.getAttribute("id") || "");
    const name =
      mapped?.name ||
      partNames[Math.min(si, partNames.length - 1)] ||
      `Part ${si + 1}`;
    const group =
      mapped?.group ??
      (partNames.length ? Math.min(si, partNames.length - 1) : si);

    const measures: NMeasure[] = kids(staffEl, "Measure").map((measureEl) => {
      const meas: NMeasure = { voices: [] };
      const findAttrs = (parent: Element) => {
        if (!meas.clef) {
          const c = kid(parent, "Clef");
          if (c)
            meas.clef =
              txt(c, "concertClefType") || txt(c, "clefType") || txt(c, "transposingClefType") || undefined;
        }
        if (meas.keyFifths === undefined) {
          const k = kid(parent, "KeySig");
          const a = k ? intTxt(k, "accidental") : null;
          if (a !== null) meas.keyFifths = a;
        }
        if (!meas.timeSig) {
          const t = kid(parent, "TimeSig");
          if (t) {
            const n = intTxt(t, "sigN");
            const d = intTxt(t, "sigD");
            if (n && d) meas.timeSig = [n, d];
          }
        }
      };
      findAttrs(measureEl);
      if (kid(measureEl, "startRepeat")) meas.repeatStart = true;
      const erEl = kid(measureEl, "endRepeat");
      if (erEl) {
        const er = parseInt(erEl.textContent || "", 10);
        if (er > 0) meas.repeatEnd = er;
      }

      for (const voiceEl of kids(measureEl, "voice")) {
        findAttrs(voiceEl);
        const events: NEvent[] = [];
        const noBeam = new Set<NEvent>(); // chords with explicit <BeamMode>no</BeamMode>
        let pendingDyn: string[] = [];
        let curTuplet: Tuplet | undefined;
        let tupletLeft = 0;
        for (const node of Array.from(voiceEl.childNodes)) {
          if (node.nodeType !== 1) continue;
          const el = node as Element;
          const tag = el.localName;
          if (tag === "Dynamic") {
            const sub = (txt(el, "subtype") || "").trim();
            if (sub && DYN_VELOCITY[sub] !== undefined) pendingDyn.push(sub);
            continue;
          }
          if (tag === "Tuplet") {
            const a = intTxt(el, "actualNotes");
            const n = intTxt(el, "normalNotes");
            if (a && n) {
              curTuplet = { actual: a, normal: n };
              tupletLeft = a;
            }
            continue;
          }
          if (tag !== "Chord" && tag !== "Rest") continue;

          const dtRaw = (txt(el, "durationType") || "quarter").toLowerCase();
          const dots = intTxt(el, "dots") || 0;
          const isRest = tag === "Rest";
          const frac = fracQuarters(txt(el, "duration"));
          let type = MSCX_TOKEN_TO_TYPE[dtRaw];
          let quarters: number;
          let measureRest = false;
          if (isRest && dtRaw === "measure") {
            measureRest = true;
            type = "whole";
            quarters =
              frac ??
              (meas.timeSig ? (meas.timeSig[0] / meas.timeSig[1]) * 4 : 4);
          } else {
            if (!type) continue;
            quarters = quartersOf(type, dots);
          }
          let tuplet: Tuplet | undefined;
          if (curTuplet && tupletLeft > 0) {
            tuplet = curTuplet;
            // A tuplet chord may carry its actual <duration> fraction;
            // otherwise scale the nominal length by normal/actual.
            if (!measureRest)
              quarters =
                frac !== null ? frac : quarters * (curTuplet.normal / curTuplet.actual);
            tupletLeft--;
            if (!tupletLeft) curTuplet = undefined;
          }
          // Grace/cue chords are marked <small>1</small> and don't
          // consume measure time.
          const isGrace = !isRest && (txt(el, "small") || "").trim() === "1";
          if (isGrace) quarters = 0;

          if (isRest) {
            const ev: NEvent = { rest: true, notes: [], type, dots, quarters, tuplet, measureRest };
            if (pendingDyn.length) {
              ev.dynamics = pendingDyn;
              pendingDyn = [];
            }
            events.push(ev);
          } else {
            // Beam grouping: <BeamMode>begin|begin16|mid|end</BeamMode>
            const bm = (txt(el, "BeamMode") || "").trim();
            const beam: NEvent["beam"] = bm.startsWith("begin")
              ? "begin"
              : bm === "mid"
                ? "continue"
                : bm === "end"
                  ? "end"
                  : undefined;
            const stemTxt = (txt(el, "StemDirection") || "").trim();
            const stem: NEvent["stem"] =
              stemTxt === "up" || stemTxt === "down" ? stemTxt : undefined;
            const articulations = kids(el, "Articulation")
              .map((a) => MSCX_TO_ARTIC[a.getAttribute("name") || ""])
              .filter((a): a is string => !!a);
            const notes: NNote[] = [];
            for (const nEl of kids(el, "Note")) {
              const pitch = intTxt(nEl, "pitch");
              if (pitch === null) continue;
              const tpc = intTxt(nEl, "tpc") ?? tpcFromMidi(pitch);
              const note: NNote = { pitch, tpc };
              // Ties/slurs (MuseScore 4): <Spanner type="Tie|Slur"> with
              // <next> (start) / <prev> (stop). Legacy bare <Tie> = start.
              for (const sp of kids(nEl, "Spanner")) {
                const st = sp.getAttribute("type");
                if (st === "Tie") {
                  if (kid(sp, "next")) note.tieStart = true;
                  if (kid(sp, "prev")) note.tieStop = true;
                  if (!kid(sp, "next") && !kid(sp, "prev") && kid(sp, "Tie"))
                    note.tieStart = true;
                } else if (st === "Slur") {
                  if (kid(sp, "next")) note.slurStart = true;
                  if (kid(sp, "prev")) note.slurStop = true;
                }
              }
              // 4.8 note-level <Slur> with <endElement> (like <Tie> above).
              const slurEl = kid(nEl, "Slur");
              if (slurEl) {
                note.slurStart = true;
                const endEid = (txt(slurEl, "endElement") || "").trim();
                if (endEid) slurStopEids.push(endEid);
              }
              const lyrics = kids(nEl, "Lyrics")
                .map((l) => txt(l, "text"))
                .filter((t): t is string => !!t);
              if (lyrics.length) note.lyrics = lyrics;
              const eid = (txt(nEl, "eid") || "").trim();
              if (eid) notesByEid.set(eid, note);
              const tieEl = kid(nEl, "Tie");
              if (tieEl) {
                const endEid = (txt(tieEl, "endElement") || "").trim();
                if (endEid && eid && endEid === eid) {
                  // 4.8 native: <Tie> is hosted by the END note and
                  // names the start note via <startElement>.
                  note.tieStop = true;
                  const sEid = (txt(tieEl, "startElement") || "").trim();
                  if (sEid) tieStartEids.push(sEid);
                } else {
                  note.tieStart = true;
                  if (endEid) tieStopEids.push(endEid);
                }
              }
              // Explicit accidental: v4 <subtype>accidentalSharp</subtype>,
              // v3 <accType>sharp</accType>.
              const accEl = kid(nEl, "Accidental");
              if (accEl) {
                const sub = (txt(accEl, "subtype") || "").trim();
                const at = (txt(accEl, "accType") || "").trim();
                note.accidental =
                  MSCX_SUBTYPE_TO_ACCID[sub] ||
                  (at && !at.startsWith("slash") ? at : undefined);
              }
              notes.push(note);
            }
            // Spanners (slurs) may reference the CHORD eid rather than a
            // note eid — register the chord against its first note.
            const chordEid = (txt(el, "eid") || "").trim();
            if (chordEid && notes.length && !notesByEid.has(chordEid))
              notesByEid.set(chordEid, notes[0]);
            // MuseScore 4.8 puts <Lyrics> on the Chord (older files put
            // it inside the Note — handled in the loop above); it belongs
            // to the first note.
            const chordLyrics = kids(el, "Lyrics")
              .map((l) => txt(l, "text"))
              .filter((t): t is string => !!t);
            if (chordLyrics.length && notes.length && !notes[0].lyrics)
              notes[0].lyrics = chordLyrics;
            // SpannerMap slurs reference CHORD eids: index the chord
            // eid to its first note so pairs resolve.
            {
              const chordEid = (txt(el, "eid") || "").trim();
              if (chordEid && notes.length && !notesByEid.has(chordEid))
                notesByEid.set(chordEid, notes[0]);
            }
            if (notes.length) {
              const ev: NEvent = {
                rest: false,
                notes,
                type,
                dots,
                quarters,
                tuplet,
                beam,
                stem,
                articulations: articulations.length ? articulations : undefined,
                grace: isGrace || undefined,
              };
              if (pendingDyn.length) {
                ev.dynamics = pendingDyn;
                pendingDyn = [];
              }
              events.push(ev);
              if (bm === "no") noBeam.add(ev);
            }
          }
        }
        // MuseScore 4.8 beam groups carry only <BeamMode>begin</BeamMode>
        // on the first chord (the group is a separate <Beam> element).
        // When no explicit mid/end exists in this voice, reconstruct
        // continue/end between begins; rests, explicit "no" beams and
        // quarter-or-longer chords break a group.
        if (
          events.some((e) => e.beam === "begin") &&
          !events.some((e) => e.beam === "continue" || e.beam === "end")
        ) {
          let groupStart: NEvent | undefined;
          let prev: NEvent | undefined;
          const flush = () => {
            if (groupStart && prev && prev !== groupStart) prev.beam = "end";
            else if (groupStart) groupStart.beam = undefined; // lone flagged chord
            groupStart = undefined;
            prev = undefined;
          };
          for (const e of events) {
            if (e.rest || noBeam.has(e) || e.quarters >= 1) {
              flush();
              continue;
            }
            if (e.beam === "begin") {
              flush();
              groupStart = e;
              prev = e;
            } else if (groupStart) {
              e.beam = "continue";
              prev = e;
            }
          }
          flush();
        }
        meas.voices.push(events);
      }
      meas.voices = meas.voices.filter((v) => v.length);
      if (!meas.voices.length) meas.voices = [[]];
      return meas;
    });

    // MuseScore 4.8 slurs live in a <SpannerMap> (Score-level in 4.8,
    // sometimes inside Staff in older files), referencing notes by
    // eid — collected here and at Score level below, resolved after
    // all staves parse.
    for (const host of [staffEl, score]) {
      for (const sm of kids(host, "SpannerMap"))
        for (const sl of kids(sm, "Slur")) {
          const s = (txt(sl, "startElement") || "").trim();
          const en = (txt(sl, "endElement") || "").trim();
          if (s && en) slurPairs.push([s, en]);
        }
    }

    return { name, group, measures };
  });

  // Resolve 4.8-style tie/slur targets collected during parsing.
  for (const eid of tieStopEids) {
    const target = notesByEid.get(eid);
    if (target) target.tieStop = true;
  }
  for (const eid of tieStartEids) {
    const target = notesByEid.get(eid);
    if (target) target.tieStart = true;
  }
  for (const [s, en] of slurPairs) {
    const a = notesByEid.get(s);
    if (a) a.slurStart = true;
    const b = notesByEid.get(en);
    if (b) b.slurStop = true;
  }
  for (const eid of slurStopEids) {
    const target = notesByEid.get(eid);
    if (target) target.slurStop = true;
  }

  if (!out.length) throw Error("No staves found in the MuseScore file.");
  return out;
}

/* ------------------------------ note model → MusicXML ------------------------------ */

function groupStaves(staves: NStaff[]): Map<number, NStaff[]> {
  const byGroup = new Map<number, NStaff[]>();
  for (const s of staves) {
    const list = byGroup.get(s.group) || [];
    list.push(s);
    byGroup.set(s.group, list);
  }
  return byGroup;
}

function emitMusicXml(staves: NStaff[]): string {
  const byGroup = groupStaves(staves);
  const groupKeys = [...byGroup.keys()];
  const partList = groupKeys
    .map(
      (g, i) =>
        `<score-part id="P${i + 1}"><part-name>${esc(byGroup.get(g)![0].name)}</part-name></score-part>`,
    )
    .join("");

  const measureTotal = (m: NMeasure | undefined): number => {
    if (m?.timeSig) return (m.timeSig[0] / m.timeSig[1]) * 4;
    if (!m) return 4;
    let mx = 0;
    for (const v of m.voices)
      mx = Math.max(mx, v.reduce((a, e) => a + e.quarters, 0));
    return mx || 4;
  };

  const noteXml = (e: NEvent, voice: number, staffNo?: number) => {
    const dur = Math.max(
      1,
      Math.round((e.grace ? quartersOf(e.type, e.dots) : e.quarters) * DIV),
    );
    const dotsXml = e.measureRest ? "" : "<dot/>".repeat(e.dots);
    const tmXml = e.tuplet
      ? `<time-modification><actual-notes>${e.tuplet.actual}</actual-notes><normal-notes>${e.tuplet.normal}</normal-notes></time-modification>`
      : "";
    const staffXml = staffNo ? `<staff>${staffNo}</staff>` : "";
    const beamXml = !e.rest && e.beam ? `<beam number="1">${e.beam}</beam>` : "";
    const stemXml = !e.rest && e.stem ? `<stem>${e.stem}</stem>` : "";
    const articNames = musicxmlArtics(e.articulations);
    const articXml = articNames.length
      ? `<articulations>${articNames.map((a) => `<${a}/>`).join("")}</articulations>`
      : "";
    const dynNames = (e.dynamics ?? []).filter((d) => DYN_VELOCITY[d] !== undefined);
    const directionXml = dynNames.length
      ? `<direction><direction-type><dynamics>${dynNames.map((d) => `<${d}/>`).join("")}</dynamics></direction-type></direction>`
      : "";
    if (e.rest)
      return `${directionXml}<note><rest${e.measureRest ? ' measure="yes"' : ""}/><duration>${dur}</duration><voice>${voice}</voice><type>${e.measureRest ? "whole" : e.type}</type>${dotsXml}${tmXml}${staffXml}</note>`;
    return (
      directionXml +
      e.notes
        .map((n, ni) => {
          const { step, alter, octave } = pitchFromTpc(n.pitch, n.tpc);
          const tieXml = `${n.tieStop ? '<tie type="stop"/>' : ""}${n.tieStart ? '<tie type="start"/>' : ""}`;
          const accXml = n.accidental ? `<accidental>${n.accidental}</accidental>` : "";
          const tiedXml = `${n.tieStop ? '<tied type="stop"/>' : ""}${n.tieStart ? '<tied type="start"/>' : ""}`;
          const slurXml = `${n.slurStop ? '<slur type="stop" number="1"/>' : ""}${n.slurStart ? '<slur type="start" number="1"/>' : ""}`;
          const notationsXml =
            tiedXml || slurXml || articXml
              ? `<notations>${tiedXml}${slurXml}${articXml}</notations>`
              : "";
          const lyricXml = (n.lyrics ?? [])
            .map((t, li) => `<lyric number="${li + 1}"><text>${esc(t)}</text></lyric>`)
            .join("");
          return `<note>${e.grace ? "<grace/>" : ""}${ni > 0 ? "<chord/>" : ""}<pitch><step>${step}</step>${alter ? `<alter>${alter}</alter>` : ""}<octave>${octave}</octave></pitch><duration>${dur}</duration>${tieXml}<voice>${voice}</voice><type>${e.type}</type>${dotsXml}${accXml}${tmXml}${stemXml}${staffXml}${beamXml}${notationsXml}${lyricXml}</note>`;
        })
        .join("")
    );
  };

  const partsXml = groupKeys
    .map((g, gi) => {
      const list = byGroup.get(g)!;
      const maxM = Math.max(1, ...list.map((s) => s.measures.length));
      let measuresXml = "";
      for (let mi = 0; mi < maxM; mi++) {
        let inner = "";
        list.forEach((st, si) => {
          const m = st.measures[mi];
          if (si > 0)
            inner += `<backup><duration>${Math.round(measureTotal(list[si - 1].measures[mi]) * DIV)}</duration></backup>`;
          const attrs: string[] = [];
          if (mi === 0) {
            attrs.push(`<divisions>${DIV}</divisions>`);
            if (list.length > 1 && si === 0)
              attrs.push(`<staves>${list.length}</staves>`);
          }
          if (m?.keyFifths !== undefined)
            attrs.push(`<key><fifths>${m.keyFifths}</fifths></key>`);
          if (m?.timeSig)
            attrs.push(
              `<time><beats>${m.timeSig[0]}</beats><beat-type>${m.timeSig[1]}</beat-type></time>`,
            );
          const clef = m?.clef || (mi === 0 ? (si === 0 ? "G" : "F") : undefined);
          if (clef)
            attrs.push(
              `<clef><sign>${esc(clef)}</sign><line>${CLEF_LINE[clef] ?? 2}</line></clef>`,
            );
          if (attrs.length) inner += `<attributes>${attrs.join("")}</attributes>`;

          const staffNo = list.length > 1 ? si + 1 : undefined;
          const voices = m?.voices?.length ? m.voices : [[]];
          let anyEvent = false;
          voices.forEach((voiceEvents, vi) => {
            for (const e of voiceEvents) {
              anyEvent = true;
              inner += noteXml(e, vi + 1, staffNo);
            }
          });
          if (!anyEvent)
            inner += noteXml(
              { rest: true, notes: [], type: "whole", dots: 0, quarters: measureTotal(m), measureRest: true },
              1,
              staffNo,
            );
        });
        const rm = list[0]?.measures[mi];
        const leftBar = rm?.repeatStart
          ? `<barline location="left"><bar-style>heavy-light</bar-style><repeat direction="forward"/></barline>`
          : "";
        const rightBar = rm?.repeatEnd
          ? `<barline location="right"><bar-style>light-heavy</bar-style><repeat direction="backward"${
              rm.repeatEnd !== 2 ? ` times="${rm.repeatEnd}"` : ""
            }/></barline>`
          : "";
        measuresXml += `<measure number="${mi + 1}">${leftBar}${inner}${rightBar}</measure>`;
      }
      return `<part id="P${gi + 1}">${measuresXml}</part>`;
    })
    .join("");

  return (
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">\n` +
    `<score-partwise version="4.0"><part-list>${partList}</part-list>${partsXml}</score-partwise>`
  );
}

/* ------------------------------ note model → MuseScore ------------------------------ */

function emitMscx(staves: NStaff[]): string {
  const byGroup = groupStaves(staves);
  const groupKeys = [...byGroup.keys()];
  let nextId = 0;
  const ids = new Map<NStaff, number>();
  for (const g of groupKeys)
    for (const s of byGroup.get(g)!) ids.set(s, nextId++);

  const partsXml = groupKeys
    .map((g) => {
      const list = byGroup.get(g)!;
      const staffRefs = list
        .map(
          (s) =>
            `<Staff id="${ids.get(s)}"><StaffType><name>Standard</name></StaffType></Staff>`,
        )
        .join("");
      return `<Part>${staffRefs}<Instrument><longName>${esc(list[0].name)}</longName><trackName>${esc(list[0].name)}</trackName><Channel><program value="0"/></Channel></Instrument></Part>`;
    })
    .join("");

  // MuseScore 4.8 spanners reference elements by <eid>: assign eids
  // to every chord/note, resolve tie pairing (native form hosts
  // <Tie> on the END note) and slur pairing (Score-level SpannerMap
  // referencing chords).
  let eidCounter = 0;
  const freshEid = () => `e${eidCounter++}`;
  const noteEid = new Map<NNote, string>();
  const chordEid = new Map<NEvent, string>();
  const tieFrom = new Map<NNote, NNote>(); // end note -> start note
  const slurPairsEmit: { s: string; e: string; track: number }[] = [];
  for (const st of staves) {
    const tieQueues = new Map<number, NNote[]>();
    const slurQueues = new Map<number, { eid: string; ni: number }[]>();
    for (const m of st.measures) {
      m.voices.forEach((voiceEvents, vi) => {
        if (!tieQueues.has(vi)) tieQueues.set(vi, []);
        if (!slurQueues.has(vi)) slurQueues.set(vi, []);
        const openTies = tieQueues.get(vi)!;
        const openSlurs = slurQueues.get(vi)!;
        for (const e of voiceEvents) {
          const ceid = freshEid();
          chordEid.set(e, ceid);
          e.notes.forEach((n, ni) => {
            noteEid.set(n, freshEid());
            if (n.tieStop) {
              const at = openTies.findIndex(
                (o) => o.pitch === n.pitch && o.tpc === n.tpc,
              );
              const from =
                at >= 0 ? openTies.splice(at, 1)[0] : openTies.shift();
              if (from) tieFrom.set(n, from);
            }
            if (n.tieStart) openTies.push(n);
            if (n.slurStart) openSlurs.push({ eid: ceid, ni });
            if (n.slurStop) {
              const at = openSlurs.findIndex((o) => o.ni === ni);
              const start =
                at >= 0 ? openSlurs.splice(at, 1)[0] : openSlurs.shift();
              if (start) slurPairsEmit.push({ s: start.eid, e: ceid, track: vi });
            }
          });
        }
      });
    }
  }

  const eventXml = (e: NEvent, m: NMeasure, prevQuarters: number) => {
    const dynXml = (e.dynamics ?? [])
      .filter((d) => DYN_VELOCITY[d] !== undefined)
      .map(
        (d) =>
          `<Dynamic><subtype>${d}</subtype><velocity>${DYN_VELOCITY[d]}</velocity></Dynamic>`,
      )
      .join("");
    if (e.rest) {
      if (e.measureRest) {
        const ts = m.timeSig ? `${m.timeSig[0]}/${m.timeSig[1]}` : "4/4";
        return `${dynXml}<Rest><durationType>measure</durationType><duration>${ts}</duration></Rest>`;
      }
      return `${dynXml}<Rest><durationType>${TYPE_TO_MSCX[e.type] || "4"}</durationType>${e.dots ? `<dots>${e.dots}</dots>` : ""}</Rest>`;
    }
    const beamXml = e.beam
      ? `<BeamMode>${e.beam === "begin" ? "begin" : e.beam === "continue" ? "mid" : "end"}</BeamMode>`
      : "";
    const graceXml = e.grace ? "<small>1</small>" : "";
    void prevQuarters;
    const notes = e.notes
      .map((n) => {
        // 4.8 native ties: <Tie> hosted by the END note, referencing
        // both notes by eid. Slurs live in the Score SpannerMap.
        const eid = noteEid.get(n) ?? freshEid();
        let tieXml = "";
        if (n.tieStop) {
          const from = tieFrom.get(n);
          tieXml = `<Tie>${
            from ? `<startElement>${noteEid.get(from)}</startElement>` : ""
          }<endElement>${eid}</endElement><eid>${freshEid()}</eid></Tie>`;
        }
        const acc =
          n.accidental && ACCID_TO_MSCX_SUBTYPE[n.accidental]
            ? `<Accidental><subtype>${ACCID_TO_MSCX_SUBTYPE[n.accidental]}</subtype></Accidental>`
            : "";
        const lyrics = (n.lyrics ?? [])
          .map((t) => `<Lyrics><text>${esc(t)}</text></Lyrics>`)
          .join("");
        return `<Note><eid>${eid}</eid>${tieXml}<pitch>${n.pitch}</pitch><tpc>${n.tpc}</tpc>${acc}${lyrics}</Note>`;
      })
      .join("");
    const artics = (e.articulations ?? [])
      .map((a) => ARTIC_TO_MSCX[a])
      .filter((a): a is string => !!a)
      .map(
        (name) =>
          `<Articulation name="${name}"><velocity>100</velocity><gateTime>${ARTIC_GATE[name] ?? 95}</gateTime></Articulation>`,
      )
      .join("");
    const stemXml = e.stem ? `<StemDirection>${e.stem}</StemDirection>` : "";
    return `${dynXml}<Chord><eid>${chordEid.get(e) ?? freshEid()}</eid>${beamXml}${graceXml}<durationType>${TYPE_TO_MSCX[e.type] || "4"}</durationType>${e.dots ? `<dots>${e.dots}</dots>` : ""}${stemXml}${notes}${artics}</Chord>`;
  };

  const staffXml = staves
    .map((st) => {
      const staffIndex = byGroup.get(st.group)!.indexOf(st);
      const measures = st.measures
        .map((m, mi) => {
          let tupletNo = 0;
          const voices = m.voices
            .map((voiceEvents, vi) => {
              let prefix = "";
              if (vi === 0) {
                const clef = m.clef || (mi === 0 ? (staffIndex === 0 ? "G" : "F") : undefined);
                if (clef)
                  prefix += `<Clef><concertClefType>${esc(clef)}</concertClefType><transposingClefType>${esc(clef)}</transposingClefType></Clef>`;
                if (m.keyFifths !== undefined)
                  prefix += `<KeySig><accidental>${m.keyFifths}</accidental></KeySig>`;
                if (m.timeSig)
                  prefix += `<TimeSig><sigN>${m.timeSig[0]}</sigN><sigD>${m.timeSig[1]}</sigD></TimeSig>`;
              }
              let body = "";
              let prevTuplet: Tuplet | undefined;
              let prevQuarters = 0;
              for (const e of voiceEvents) {
                const sameTuplet =
                  e.tuplet &&
                  prevTuplet &&
                  e.tuplet.actual === prevTuplet.actual &&
                  e.tuplet.normal === prevTuplet.normal;
                if (e.tuplet && !sameTuplet) {
                  tupletNo++;
                  body += `<Tuplet><number>${tupletNo}</number><normalNotes>${e.tuplet.normal}</normalNotes><actualNotes>${e.tuplet.actual}</actualNotes><baseLen>${esc(e.type)}</baseLen></Tuplet>`;
                }
                prevTuplet = e.tuplet;
                body += eventXml(e, m, prevQuarters);
                prevQuarters = e.quarters;
              }
              if (!prefix && !body)
                body = `<Rest><durationType>measure</durationType><duration>${m.timeSig ? `${m.timeSig[0]}/${m.timeSig[1]}` : "4/4"}</duration></Rest>`;
              return `<voice>${prefix}${body}</voice>`;
            })
            .join("");
          const sr = m?.repeatStart ? "<startRepeat/>" : "";
          const er = m?.repeatEnd ? `<endRepeat>${m.repeatEnd}</endRepeat>` : "";
          return `<Measure>${sr}${er}${voices}</Measure>`;
        })
        .join("");
      return `<Staff id="${ids.get(st)}">${measures}</Staff>`;
    })
    .join("");

  const spannerMapXml = slurPairsEmit.length
    ? `<SpannerMap>${slurPairsEmit
        .map(
          (pr) =>
            `<Slur><startElement>${pr.s}</startElement><endElement>${pr.e}</endElement><eid>${freshEid()}</eid><track>${pr.track}</track></Slur>`,
        )
        .join("")}</SpannerMap>`
    : "";
  return `<?xml version="1.0" encoding="UTF-8"?>\n<museScore version="4.60"><programVersion>4.6.0</programVersion><Score><Division>480</Division>${partsXml}${staffXml}${spannerMapXml}</Score></museScore>`;
}

/* ------------------------------ containers ------------------------------ */

export function containerXml(rootfile: string, mediaType?: string) {
  const mt = mediaType ? ` media-type="${mediaType}"` : "";
  return `<?xml version="1.0" encoding="UTF-8"?>\n<container><rootfiles><rootfile full-path="${rootfile}"${mt}/></rootfiles></container>`;
}

async function unpackText(
  file: File,
  innerExts: string[],
  progress: Progress,
): Promise<string> {
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(await file.arrayBuffer());
  } catch {
    throw Error("This doesn't look like a ZIP container. The file is corrupted or has the wrong format.");
  }
  progress(30);
  const entries = Object.values(zip.files).filter((e) => !e.dir);
  if (!entries.length) throw Error("The container is empty");

  let chosen: JSZip.JSZipObject | undefined;
  const target = entries.find((e) => /container\.xml$/i.test(e.name));
  if (target) {
    try {
      const xml = await target.async("string");
      const fullPath = xml.match(/full-path="([^"]+)"/)?.[1];
      if (fullPath) chosen = entries.find((e) => e.name === fullPath);
    } catch {
      // ignore, search by extension below
    }
  }
  if (!chosen)
    chosen = entries.find((e) =>
      innerExts.some((x) => e.name.toLowerCase().endsWith("." + x)),
    );
  if (!chosen) {
    const names = entries.slice(0, 5).map((e) => e.name).join(", ");
    throw Error(`No ${innerExts.join("/").toUpperCase()} file found inside. Contents: ${names}`);
  }
  const text = await chosen.async("string");
  progress(60);
  return text;
}

async function unpack(
  file: File,
  innerExts: string[],
  outExt: string,
  progress: Progress,
): Promise<File[]> {
  const zip = await JSZip.loadAsync(await file.arrayBuffer()).catch(() => {
    throw Error("This doesn't look like a ZIP container. The file is corrupted or has the wrong format.");
  });
  progress(30);
  const entries = Object.values(zip.files).filter((e) => !e.dir);
  if (!entries.length) throw Error("The container is empty");

  let chosen: JSZip.JSZipObject | undefined;
  const target = entries.find((e) => /container\.xml$/i.test(e.name));
  if (target) {
    try {
      const xml = await target.async("string");
      const fullPath = xml.match(/full-path="([^"]+)"/)?.[1];
      if (fullPath) chosen = entries.find((e) => e.name === fullPath);
    } catch {
      // ignore, search by extension below
    }
  }
  if (!chosen)
    chosen = entries.find((e) =>
      innerExts.some((x) => e.name.toLowerCase().endsWith("." + x)),
    );
  if (!chosen) {
    const names = entries.slice(0, 5).map((e) => e.name).join(", ");
    throw Error(`No ${innerExts.join("/").toUpperCase()} file found inside. Contents: ${names}`);
  }
  const blob = await chosen.async("blob");
  progress(100);
  return [
    new File([blob], `${stem(file)}.${outExt}`, {
      type: outExt === "mscx" ? "text/xml" : "application/vnd.recordare.musicxml+xml",
    }),
  ];
}

export async function packText(
  content: string,
  innerName: string,
  container: string,
  outExt: string,
  baseName: string,
  progress: Progress,
): Promise<File[]> {
  const zip = new JSZip();
  zip.file("META-INF/container.xml", container);
  zip.file(innerName, content);
  progress(70);
  const blob = await zip.generateAsync({ type: "blob", compression: "STORE" });
  progress(100);
  return [
    new File([blob], `${baseName}.${outExt}`, {
      type: "application/octet-stream",
    }),
  ];
}

async function mscxText(file: File, progress: Progress): Promise<string> {
  let text: string;
  if (ext(file) === "mscz") {
    text = await unpackText(file, ["mscx"], progress);
  } else {
    text = await file.text();
    progress(40);
  }
  if (!/<museScore[\s>]/i.test(text))
    throw Error("This doesn't look like a MuseScore file: no <museScore> tag found.");
  return text;
}

async function musicxmlText(file: File, progress: Progress): Promise<string> {
  let text: string;
  if (ext(file) === "mxl") {
    text = await unpackText(file, ["musicxml", "xml"], progress);
  } else {
    text = await file.text();
    progress(40);
  }
  if (!/<score-partwise[\s>]|<opus[\s>]/i.test(text)) {
    if (/<score-timewise[\s>]/i.test(text))
      throw Error(
        "This is score-timewise MusicXML, which isn't supported. Re-export it as partwise MusicXML and try again.",
      );
    throw Error("This doesn't look like MusicXML: no <score-partwise> tag found.");
  }
  return text;
}

const MUSICXML_TYPE = "application/vnd.recordare.musicxml+xml";

/** MusicXML text → MuseScore .mscx text (used by the sheet-music OCR). */
export function musicxmlToMscx(text: string): string {
  return emitMscx(parseMusicXml(text));
}

export async function convertNotation(
  file: File,
  to: string,
  progress: Progress,
): Promise<File[]> {
  const from = ext(file);
  const base = stem(file);
  const isMsc = from === "mscz" || from === "mscx";
  const isXml = from === "mxl" || from === "musicxml" || from === "xml";
  if (!isMsc && !isXml)
    throw Error(
      `${from.toUpperCase()} isn't a notation format. Use .mscz, .mscx, .mxl, .musicxml or .xml.`,
    );

  if (to === "mscx") {
    if (from === "mscz") return unpack(file, ["mscx"], "mscx", progress);
    const xml = await musicxmlText(file, progress);
    const out = emitMscx(parseMusicXml(xml));
    progress(95);
    return [new File([out], `${base}.mscx`, { type: "text/xml" })];
  }

  if (to === "musicxml") {
    if (from === "mxl") return unpack(file, ["musicxml", "xml"], "musicxml", progress);
    if (from === "xml") {
      const text = await musicxmlText(file, progress);
      progress(100);
      return [new File([text], `${base}.musicxml`, { type: MUSICXML_TYPE })];
    }
    const mscx = await mscxText(file, progress);
    const out = emitMusicXml(parseMscx(mscx));
    progress(95);
    return [new File([out], `${base}.musicxml`, { type: MUSICXML_TYPE })];
  }

  if (to === "mscz") {
    const mscx = isMsc
      ? await mscxText(file, progress)
      : emitMscx(parseMusicXml(await musicxmlText(file, progress)));
    progress(60);
    const inner = `${base}.mscx`;
    return packText(mscx, inner, containerXml(inner), "mscz", base, progress);
  }

  if (to === "mxl") {
    const xml = isXml
      ? await musicxmlText(file, progress)
      : emitMusicXml(parseMscx(await mscxText(file, progress)));
    progress(60);
    const inner = `${base}.musicxml`;
    return packText(
      xml,
      inner,
      containerXml(inner, MUSICXML_TYPE),
      "mxl",
      base,
      progress,
    );
  }

  throw Error(
    `${from.toUpperCase()} → ${to.toUpperCase()} conversion is not supported. Supported outputs: .mscz, .mscx, .mxl and .musicxml.`,
  );
}
