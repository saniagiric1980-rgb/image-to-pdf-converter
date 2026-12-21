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
  const msg = String((e as Error)?.message ?? e).replace(/^(Error: )+/, "");
  if (/encrypt|password|парол/i.test(msg))
    return "Файл защищён паролем. Снимите защиту и повторите.";
  if (/449|decode|не смог открыть|unsupported/i.test(msg))
    return "Браузер не смог открыть файл. Попробуйте другой формат (для HEIC с iPhone — сохраните как JPG).";
  if (/[а-яё]/i.test(msg)) return msg;
  return "Ошибка чтения. Проверьте формат и целостность файла.";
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
 * Поле ввода секунд с локальным текстом: обычный value+parseFloat не даёт
 * набрать «0.5» (ноль сразу превращается в пусто). Текст живёт в стейте,
 * в настройки уходит число, при потере фокуса текст синхронизируется.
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
  if (!info) return <p className="hint">Читаем аудио…</p>;
  const parts = [`Длительность: ${formatDuration(info.duration)}`];
  if (info.channels > 0)
    parts.push(
      info.channels === 1
        ? "моно"
        : info.channels === 2
          ? "стерео"
          : `${info.channels} канала`,
    );
  if (info.sampleRate > 0)
    parts.push(
      `${(info.sampleRate / 1000).toFixed(1).replace(".", ",")} кГц`,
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
      <summary>Предпросмотр · первый лист, до 10 строк и 20 столбцов</summary>
      <div className="overflow-auto max-h-52 mt-2">
        {!rows && !failed ? (
          "Чтение…"
        ) : failed || !rows?.length ? (
          "Не удалось прочитать таблицу"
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
      // приватный режим — настройки просто не сохранятся
    }
  }, [settings]);

  const fromExt = files.length ? ext(files[0]) : "";
  // По умолчанию выбираем первый формат, отличный от исходного
  // (тот же формат доступен вручную, но не должен быть дефолтом).
  const to = actions.includes(choice)
    ? choice
    : !tool && files.length === 1 && fromExt === "pdf"
      ? "png"
      : (actions.find((a) => a !== fromExt) ?? actions[0]);
  const isPhotoPdf = to === "pdf" && fromExt !== "docx";
  const isPdfRender = fromExt === "pdf" && (to === "png" || to === "jpg");
  const grouped = isPhotoPdf || to === "merge" || to === "zip";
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
  // Для favicon/ICO размеры фиксированы — селект «Размер» там не нужен.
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
      return notify("Добавьте ещё один PDF для объединения");
    if (to === "split" && !settings.splitEach && !settings.range.trim())
      return notify("Введите номера страниц, например 1-3, 5");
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
          `Не удалось: ${failed.length}. Успешно: ${out.length}. Детали — под списком файлов.`,
        );
      if (
        to === "compress" &&
        out.length &&
        out.reduce((a, f) => a + f.size, 0) >=
          files.reduce((a, f) => a + f.size, 0)
      )
        notify("Файл уже компактный — уменьшить не удалось, возвращаем оригинал");
      if (to === "base64" && out.length === 1) {
        if (out[0].size <= BASE64_PREVIEW_LIMIT) setCode(await out[0].text());
        else
          notify(
            "Файл большой: полный Base64 — в скачанном .txt, на экран не выводим.",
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
      notify("Ошибка создания ZIP");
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
            Файлы · {files.length}
            <small className="fileTotal">всего {size(inputTotal)}</small>
          </strong>
          <button type="button" className="link flex items-center gap-1" onClick={pick}>
            <Plus size={17} />
            Добавить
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
                    ? " · Ошибка"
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
                    title="Выше"
                    aria-label="Переместить файл выше"
                    disabled={!i || busy}
                    onClick={() => move(i, i - 1)}
                  >
                    <ArrowUp size={17} />
                  </button>
                  <button
                    type="button"
                    title="Ниже"
                    aria-label="Переместить файл ниже"
                    disabled={i === files.length - 1 || busy}
                    onClick={() => move(i, i + 1)}
                  >
                    <ArrowDown size={17} />
                  </button>
                </>
              )}
              <button
                type="button"
                title="Удалить"
                aria-label={`Удалить файл ${f.name}`}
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
            aria-label="Формат результата"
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
              Качество: {settings.quality}%
              <input
                type="range"
                min="10"
                max="100"
                value={settings.quality}
                aria-label="Качество"
                onChange={(e) => set("quality", +e.target.value)}
              />
            </label>
          )}

          {showTransform && (
            <>
              <span className="settingsGroup" role="group" aria-label="Поворот">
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
                title="Отразить по горизонтали"
                onClick={() => set("flip", !settings.flip)}
              >
                <FlipHorizontal2 size={16} /> Отразить
              </button>
            </>
          )}

          {showMaxSide && (
            <label>
              Размер{" "}
              <select
                value={settings.maxSide}
                aria-label="Максимальная сторона изображения"
                onChange={(e) => set("maxSide", +e.target.value)}
              >
                <option value="0">Оригинал</option>
                <option value="4096">До 4096 px</option>
                <option value="3000">До 3000 px</option>
                <option value="1920">До 1920 px</option>
                <option value="1280">До 1280 px</option>
                <option value="800">До 800 px</option>
              </select>
            </label>
          )}

          {isPhotoPdf && (
            <>
              <label>
                Размер страниц{" "}
                <select
                  value={settings.pageSize}
                  aria-label="Размер страниц PDF"
                  onChange={(e) => set("pageSize", e.target.value as Settings["pageSize"])}
                >
                  <option value="a4">A4</option>
                  <option value="letter">Letter</option>
                  <option value="fit">По изображению</option>
                </select>
              </label>
              <label>
                Ориентация{" "}
                <select
                  value={settings.orientation}
                  aria-label="Ориентация страниц PDF"
                  onChange={(e) =>
                    set("orientation", e.target.value as Settings["orientation"])
                  }
                >
                  <option value="auto">Авто (по фото)</option>
                  <option value="portrait">Портретная</option>
                  <option value="landscape">Альбомная</option>
                </select>
              </label>
              <label>
                Поля: {settings.margin} мм{" "}
                <input
                  type="range"
                  value={settings.margin}
                  min="0"
                  max="40"
                  aria-label="Поля в PDF, миллиметры"
                  onChange={(e) => set("margin", +e.target.value)}
                />
              </label>
            </>
          )}

          {isPdfRender && (
            <label>
              Разрешение{" "}
              <select
                value={settings.dpi}
                aria-label="Разрешение изображений из PDF"
                onChange={(e) => set("dpi", +e.target.value)}
              >
                <option value="150">150 DPI — быстрее</option>
                <option value="200">200 DPI</option>
                <option value="300">300 DPI — печать</option>
              </select>
            </label>
          )}

          {to === "split" && (
            <>
              <label>
                Страницы{" "}
                <input
                  placeholder="1-3, 5"
                  value={settings.range}
                  aria-label="Диапазон страниц"
                  onChange={(e) => set("range", e.target.value)}
                />
              </label>
              <label className="checkLabel">
                <input
                  type="checkbox"
                  checked={settings.splitEach}
                  onChange={(e) => set("splitEach", e.target.checked)}
                />
                Каждая страница — отдельный PDF
              </label>
            </>
          )}

          {isAudio && (
            <>
              {to === "mp3" && (
                <label>
                  Битрейт MP3{" "}
                  <select
                    value={settings.bitrate}
                    aria-label="Битрейт MP3"
                    onChange={(e) => set("bitrate", +e.target.value)}
                  >
                    <option value="128">128 кбит/с</option>
                    <option value="160">160 кбит/с</option>
                    <option value="192">192 кбит/с</option>
                    <option value="256">256 кбит/с</option>
                    <option value="320">320 кбит/с</option>
                  </select>
                </label>
              )}
              <label>
                Громкость: {settings.volume}%
                <input
                  type="range"
                  min="10"
                  max="200"
                  step="5"
                  value={settings.volume}
                  aria-label="Громкость"
                  onChange={(e) => set("volume", +e.target.value)}
                />
              </label>
              <label>
                Скорость{" "}
                <select
                  value={settings.speed}
                  aria-label="Скорость аудио"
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
                Сделать моно
              </label>
              <label>
                Начало, сек{" "}
                <SecondsInput
                  value={settings.trimStart}
                  onChange={(n) => set("trimStart", n)}
                  placeholder="0"
                  ariaLabel="Начало обрезки в секундах"
                />
              </label>
              <label>
                Конец, сек{" "}
                <SecondsInput
                  value={settings.trimEnd}
                  onChange={(n) => set("trimEnd", n)}
                  placeholder="конец файла"
                  ariaLabel="Конец обрезки в секундах"
                />
              </label>
            </>
          )}

          {isVideoGif && (
            <>
              <label>
                Длительность GIF{" "}
                <select
                  value={settings.videoSeconds}
                  aria-label="Длительность GIF"
                  onChange={(e) => set("videoSeconds", +e.target.value)}
                >
                  <option value="2">2 секунды</option>
                  <option value="3">3 секунды</option>
                  <option value="5">5 секунд</option>
                  <option value="10">10 секунд</option>
                  <option value="15">15 секунд</option>
                </select>
              </label>
              <label>
                Кадры/сек{" "}
                <select
                  value={settings.videoFps}
                  aria-label="Кадры в секунду в GIF"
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
              Момент кадра, сек{" "}
              <SecondsInput
                value={settings.trimStart}
                onChange={(n) => set("trimStart", n)}
                placeholder="¼ ролика"
                ariaLabel="Момент кадра в секундах"
              />
            </label>
          )}
        </div>

        {isAudio && (
          <p className="hint">
            Обрезка — по секундам от начала файла. Скорость меняет и высоту тона.
            MP3 кодируется выбранным битрейтом, WAV — без потерь (файл получится
            больше, зато максимальное качество).
          </p>
        )}
        {isVideoGif && (
          <p className="hint">
            GIF собирается из начала видео с выбранной частотой кадров. Ширина по
            умолчанию — до 480 px, больше можно задать в «Размере» (файл заметно
            вырастет).
          </p>
        )}
        {isQr && (
          <p className="hint">
            Размер задаёт разрешение PNG (по умолчанию 1024 px). Для печати и
            больших размеров берите 2048 px или SVG — он бесконечного качества.
          </p>
        )}
        {isVideoFrame && (
          <p className="hint">
            Кадр берётся из указанного момента (по умолчанию — четверть
            ролика). Размер по умолчанию — до 1280 px, больше можно задать
            в «Размере».
          </p>
        )}

        {isPhotoPdf && (
          <p className="hint">
            Оригинальные JPG и PNG встраиваются в PDF без пережатия — максимальное
            качество и компактный размер. WebP, GIF, BMP, AVIF и SVG конвертируются
            с выбранным качеством.
          </p>
        )}
        {to === "compress" && (
          <p className="hint">
            Если с первого раза файл не уменьшился, пробуем ещё раз с качеством 75%
            и 60%. Заданный размер задаёт ограничение длинной стороны.
          </p>
        )}

        {errors.length > 0 && (
          <div className="errorBox" role="alert">
            <CircleAlert size={19} className="shrink-0" />
            <div>
              <strong>Не удалось обработать: {errors.length}</strong>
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
                Обработка…
              </>
            ) : (
              <>
                {names[to] && !["favicon", "base64"].includes(to)
                  ? names[to]
                  : "Конвертировать"}{" "}
                <ArrowRight size={19} />
              </>
            )}
          </button>
        ) : (
          <div>
            <div className="flex items-center gap-2 mb-3 font-semibold">
              <Check size={19} color="#23ae77" />
              Готово · {results.length}{" "}
              <small>
                · {size(outputTotal)}
                {savings !== null && savings !== 0 && (
                  <>
                    {" "}
                    ·{" "}
                    {savings > 0
                      ? `на ${savings}% меньше исходного`
                      : `на ${Math.abs(savings)}% больше исходного`}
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
                    aria-label="Код Base64 (показана часть)"
                  />
                  <button
                    type="button"
                    title="Копировать весь код"
                    aria-label="Копировать весь код Base64"
                    onClick={() =>
                      navigator.clipboard
                        .writeText(code)
                        .then(() => notify("Код скопирован"))
                        .catch(() =>
                          notify("Выделите и скопируйте текст вручную"),
                        )
                    }
                  >
                    <Copy />
                  </button>
                </div>
                <small>
                  Всего {code.length.toLocaleString("ru-RU")} символов. Полная
                  версия — в скачанном .txt файле ниже.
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
                      title="Скачать файл"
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
                        aria-label={`Скачать ${f.name}`}
                        title="Скачать"
                      >
                        <Download size={17} />
                      </a>
                      <button
                        type="button"
                        className="resultIcon"
                        aria-label={`Открыть ${f.name} в новой вкладке`}
                        title="Открыть в новой вкладке"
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
              Клик по имени файла — сразу скачать. Если загрузка не началась,
              нажмите значок «открыть» и сохраните файл из новой вкладки.
            </p>
            <div className="flex flex-wrap items-center gap-5">
              {results.length > 1 ? (
                <button type="button" className="primary" onClick={zipAll}>
                  <Download size={19} />
                  Скачать всё в ZIP
                </button>
              ) : resultUrls[0] ? (
                <a
                  className="primary"
                  href={resultUrls[0]}
                  download={results[0].name}
                >
                  <Download size={19} />
                  Скачать файл
                </a>
              ) : (
                <button
                  type="button"
                  className="primary"
                  onClick={() => save(results[0])}
                >
                  <Download size={19} />
                  Скачать файл
                </button>
              )}
              <button type="button" className="link" onClick={reset}>
                Повторить
              </button>
            </div>
          </div>
        )}
      </fieldset>
    </section>
  );
}
