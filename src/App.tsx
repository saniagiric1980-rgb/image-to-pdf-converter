import { useRef, useState, useEffect } from "react";
import {
  Layers,
  Sun,
  Moon,
  CircleHelp,
  ArrowUpRight,
  Upload,
  LockKeyhole,
  X,
  ArrowLeft,
  Check,
  ShieldCheck,
  PenLine,
} from "lucide-react";
import { tools, categories, supports, type Tool } from "./catalog";
import Artwork from "./Artwork";
import { Workspace } from "./Workspace";

export default function App() {
  const [dark, theme] = useState(
    () => localStorage.getItem("forma-theme") === "dark",
  );
  const [files, update] = useState<File[]>([]),
    [tool, select] = useState<Tool>(),
    [cat, filter] = useState(0),
    [over, hover] = useState(false),
    [busy, setBusy] = useState(false);
  const [toast, message] = useState(""),
    [writing, write] = useState(false),
    [content, inputText] = useState(""),
    [format, pickFormat] = useState("txt");
  const picker = useRef<HTMLInputElement>(null),
    help = useRef<HTMLDialogElement>(null),
    timer = useRef(0);
  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
    localStorage.setItem("forma-theme", dark ? "dark" : "light");
  }, [dark]);
  function notify(msg: string) {
    message(msg);
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => message(""), 5000);
  }
  function add(batch: File[]) {
    if (busy || !batch.length) return;
    if (tool && batch.some((f) => !supports(tool, f)))
      return notify(
        "Подходящие форматы: " + tool[6].toUpperCase().replace(/ /g, ", "),
      );
    write(false);
    update([...files, ...batch]);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
  function open(t?: Tool) {
    if (busy) return;
    select(t);
    update([]);
    write(false);
    inputText("");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
  function pick() {
    picker.current?.click();
  }
  const hasFiles = !!files.length;
  return (
    <div
      className="app min-h-screen"
      onDragOver={(e) => {
        e.preventDefault();
        if (e.dataTransfer.types.includes("Files")) hover(true);
      }}
      onDragLeave={(e) => {
        if (!e.relatedTarget) hover(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        hover(false);
        add(Array.from(e.dataTransfer.files));
      }}
    >
      <header>
        <nav className="flex items-center justify-between">
          <button
            className="brand flex items-center"
            onClick={() => open()}
            disabled={busy}
          >
            <span>
              <Layers size={25} strokeWidth={2.4} />
            </span>
            Forma
          </button>
          <div className="flex items-center gap-5">
            <button
              className="help flex items-center gap-2"
              aria-label="Как это работает"
              onClick={() => help.current?.showModal()}
            >
              <CircleHelp size={18} />
              <span>Как это работает</span>
            </button>
            <div className="divider" />
            <button
              className="theme"
              aria-label={dark ? "Светлая тема" : "Тёмная тема"}
              onClick={() => theme(!dark)}
            >
              {dark ? <Sun size={20} /> : <Moon size={20} />}
            </button>
          </div>
        </nav>
      </header>
      <main>
        <input
          type="file"
          ref={picker}
          multiple
          hidden
          accept={
            tool && tool[6] !== "*"
              ? tool[6]
                  .split(" ")
                  .map((s) => "." + s)
                  .concat(
                    tool[6].includes("jpg")
                      ? [".jpeg"]
                      : tool[0] === "text"
                        ? [".markdown", ".htm"]
                        : [],
                  )
                  .join(",")
              : undefined
          }
          onChange={(e) => {
            add([...(e.target.files || [])]);
            e.target.value = "";
          }}
        />
        {(tool || hasFiles) && (
          <div className="flex justify-between mb-6 text-sm">
            <button
              className="link flex gap-2 items-center"
              disabled={busy}
              onClick={() => open()}
            >
              <ArrowLeft size={16} />
              Все инструменты
            </button>
            {hasFiles && (
              <button
                className="link"
                disabled={busy}
                onClick={() => update([])}
              >
                Очистить
              </button>
            )}
          </div>
        )}
        <div className="intro text-center">
          <h1>
            {tool?.[1] || "Конвертер файлов"}
            <span>.</span>
          </h1>
          <p>
            {tool
              ? tool[2]
              : "Конвертируйте документы, изображения и архивы прямо в браузере"}
          </p>
        </div>
        {hasFiles ? (
          <Workspace
            {...{ files, update, tool, pick, notify, busy, setBusy }}
          />
        ) : writing ? (
          <section className="panel workspace">
            <textarea
              rows={8}
              placeholder="Введите или вставьте текст…"
              value={content}
              onChange={(e) => inputText(e.target.value)}
            />
            <div className="settings mt-4">
              <select
                aria-label="Формат текста"
                value={format}
                onChange={(e) => pickFormat(e.target.value)}
              >
                <option value="txt">Текст</option>
                <option value="md">Markdown</option>
                <option value="html">HTML</option>
              </select>
              <button
                className="primary"
                disabled={!content.trim()}
                onClick={() => add([new File([content], "Документ." + format)])}
              >
                Продолжить
              </button>
              <button onClick={() => write(false)}>Отмена</button>
            </div>
          </section>
        ) : (
          <section
            className="drop panel flex flex-col items-center justify-center text-center"
            onClick={pick}
          >
            <Artwork />
            <h2>Перетащите файлы сюда</h2>
            <button className="primary">
              <Upload size={20} strokeWidth={2.2} />
              Выбрать файлы
            </button>
            {tool?.[0] === "text" ? (
              <button
                className="link privacy"
                onClick={(e) => {
                  e.stopPropagation();
                  write(true);
                }}
              >
                <PenLine size={15} />
                Ввести текст вручную
              </button>
            ) : (
              <div className="privacy">
                <LockKeyhole size={15} />
                Файлы не покидают ваше устройство
              </div>
            )}
          </section>
        )}
        {!hasFiles && !tool && (
          <section className="catalog">
            <div className="filters flex items-center justify-between">
              <h2>Инструменты</h2>
              <div className="tabs flex">
                {categories.map((c, i) => (
                  <button
                    key={c}
                    onClick={() => filter(i)}
                    aria-pressed={cat === i}
                  >
                    {c}
                  </button>
                ))}
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
              {tools
                .filter(
                  (t) =>
                    !cat ||
                    t[5] === cat ||
                    (cat === 3 && ["word", "photo"].includes(t[0])),
                )
                .map((t) => {
                  const Icon = t[3];
                  return (
                    <button
                      className="card panel flex items-center text-left"
                      key={t[0]}
                      onClick={() => open(t)}
                    >
                      <span className={"tile " + t[4]}>
                        <Icon size={23} strokeWidth={1.95} />
                      </span>
                      <span className="flex-1">
                        <strong>{t[1]}</strong>
                        <small>{t[2]}</small>
                      </span>
                      <ArrowUpRight className="arrow" size={17} />
                    </button>
                  );
                })}
            </div>
          </section>
        )}
        <footer>
          <ShieldCheck size={16} />
          Локальная обработка без загрузки на сервер
        </footer>
      </main>
      {over && <div className="overlay">Отпустите файлы здесь</div>}
      {toast && (
        <div className="toast" role="status">
          {toast}
          <button onClick={() => message("")}>
            <X size={17} />
          </button>
        </div>
      )}
      <dialog
        ref={help}
        className="panel"
        onClick={(e) => {
          if (e.target === e.currentTarget) help.current?.close();
        }}
      >
        <div className="p-7">
          <div className="flex items-center justify-between mb-6">
            <h2>Как это работает</h2>
            <button aria-label="Закрыть" onClick={() => help.current?.close()}>
              <X />
            </button>
          </div>
          {[
            "Перетащите файлы на страницу или выберите инструмент в каталоге.",
            "Выберите действие и настройки. Для разных типов файлов доступны общие действия.",
            "Запустите обработку и скачайте результат отдельно или одним ZIP-архивом.",
            "Всё происходит на вашем устройстве. После закрытия вкладки очередь исчезнет.",
          ].map((s) => (
            <p key={s} className="flex gap-3 my-4">
              <Check className="shrink-0" color="#ff651e" size={19} />
              {s}
            </p>
          ))}
        </div>
      </dialog>
    </div>
  );
}
