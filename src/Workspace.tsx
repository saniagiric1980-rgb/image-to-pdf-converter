import { useState, useEffect, useRef } from "react";
import {
  ArrowRight,
  ArrowUp,
  ArrowDown,
  GripVertical,
  X,
  File,
  Download,
  Plus,
  Copy,
  LoaderCircle,
  Check,
  CircleAlert,
  FlipHorizontal2,
  ExternalLink,
} from "lucide-react";
import {
  AUDIO_EXTS,
  VIDEO_EXTS,
  defaultSettings,
  ext,
  names,
  options,
  size,
  type Settings,
  type Tool,
} from "./catalog";
import { task } from "./lib/task";
import { convert } from "./lib/convert";
import { audioInfo, type AudioInfo } from "./lib/audio";

const SETTINGS_KEY = "forma-settings";
const BASE64_PREVIEW_LIMIT = 2_000_000;

function save(file: globalThis.File) {
  const a = document.createElement("a");
  a.download = file.name;
  a.href = URL.createObjectURL(file);
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}

function loadSettings(): Settings {
  try {
    const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) || "{}");
    return { ...defaultSettings, ...saved };
  } catch {
    return { ...defaultSettings };
  }
}

function friendlyError(e: unknown): string {
  const msg = String((e as Error)?.message ?? e).replace(/^(Error: )+/, "").trim();
  if (/encrypt|password/i.test(msg))
    return "This file is password-protected. Remove the protection and try again.";
  if (/decode|unsupported|couldn'?t open|could not open/i.test(msg))
    return "The browser couldn't open this file. The format may be unsupported or the file damaged — try JPG, PNG, MP3, MP4 or PDF.";
  if (/corrupt|invalid.*zip|zip.*corrupt/i.test(msg))
    return "The file is damaged or is not a valid ZIP archive.";
  if (/unexpected token|json/i.test(msg))
    return "Couldn't read the JSON. Make sure the file is valid JSON.";
  // Our own error messages are complete sentences ending with "."
  if (/\s/.test(msg) && msg.endsWith(".")) return msg;
  return "Read error. Check the file format and that the file isn't corrupted.";
}

function Thumb({ file }: { file: globalThis.File }) {
  const [url, setUrl] = useState("");
  const isImage =
    file.type.startsWith("image/") || /\.(svg|avif)$/i.test(file.name);
  const isVideo =
    file.type.startsWith("video/") || VIDEO_EXTS.includes(ext(file));
  useEffect(() => {
    if (!isImage && !isVideo) return;
    const objectUrl = URL.createObjectURL(file);
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [file, isImage, isVideo]);
  if ((!isImage && !isVideo) || !url)
    return <File size={20} className="shrink-0" />;
  if (isVideo)
    return (
      <video
        className="thumb"
        src={url}
        muted
        playsInline
        preload="metadata"
        aria-hidden="true"
      />
    );
  return <img className="thumb" src={url} alt="" loading="lazy" />;
}

function formatDuration(sec: number) {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
}

/**
 * Seconds input with local text state: a plain value+parseFloat won't let
 * you type "0.5" (zero turns into empty right away). The text lives in state,
 * the number goes to settings, and the text syncs on blur.
 */
function SecondsInput({
  value,
  onChange,
  placeholder,
  ariaLabel,
}: {
  value: number;
  onChange: (n: number) => void;
  placeholder?: string;
  ariaLabel: string;
}) {
  const [text, setText] = useState(() => (value ? String(value) : ""));
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (document.activeElement !== inputRef.current)
      setText(value ? String(value) : "");
  }, [value]);
  return (
    <input
      ref={inputRef}
      type="number"
      className="numInput"
      min="0"
      step="0.1"
      value={text}
      placeholder={placeholder}
      aria-label={ariaLabel}
      onChange={(e) => {
        setText(e.target.value);
        const n = parseFloat(e.target.value);
        onChange(Number.isFinite(n) ? n : 0);
      }}
      onBlur={() => setText(value ? String(value) : "")}
    />
  );
}

function AudioInfoLine({ file }: { file: globalThis.File }) {
  const [info, setInfo] = useState<AudioInfo | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    audioInfo(file)
      .then((r) => {
        if (active) setInfo(r);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [file]);
  if (failed) return null;
  if (!info) return <p className="hint">Reading audio…</p>;
  const parts = [`Duration: ${formatDuration(info.duration)}`];
  if (info.channels > 0)
    parts.push(
      info.channels === 1
        ? "mono"
        : info.channels === 2
          ? "stereo"
          : `${info.channels} channels`,
    );
  if (info.sampleRate > 0)
    parts.push(
      `${(info.sampleRate / 1000).toFixed(1)} kHz`,
    );
  return <p className="hint audioInfoLine">{parts.join(" · ")}</p>;
}

function Preview({ file }: { file: globalThis.File }) {
  const [rows, setRows] = useState<string[][] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    task<string[][]>([file], "preview")
      .then((r) => {
        if (active) setRows(r);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [file]);
  return (
    <details className="my-4 text-sm" open>
      <summary>Preview · first sheet, up to 10 rows and 20 columns</summary>
      <div className="overflow-auto max-h-52 mt-2">
        {!rows && !failed ? (
          "Reading…"
        ) : failed || !rows?.length ? (
          "Couldn't read the table"
        ) : (
          <table>
            {rows.map((r, i) => (
              <tbody key={i}>
                <tr>
                  {r.map((s, j) => (
                    <td key={j}>{String(s)}</td>
                  ))}
                </tr>
              </tbody>
            ))}
          </table>
        )}
      </div>
    </details>
  );
}

export function Workspace({
  files,
  update,
  tool,
  pick,
  notify,
  busy,
  setBusy,
}: {
  files: globalThis.File[];
  update: (f: globalThis.File[]) => void;
  tool?: Tool;
  pick: () => void;
  notify: (s: string) => void;
  busy: boolean;
  setBusy: (b: boolean) => void;
}) {
  const actions = options(files, tool);
  const [choice, choose] = useState("");
  const [settings, setSettings] = useState<Settings>(loadSettings);
  const [results, setResults] = useState<globalThis.File[]>([]);
  const [progress, setProgress] = useState<number[]>([]);
  const [errors, setErrors] = useState<string[]>([]);
  const [code, setCode] = useState("");
  const [resultUrls, setResultUrls] = useState<string[]>([]);
  useEffect(() => {
    const urls = results.map((f) => URL.createObjectURL(f));
    setResultUrls(urls);
    return () => urls.forEach((u) => URL.revokeObjectURL(u));
  }, [results]);
  const drag = useRef(-1);

  const set = <K extends keyof Settings>(key: K, value: Settings[K]) =>
    setSettings((s) => ({ ...s, [key]: value }));

  useEffect(() => {
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    } catch {
      // private mode — settings simply won't be saved
    }
  }, [settings]);

  const fromExt = files.length ? ext(files[0]) : "";
  // By default pick the first format different from the source
  // (the same format is available manually, but shouldn't be the default).
  const to = actions.includes(choice)
    ? choice
    : !tool && files.length === 1 && fromExt === "pdf"
      ? "png"
      : (actions.find((a) => a !== fromExt) ?? actions[0]);
  const isPhotoPdf = to === "pdf" && fromExt !== "docx";
  const isPdfRender = fromExt === "pdf" && (to === "png" || to === "jpg");
  const isOcrNotation =
    ["mscz", "mscx", "mxl", "musicxml"].includes(to) &&
    ["pdf", "png", "jpg", "webp", "gif", "bmp", "avif", "svg", "heic", "heif"].includes(fromExt);
  const grouped = isPhotoPdf || to === "merge" || to === "zip" || isOcrNotation;
  const isAudio =
    AUDIO_EXTS.includes(fromExt) && (to === "mp3" || to === "wav");
  const isVideoGif = to === "gif";
  const isVideoFrame =
    VIDEO_EXTS.includes(fromExt) && (to === "jpg" || to === "png");
  const isQr = fromExt === "txt" && (to === "png" || to === "svg");
  const showQuality =
    ["jpg", "webp", "compress"].includes(to) ||
    isPhotoPdf ||
    (isPdfRender && to === "jpg") ||
    (isVideoFrame && to === "jpg");
  const showTransform =
    (["png", "jpg", "webp"].includes(to) && !isVideoFrame && !isQr) ||
    isPhotoPdf ||
    to === "favicon" ||
    to === "ico";
  // Favicon/ICO sizes are fixed — no "Size" select needed there.
  const showMaxSide =
    (showTransform && to !== "favicon" && to !== "ico") ||
    to === "compress" ||
    isVideoGif ||
    isVideoFrame ||
    isQr;

  const reset = () => {
    setResults([]);
    setProgress([]);
    setErrors([]);
    setCode("");
  };

  const filesKey = files
    .map((f) => `${f.name}:${f.size}:${f.lastModified}`)
    .join("|");
  useEffect(reset, [filesKey, to, settings]);

  function move(i: number, j: number) {
    if (i < 0 || j < 0 || j >= files.length || busy) return;
    const next = [...files];
    next.splice(j, 0, ...next.splice(i, 1));
    update(next);
  }

  async function run() {
    if (to === "merge" && files.length < 2)
      return notify("Add another PDF to merge");
    if (to === "split" && !settings.splitEach && !settings.range.trim())
      return notify("Enter page numbers, e.g. 1-3, 5");
    reset();
    setBusy(true);
    const out: globalThis.File[] = [];
    const failed: string[] = [];
    const values = files.map(() => 0);
    try {
      for (const [i, f] of files.entries()) {
        const tick = (n: number) => {
          if (grouped) values.fill(n);
          else values[i] = n;
          setProgress([...values]);
        };
        tick(5);
        await new Promise((r) => setTimeout(r, 20));
        try {
          out.push(
            ...(await convert(grouped ? files : [f], to, settings, (n) =>
              tick(5 + n * 0.9),
            )),
          );
          tick(100);
        } catch (e) {
          tick(-1);
          failed.push(`${f.name}: ${friendlyError(e)}`);
        }
        if (grouped) break;
      }
      setResults(out);
      setErrors(failed);
      if (failed.length)
        notify(
          `"Failed: ${failed.length}. Done: ${out.length}. See details below the file list."`,
        );
      if (
        to === "compress" &&
        out.length &&
        out.reduce((a, f) => a + f.size, 0) >=
          files.reduce((a, f) => a + f.size, 0)
      )
        notify("The file is already compact — couldn't shrink it, returning the original");
      if (to === "base64" && out.length === 1) {
        if (out[0].size <= BASE64_PREVIEW_LIMIT) setCode(await out[0].text());
        else
          notify(
            "The file is large: the full Base64 code is in the downloaded .txt, not shown on screen.",
          );
      }
    } finally {
      setBusy(false);
    }
  }

  async function zipAll() {
    setBusy(true);
    try {
      save((await task(results, "zip"))[0]);
    } catch {
      notify("Couldn't create the ZIP");
    } finally {
      setBusy(false);
    }
  }

  const inputTotal = files.reduce((a, f) => a + f.size, 0);
  const outputTotal = results.reduce((a, f) => a + f.size, 0);
  const savings =
    results.length && inputTotal > 0
      ? Math.round((1 - outputTotal / inputTotal) * 100)
      : null;

  const seen = new Map<string, number>();
  const keyFor = (f: globalThis.File) => {
    const base = `${f.name}-${f.size}-${f.lastModified}`;
    const n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    return `${base}#${n}`;
  };

  return (
    <section className="workspace panel">
      <fieldset disabled={busy} className="min-w-0">
        <div className="flex justify-between items-center mb-3">
          <strong>
            Files · {files.length}
            <small className="fileTotal">total {size(inputTotal)}</small>
          </strong>
          <button type="button" className="link flex items-center gap-1" onClick={pick}>
            <Plus size={17} />
            Add
          </button>
        </div>
        <div className="max-h-72 overflow-auto">
          {files.map((f, i) => (
            <div
              key={keyFor(f)}
              className="fileRow"
              draggable={!busy}
              onDragStart={(e) => {
                e.dataTransfer.setData("text/plain", String(i));
                e.dataTransfer.effectAllowed = "move";
                drag.current = i;
              }}
              onDragEnd={() => (drag.current = -1)}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                if (drag.current >= 0) {
                  e.stopPropagation();
                  e.preventDefault();
                  move(drag.current, i);
                  drag.current = -1;
                }
              }}
            >
              {files.length > 1 ? (
                <GripVertical size={17} className="shrink-0" />
              ) : null}
              <Thumb file={f} />
              <div className="flex-1 min-w-0">
                <div className="truncate">{f.name}</div>
                <small>
                  {size(f.size)}{" "}
                  {to === "compress" &&
                    results.length === files.length &&
                    progress[i] !== -1 &&
                    `→ ${size(results[i].size)}`}{" "}
                  {progress[i] === -1
                    ? " · Error"
                    : progress[i]
                      ? " · " + Math.round(progress[i]) + "%"
                      : ""}
                </small>
                {progress[i] > 0 && (
                  <progress value={Math.round(progress[i])} max="100" />
                )}
              </div>
              {files.length > 1 && (
                <>
                  <button
                    type="button"
                    title="Up"
                    aria-label="Move file up"
                    disabled={!i || busy}
                    onClick={() => move(i, i - 1)}
                  >
                    <ArrowUp size={17} />
                  </button>
                  <button
                    type="button"
                    title="Down"
                    aria-label="Move file down"
                    disabled={i === files.length - 1 || busy}
                    onClick={() => move(i, i + 1)}
                  >
                    <ArrowDown size={17} />
                  </button>
                </>
              )}
              <button
                type="button"
                title="Delete"
                aria-label={`Delete file ${f.name}`}
                onClick={() => update(files.filter((_, j) => j !== i))}
              >
                <X size={18} />
              </button>
            </div>
          ))}
        </div>

        {["xlsx", "csv", "tsv", "json"].includes(fromExt) && (
          <Preview file={files[0]} key={filesKey} />
        )}
        {AUDIO_EXTS.includes(fromExt) && (
          <AudioInfoLine file={files[0]} key={filesKey} />
        )}

        {actions.length > 1 && (
          <div
            className="flex flex-wrap items-center gap-2 my-5"
            role="group"
            aria-label="Output format"
          >
            {actions.map((o) => (
              <button
                type="button"
                key={o}
                className={"chip " + (o === to ? "active" : "")}
                aria-pressed={o === to}
                onClick={() => choose(o)}
              >
                {names[o] || o.toUpperCase()}
              </button>
            ))}
          </div>
        )}

        <div className="settings">
          {showQuality && (
            <label>
              Quality: {settings.quality}%
              <input
                type="range"
                min="10"
                max="100"
                value={settings.quality}
                aria-label="Quality"
                onChange={(e) => set("quality", +e.target.value)}
              />
            </label>
          )}

          {showTransform && (
            <>
              <span className="settingsGroup" role="group" aria-label="Rotation">
                {[0, 90, 180, 270].map((deg) => (
                  <button
                    type="button"
                    key={deg}
                    className={"chip " + (settings.rotate === deg ? "active" : "")}
                    aria-pressed={settings.rotate === deg}
                    onClick={() => set("rotate", deg as Settings["rotate"])}
                  >
                    {deg}°
                  </button>
                ))}
              </span>
              <button
                type="button"
                className={"chip flex items-center gap-1 " + (settings.flip ? "active" : "")}
                aria-pressed={settings.flip}
                title="Flip horizontally"
                onClick={() => set("flip", !settings.flip)}
              >
                <FlipHorizontal2 size={16} /> Flip
              </button>
            </>
          )}

          {showMaxSide && (
            <label>
              Size{" "}
              <select
                value={settings.maxSide}
                aria-label="Maximum image side"
                onChange={(e) => set("maxSide", +e.target.value)}
              >
                <option value="0">
                  {isQr
                    ? "1024 px"
                    : isVideoGif
                      ? "Up to 480 px"
                      : isVideoFrame
                        ? "Up to 1280 px"
                        : "Original"}
                </option>
                <option value="4096">Up to 4096 px</option>
                <option value="3000">Up to 3000 px</option>
                <option value="1920">Up to 1920 px</option>
                <option value="1280">Up to 1280 px</option>
                <option value="800">Up to 800 px</option>
              </select>
            </label>
          )}

          {isPhotoPdf && (
            <>
              <label>
                Page size{" "}
                <select
                  value={settings.pageSize}
                  aria-label="PDF page size"
                  onChange={(e) => set("pageSize", e.target.value as Settings["pageSize"])}
                >
                  <option value="a4">A4</option>
                  <option value="letter">Letter</option>
                  <option value="fit">Fit image</option>
                </select>
              </label>
              <label>
                Orientation{" "}
                <select
                  value={settings.orientation}
                  aria-label="PDF page orientation"
                  onChange={(e) =>
                    set("orientation", e.target.value as Settings["orientation"])
                  }
                >
                  <option value="auto">Auto (by photo)</option>
                  <option value="portrait">Portrait</option>
                  <option value="landscape">Landscape</option>
                </select>
              </label>
              <label>
                Margins: {settings.margin} mm{" "}
                <input
                  type="range"
                  value={settings.margin}
                  min="0"
                  max="40"
                  aria-label="PDF margins, millimeters"
                  onChange={(e) => set("margin", +e.target.value)}
                />
              </label>
            </>
          )}

          {(isPdfRender || (isOcrNotation && fromExt === "pdf")) && (
            <label>
              Resolution{" "}
              <select
                value={settings.dpi}
                aria-label="Image resolution from PDF"
                onChange={(e) => set("dpi", +e.target.value)}
              >
                <option value="150">150 DPI — faster</option>
                <option value="200">200 DPI</option>
                <option value="300">300 DPI — print</option>
              </select>
            </label>
          )}

          {to === "split" && (
            <>
              <label>
                Pages{" "}
                <input
                  placeholder="1-3, 5"
                  value={settings.range}
                  aria-label="Page range"
                  onChange={(e) => set("range", e.target.value)}
                />
              </label>
              <label className="checkLabel">
                <input
                  type="checkbox"
                  checked={settings.splitEach}
                  onChange={(e) => set("splitEach", e.target.checked)}
                />
                Each page as a separate PDF
              </label>
            </>
          )}

          {isAudio && (
            <>
              {to === "mp3" && (
                <label>
                  MP3 bitrate{" "}
                  <select
                    value={settings.bitrate}
                    aria-label="MP3 bitrate"
                    onChange={(e) => set("bitrate", +e.target.value)}
                  >
                    <option value="128">128 kbps</option>
                    <option value="160">160 kbps</option>
                    <option value="192">192 kbps</option>
                    <option value="256">256 kbps</option>
                    <option value="320">320 kbps</option>
                  </select>
                </label>
              )}
              <label>
                Volume: {settings.volume}%
                <input
                  type="range"
                  min="10"
                  max="200"
                  step="5"
                  value={settings.volume}
                  aria-label="Volume"
                  onChange={(e) => set("volume", +e.target.value)}
                />
              </label>
              <label>
                Speed{" "}
                <select
                  value={settings.speed}
                  aria-label="Audio speed"
                  onChange={(e) => set("speed", parseFloat(e.target.value))}
                >
                  <option value="0.5">0.5×</option>
                  <option value="0.75">0.75×</option>
                  <option value="1">1×</option>
                  <option value="1.25">1.25×</option>
                  <option value="1.5">1.5×</option>
                  <option value="2">2×</option>
                </select>
              </label>
              <label className="checkLabel">
                <input
                  type="checkbox"
                  checked={settings.mono}
                  onChange={(e) => set("mono", e.target.checked)}
                />
                Convert to mono
              </label>
              <label>
                Start, sec{" "}
                <SecondsInput
                  value={settings.trimStart}
                  onChange={(n) => set("trimStart", n)}
                  placeholder="0"
                  ariaLabel="Trim start in seconds"
                />
              </label>
              <label>
                End, sec{" "}
                <SecondsInput
                  value={settings.trimEnd}
                  onChange={(n) => set("trimEnd", n)}
                  placeholder="end of file"
                  ariaLabel="Trim end in seconds"
                />
              </label>
            </>
          )}

          {isVideoGif && (
            <>
              <label>
                GIF duration{" "}
                <select
                  value={settings.videoSeconds}
                  aria-label="GIF duration"
                  onChange={(e) => set("videoSeconds", +e.target.value)}
                >
                  <option value="2">2 seconds</option>
                  <option value="3">3 seconds</option>
                  <option value="5">5 seconds</option>
                  <option value="10">10 seconds</option>
                  <option value="15">15 seconds</option>
                </select>
              </label>
              <label>
                Frames/sec{" "}
                <select
                  value={settings.videoFps}
                  aria-label="Frames per second in GIF"
                  onChange={(e) => set("videoFps", +e.target.value)}
                >
                  <option value="8">8</option>
                  <option value="12">12</option>
                  <option value="15">15</option>
                  <option value="20">20</option>
                  <option value="24">24</option>
                </select>
              </label>
            </>
          )}

          {isVideoFrame && (
            <label>
              Frame moment, sec{" "}
              <SecondsInput
                value={settings.trimStart}
                onChange={(n) => set("trimStart", n)}
                placeholder="¼ of the clip"
                ariaLabel="Frame moment in seconds"
              />
            </label>
          )}
        </div>

        {isAudio && (
          <p className="hint">
            Trimming is by seconds from the start of the file. Speed changes the tempo while keeping the pitch.
            MP3 is encoded at the selected bitrate, WAV is lossless (the file will be
            larger, but with maximum quality).
          </p>
        )}
        {isVideoGif && (
          <p className="hint">
            The GIF is built from the start of the video at the selected frame rate. The width
            defaults to up to 480 px — set a larger one in “Size” (the file will grow
            noticeably).
          </p>
        )}
        {isQr && (
          <p className="hint">
            Size sets the PNG resolution (1024 px by default). For print and
            large sizes, use 2048 px or SVG — it has infinite quality.
          </p>
        )}
        {isVideoFrame && (
          <p className="hint">
            The frame is taken at the specified moment (a quarter of the clip by default).
            The default size is up to 1280 px — set a larger one
            in “Size”.
          </p>
        )}

        {isOcrNotation && (
          <p className="hint">
            Sheet-music recognition is basic: clear black-on-white pages
            recognize best. The top staff of each system is read as treble
            clef, the staff below as bass; key signatures and accidentals
            are not read (C major), and rhythms are approximated from
            noteheads, stems and beams. For PDF pick 300 DPI for accuracy.
          </p>
        )}
        {isPhotoPdf && (
          <p className="hint">
            Original JPG and PNG files are embedded into the PDF without recompression — maximum
            quality and compact size. WebP, GIF, BMP, AVIF and SVG are converted
            at the selected quality.
          </p>
        )}
        {to === "compress" && (
          <p className="hint">
            If the file didn't shrink the first time, we retry at 75% quality
            and 60%. The set size limits the longest side.
          </p>
        )}

        {errors.length > 0 && (
          <div className="errorBox" role="alert">
            <CircleAlert size={19} className="shrink-0" />
            <div>
              <strong>Couldn't process: {errors.length}</strong>
              <ul>
                {errors.map((err) => (
                  <li key={err}>{err}</li>
                ))}
              </ul>
            </div>
          </div>
        )}

        {!results.length ? (
          <button type="button" className="primary" onClick={run} disabled={busy}>
            {busy ? (
              <>
                <LoaderCircle className="animate-spin" />
                Processing…
              </>
            ) : (
              <>
                {names[to] && !["favicon", "base64"].includes(to)
                  ? names[to]
                  : "Convert"}{" "}
                <ArrowRight size={19} />
              </>
            )}
          </button>
        ) : (
          <div>
            <div className="flex items-center gap-2 mb-3 font-semibold">
              <Check size={19} color="#23ae77" />
              Done · {results.length}{" "}
              <small>
                · {size(outputTotal)}
                {savings !== null && savings !== 0 && (
                  <>
                    {" "}
                    ·{" "}
                    {savings > 0
                      ? `${savings}% smaller than the original`
                      : `${Math.abs(savings)}% larger than the original`}
                  </>
                )}
              </small>
            </div>

            {code && (
              <div className="mb-3">
                <div className="flex gap-3">
                  <textarea
                    readOnly
                    rows={6}
                    value={
                      code.length > 4000 ? code.slice(0, 4000) + "…" : code
                    }
                    aria-label="Base64 code (partial preview)"
                  />
                  <button
                    type="button"
                    title="Copy all code"
                    aria-label="Copy the whole Base64 code"
                    onClick={() =>
                      navigator.clipboard
                        .writeText(code)
                        .then(() => notify("Code copied"))
                        .catch(() =>
                          notify("Select and copy the text manually"),
                        )
                    }
                  >
                    <Copy />
                  </button>
                </div>
                <small>
                  Total {code.length.toLocaleString("en-US")} characters. The full
                  version is in the downloaded .txt file below.
                </small>
              </div>
            )}
            <div className="max-h-64 overflow-auto mb-4">
              {results.map((f, i) => (
                <div className="fileRow w-full resultRow" key={`${f.name}-${i}`}>
                  <Thumb file={f} />
                  {resultUrls[i] ? (
                    <a
                      className="resultName truncate"
                      href={resultUrls[i]}
                      download={f.name}
                      title="Download file"
                    >
                      {f.name}
                    </a>
                  ) : (
                    <span className="truncate">{f.name}</span>
                  )}
                  <small className="ml-auto shrink-0">{size(f.size)}</small>
                  {resultUrls[i] && (
                    <>
                      <a
                        className="resultIcon"
                        href={resultUrls[i]}
                        download={f.name}
                        aria-label={`Download ${f.name}`}
                        title="Download"
                      >
                        <Download size={17} />
                      </a>
                      <button
                        type="button"
                        className="resultIcon"
                        aria-label={`Open ${f.name} in a new tab`}
                        title="Open in a new tab"
                        onClick={() =>
                          window.open(resultUrls[i], "_blank", "noopener")
                        }
                      >
                        <ExternalLink size={17} />
                      </button>
                    </>
                  )}
                </div>
              ))}
            </div>
            <p className="hint">
              Click a file name to download it right away. If the download didn't start,
              click the “open” icon and save the file from the new tab.
            </p>
            <div className="flex flex-wrap items-center gap-5">
              {results.length > 1 ? (
                <button type="button" className="primary" onClick={zipAll}>
                  <Download size={19} />
                  Download all as ZIP
                </button>
              ) : resultUrls[0] ? (
                <a
                  className="primary"
                  href={resultUrls[0]}
                  download={results[0].name}
                >
                  <Download size={19} />
                  Download file
                </a>
              ) : (
                <button
                  type="button"
                  className="primary"
                  onClick={() => save(results[0])}
                >
                  <Download size={19} />
                  Download file
                </button>
              )}
              <button type="button" className="link" onClick={reset}>
                Convert again
              </button>
            </div>
          </div>
        )}
      </fieldset>
    </section>
  );
}
