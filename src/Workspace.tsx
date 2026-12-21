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
} from "lucide-react";
import { ext, names, options, size, type Tool } from "./catalog";
import { task } from "./lib/task";
import { convert } from "./lib/convert";
function save(file: globalThis.File) {
  const a = document.createElement("a");
  a.download = file.name;
  a.href = URL.createObjectURL(file);
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
function Preview({ file }: { file: globalThis.File }) {
  const [rows, set] = useState<string[][]>();
  useEffect(() => {
    let active = true;
    task<string[][]>([file], "preview")
      .then((r) => {
        if (active) set(r);
      })
      .catch(() => set([]));
    return () => {
      active = false;
    };
  }, [file]);
  return (
    <details className="my-4 text-sm" open>
      <summary>Предпросмотр · первый лист, до 10 строк</summary>
      <div className="overflow-auto max-h-52 mt-2">
        {!rows ? (
          "Чтение…"
        ) : !rows.length ? (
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
  const [choice, choose] = useState(""),
    [quality, Q] = useState(85),
    [landscape, L] = useState(false),
    [margin, M] = useState(10),
    [range, R] = useState("1");
  const [results, result] = useState<globalThis.File[]>([]),
    [progress, P] = useState<number[]>([]),
    [code, C] = useState("");
  const drag = useRef(-1);
  const to = actions.includes(choice)
      ? choice
      : !tool && files.length === 1 && ext(files[0]) === "pdf"
        ? "png"
        : actions[0],
    photo = to === "pdf" && ext(files[0]) !== "docx";
  const grouped = photo || to === "merge" || to === "zip";
  const reset = () => {
    result([]);
    P([]);
    C("");
  };
  useEffect(reset, [files, choice, quality, landscape, margin, range]);
  function move(i: number, j: number) {
    if (i < 0 || j < 0 || j >= files.length || busy) return;
    const next = [...files];
    next.splice(j, 0, ...next.splice(i, 1));
    update(next);
  }
  async function run() {
    if (to === "merge" && files.length < 2)
      return notify("Добавьте ещё один PDF для объединения");
    if (to === "split" && !range.trim())
      return notify("Введите номера страниц");
    reset();
    setBusy(true);
    const out: globalThis.File[] = [],
      values = files.map(() => 0);
    try {
      for (const [i, f] of files.entries()) {
        const tick = (n: number) => {
          if (grouped) values.fill(n);
          else values[i] = n;
          P([...values]);
        };
        tick(5);
        await new Promise((r) => setTimeout(r, 20));
        try {
          out.push(
            ...(await convert(
              grouped ? files : [f],
              to,
              { quality, landscape, margin, range },
              (n) => tick(5 + n * 0.9),
            )),
          );
          tick(100);
        } catch (e) {
          const msg = String(e).replace(/^(Error: )+/, "");
          tick(-1);
          notify(
            f.name +
              ": " +
              (/encrypt|password|парол/i.test(msg)
                ? "Файл защищён паролем. Снимите защиту и повторите."
                : /[а-я]/i.test(msg)
                  ? msg
                  : "Ошибка чтения. Проверьте формат и целостность файла."),
          );
        }
        if (grouped) break;
      }
      result(out);
      if (to === "base64" && out.length === 1) C(await out[0].text());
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
  return (
    <section className="workspace panel">
      <fieldset disabled={busy} className="min-w-0">
        <div className="flex justify-between items-center mb-3">
          <strong>Файлы · {files.length}</strong>
          <button className="link flex items-center gap-1" onClick={pick}>
            <Plus size={17} />
            Добавить
          </button>
        </div>
        <div className="max-h-72 overflow-auto">
          {files.map((f, i) => (
            <div
              key={i}
              className="fileRow"
              draggable={!busy}
              onDragStart={(e) => {
                e.dataTransfer.setData("text/plain", String(i));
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
                <GripVertical size={17} />
              ) : (
                <File size={18} />
              )}
              <div className="flex-1 min-w-0">
                <div className="truncate">{f.name}</div>
                <small>
                  {size(f.size)}{" "}
                  {to === "compress" &&
                    results.length === files.length &&
                    `→ ${size(results[i].size)}`}{" "}
                  {progress[i] === -1
                    ? " · Ошибка"
                    : progress[i]
                      ? " · " + Math.round(progress[i]) + "%"
                      : ""}
                </small>
                {progress[i] > 0 && <progress value={progress[i]} max="100" />}
              </div>
              {files.length > 1 && (
                <>
                  <button
                    title="Выше"
                    disabled={!i || busy}
                    onClick={() => move(i, i - 1)}
                  >
                    <ArrowUp size={17} />
                  </button>
                  <button
                    title="Ниже"
                    disabled={i === files.length - 1 || busy}
                    onClick={() => move(i, i + 1)}
                  >
                    <ArrowDown size={17} />
                  </button>
                </>
              )}
              <button
                title="Удалить"
                onClick={() => update(files.filter((_, j) => j !== i))}
              >
                <X size={18} />
              </button>
            </div>
          ))}
        </div>
        {["xlsx", "csv", "json"].includes(ext(files[0])) && (
          <Preview
            file={files[0]}
            key={files[0].name + files[0].lastModified}
          />
        )}
        <div className="flex flex-wrap items-center gap-2 my-5">
          {actions.map((o) => (
            <button
              key={o}
              className={"chip " + (o === to ? "active" : "")}
              onClick={() => choose(o)}
            >
              {names[o] || o.toUpperCase()}
            </button>
          ))}
        </div>
        <div className="settings">
          {["jpg", "webp", "compress"].includes(to) && (
            <label>
              Качество: {quality}%{" "}
              <input
                type="range"
                min="10"
                max="100"
                value={quality}
                onChange={(e) => Q(+e.target.value)}
              />
            </label>
          )}
          {photo && (
            <>
              <select
                aria-label="Ориентация"
                value={+landscape}
                onChange={(e) => L(!!+e.target.value)}
              >
                <option value="0">Портретная</option>
                <option value="1">Альбомная</option>
              </select>
              <label>
                Поля: {margin} мм{" "}
                <input
                  type="range"
                  value={margin}
                  min="0"
                  max="40"
                  onChange={(e) => M(+e.target.value)}
                />
              </label>
            </>
          )}
          {to === "split" && (
            <label>
              Страницы{" "}
              <input
                placeholder="1-3, 5"
                value={range}
                onChange={(e) => R(e.target.value)}
              />
            </label>
          )}
        </div>
        {!results.length ? (
          <button className="primary" onClick={run}>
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
              Готово · {results.length}
            </div>
            {code && (
              <div className="flex gap-3 mb-3">
                <textarea readOnly value={code} />
                <button
                  title="Копировать"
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
            )}
            <div className="max-h-64 overflow-auto mb-4">
              {results.map((f, i) => (
                <button
                  key={i}
                  className="fileRow w-full"
                  onClick={() => save(f)}
                >
                  <span className="truncate">{f.name}</span>
                  <small className="ml-auto shrink-0">{size(f.size)}</small>
                  <Download size={17} />
                </button>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-5">
              <button
                className="primary"
                onClick={() =>
                  results.length > 1 ? zipAll() : save(results[0])
                }
              >
                <Download size={19} />
                {results.length > 1 ? "Скачать всё в ZIP" : "Скачать файл"}
              </button>
              <button className="link" onClick={reset}>
                Повторить
              </button>
            </div>
          </div>
        )}
      </fieldset>
    </section>
  );
}
