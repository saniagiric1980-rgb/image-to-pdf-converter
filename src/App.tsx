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
  Search,
  Zap,
  Images,
  FileDown,
} from "lucide-react";
import {
  tools,
  categories,
  supports,
  acceptFor,
  MAX_FILES,
  MAX_FILE_BYTES,
  MAX_TOTAL_BYTES,
} from "./catalog";
import { FAQ_ITEMS, INFO_PAGES, type InfoKind } from "./contentPages";
import { hrefPage, hrefTool, useHashRoute } from "./lib/router";
import Artwork from "./Artwork";
import { Workspace } from "./Workspace";
import { AdSense } from "./components/AdSense";
import { ADSENSE_SLOTS } from "./adsense.config";

const PAGE_TITLES: Record<string, string> = {
  faq: "Частые вопросы",
  privacy: INFO_PAGES.privacy.title,
  terms: INFO_PAGES.terms.title,
  about: INFO_PAGES.about.title,
};

export default function App() {
  const route = useHashRoute();
  const tool =
    route.name === "tool" ? tools.find((t) => t.id === route.id) : undefined;
  const pageId = route.name === "page" ? route.id : null;

  const [dark, setDark] = useState(
    () =>
      document.documentElement.classList.contains("dark") ||
      localStorage.getItem("forma-theme") === "dark",
  );
  const [files, update] = useState<File[]>([]),
    [cat, filter] = useState(0),
    [query, setQuery] = useState(""),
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
    try {
      localStorage.setItem("forma-theme", dark ? "dark" : "light");
    } catch {
      // игнорируем приватный режим
    }
  }, [dark]);

  // Смена страницы: скроллим вверх, ставим заголовок вкладки.
  // Файлы сохраняем, если они подходят новому инструменту, — иначе
  // пользователь теряет очередь при каждом переходе по каталогу.
  useEffect(() => {
    if (route.name === "tool" && !tool) {
      window.location.hash = "#/";
      return;
    }
    if (
      route.name === "tool" &&
      tool &&
      files.length &&
      !files.every((f) => supports(tool, f))
    ) {
      update([]);
      notify(
        `Файлы не подходят для инструмента «${tool.title}» — список очищен`,
      );
    }
    write(false);
    inputText("");
    window.scrollTo({ top: 0 });
    document.title =
      route.name === "tool" && tool
        ? `${tool.title} онлайн — Forma`
        : route.name === "page"
          ? `${PAGE_TITLES[route.id] ?? "Forma"} — Forma`
          : "Forma — конвертер файлов онлайн: изображения в PDF, Word в PDF, таблицы и архивы";
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [route]);

  function notify(msg: string) {
    message(msg);
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => message(""), 6000);
  }

  function add(batch: File[]) {
    if (busy || !batch.length) return;
    const accepted: File[] = [];
    const problems: string[] = [];
    let totalBytes = files.reduce((a, f) => a + f.size, 0);
    const duplicate = (f: File) =>
      [...files, ...accepted].some(
        (x) =>
          x.name === f.name &&
          x.size === f.size &&
          x.lastModified === f.lastModified,
      );
    for (const f of batch) {
      if (tool && !supports(tool, f)) {
        problems.push(`«${f.name}» — неподходящий формат`);
        continue;
      }
      if (f.size > MAX_FILE_BYTES) {
        problems.push(`«${f.name}» — больше 512 МБ, файл слишком большой`);
        continue;
      }
      if (files.length + accepted.length >= MAX_FILES) {
        problems.push(`Максимум ${MAX_FILES} файлов за раз`);
        continue;
      }
      if (totalBytes + f.size > MAX_TOTAL_BYTES) {
        problems.push(`«${f.name}» — суммарный объём больше 2 ГБ`);
        continue;
      }
      if (duplicate(f)) {
        problems.push(`«${f.name}» — уже добавлен`);
        continue;
      }
      accepted.push(f);
      totalBytes += f.size;
    }
    if (accepted.length) {
      write(false);
      update([...files, ...accepted]);
      if (!files.length) window.scrollTo({ top: 0, behavior: "smooth" });
    }
    if (problems.length) {
      const shown = problems.slice(0, 3).join("\n");
      const rest =
        problems.length > 3 ? `\n…и ещё ${problems.length - 3}` : "";
      notify(shown + rest);
    }
  }

  // Вставка файлов из буфера обмена (Ctrl+V) — удобно для скриншотов.
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (/^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName) ||
          target.isContentEditable)
      )
        return;
      const pasted = Array.from(e.clipboardData?.files ?? []);
      if (pasted.length) {
        e.preventDefault();
        add(pasted);
      }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [busy, tool, files]);

  function pick() {
    picker.current?.click();
  }

  const hasFiles = !!files.length;
  const manualText = tool?.id === "text" || tool?.id === "qr";
  const q = query.trim().toLowerCase();
  const visibleTools = tools.filter(
    (t) =>
      (!cat ||
        t.category === cat ||
        (cat === 3 && ["word", "photo"].includes(t.id))) &&
      (!q || `${t.title} ${t.description}`.toLowerCase().includes(q)),
  );

  const features = [
    {
      icon: LockKeyhole,
      title: "Приватно по умолчанию",
      text: "Файлы обрабатываются в браузере и никуда не отправляются. Закрыли вкладку — следов не осталось.",
    },
    {
      icon: Zap,
      title: "Быстро, без очереди",
      text: "Нет серверной обработки и ожидания: конвертация начинается сразу и не зависит от скорости сети.",
    },
    {
      icon: Images,
      title: "Качество без потерь где возможно",
      text: "Оригинальные JPG и PNG встраиваются в PDF байт-в-байт, а PDF в картинки рендерится до 300 DPI.",
    },
    {
      icon: FileDown,
      title: "Без водяных знаков",
      text: "Никаких логотипов на ваших документах, лимитов «3 файла в день» и обязательной регистрации.",
    },
  ];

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
      <button
        type="button"
        className="skipLink"
        onClick={() =>
          document
            .getElementById("main")
            ?.scrollIntoView({ behavior: "smooth" })
        }
      >
        Перейти к содержимому
      </button>
      <header>
        <nav className="flex items-center justify-between" aria-label="Основная навигация">
          <a className="brand flex items-center" href="#/" aria-label="Forma — на главную">
            <span>
              <Layers size={25} strokeWidth={2.4} />
            </span>
            Forma
          </a>
          <div className="flex items-center gap-5">
            <div className="mainNav">
              <a href="#/" aria-current={route.name === "home" ? "page" : undefined}>
                Главная
              </a>
              <a href={hrefPage("faq")} aria-current={pageId === "faq" ? "page" : undefined}>
                FAQ
              </a>
              <a href={hrefPage("about")} aria-current={pageId === "about" ? "page" : undefined}>
                О проекте
              </a>
            </div>
            <button
              type="button"
              className="help flex items-center gap-2"
              aria-label="Как это работает"
              onClick={() => help.current?.showModal()}
            >
              <CircleHelp size={18} />
              <span>Как это работает</span>
            </button>
            <div className="divider" />
            <button
              type="button"
              className="theme"
              aria-label={dark ? "Светлая тема" : "Тёмная тема"}
              onClick={() => setDark(!dark)}
            >
              {dark ? <Sun size={20} /> : <Moon size={20} />}
            </button>
          </div>
        </nav>
      </header>

      <main id="main" tabIndex={-1}>
        <input
          type="file"
          ref={picker}
          multiple
          hidden
          accept={acceptFor(tool)}
          onChange={(e) => {
            add([...(e.target.files || [])]);
            e.target.value = "";
          }}
        />
        {(tool || hasFiles) && !pageId && (
          <div className="flex justify-between mb-6 text-sm">
            <a className="link flex gap-2 items-center" href="#/">
              <ArrowLeft size={16} />
              Все инструменты
            </a>
            {hasFiles && (
              <button
                type="button"
                className="link"
                disabled={busy}
                onClick={() => update([])}
              >
                Очистить
              </button>
            )}
          </div>
        )}

        {!pageId && (
          <div className="intro text-center">
            <h1>
              {tool?.title || "Конвертер файлов"}
              <span>.</span>
            </h1>
            <p>
              {tool
                ? tool.description
                : "Конвертируйте документы, изображения, музыку и видео прямо в браузере — без загрузки на сервер, водяных знаков и регистрации"}
            </p>
            {!tool && (
              <div className="badges" aria-label="Преимущества">
                <span>Без сервера</span>
                <span>Без водяных знаков</span>
                <span>Без лимитов</span>
                <span>Ctrl+V — вставить файлы</span>
              </div>
            )}
          </div>
        )}

        {pageId ? (
          <section className="panel pageWrap">
            <a className="link backLink flex gap-2 items-center" href="#/">
              <ArrowLeft size={16} /> На главную
            </a>
            <h1>{PAGE_TITLES[pageId]}</h1>
            {pageId === "faq" ? (
              <>
                {FAQ_ITEMS.map(([question, answer]) => (
                  <details className="faq panel" key={question}>
                    <summary>{question}</summary>
                    <p>{answer}</p>
                  </details>
                ))}
              </>
            ) : (
              <div className="infoBody">
                {INFO_PAGES[pageId as InfoKind]?.body}
              </div>
            )}
          </section>
        ) : hasFiles ? (
          <Workspace
            {...{ files, update, tool, pick, notify, busy, setBusy }}
          />
        ) : writing ? (
          <section className="panel workspace">
            <textarea
              rows={8}
              placeholder={
                tool?.id === "qr"
                  ? "Вставьте ссылку или текст для QR-кода…"
                  : "Введите или вставьте текст…"
              }
              value={content}
              onChange={(e) => inputText(e.target.value)}
              aria-label="Текст документа"
              autoFocus
            />
            <small>
              {content.length.toLocaleString("ru-RU")} символов
            </small>
            <div className="settings mt-4">
              {!manualText || tool?.id === "text" ? (
                <label>
                  Формат{" "}
                  <select
                    aria-label="Формат текста"
                    value={format}
                    onChange={(e) => pickFormat(e.target.value)}
                  >
                    <option value="txt">Текст</option>
                    <option value="md">Markdown</option>
                    <option value="html">HTML</option>
                  </select>
                </label>
              ) : null}
              <button
                type="button"
                className="primary"
                disabled={!content.trim()}
                onClick={() =>
                  add([
                    new File(
                      [content],
                      tool?.id === "qr" ? "qr-text.txt" : "Документ." + format,
                    ),
                  ])
                }
              >
                Продолжить
              </button>
              <button type="button" className="ghost" onClick={() => write(false)}>
                Отмена
              </button>
            </div>
          </section>
        ) : (
          <section
            className="drop panel flex flex-col items-center justify-center text-center"
            aria-label="Загрузить файлы: перетащите сюда, вставьте из буфера обмена или нажмите кнопку «Выбрать файлы»"
            onClick={pick}
          >
            <Artwork />
            <h2>Перетащите файлы сюда</h2>
            <p className="dropHint">
              или вставьте из буфера обмена — Ctrl+V
            </p>
            <button
              type="button"
              className="primary"
              onClick={(e) => {
                e.stopPropagation();
                pick();
              }}
            >
              <Upload size={20} strokeWidth={2.2} />
              Выбрать файлы
            </button>
            {manualText ? (
              <button
                type="button"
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
            {tool && (
              <small className="dropFormats">
                Разрешённые форматы:{" "}
                {tool.input === "*"
                  ? "любые файлы"
                  : tool.input.toUpperCase().replace(/ /g, ", ")}
              </small>
            )}
          </section>
        )}

        {tool && (
          <AdSense slot={ADSENSE_SLOTS.TOOL_BOTTOM} format="horizontal" />
        )}

        {!hasFiles && !tool && !pageId && (
          <>
            <section className="catalog">
              <div className="filters flex items-center justify-between flex-wrap gap-3">
                <h2>Инструменты</h2>
                <div className="searchBox">
                  <Search size={16} aria-hidden="true" />
                  <input
                    type="search"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Поиск инструмента…"
                    aria-label="Поиск инструмента"
                  />
                </div>
                <div className="tabs flex" role="group" aria-label="Категории">
                  {categories.map((c, i) => (
                    <button
                      type="button"
                      key={c}
                      onClick={() => filter(i)}
                      aria-pressed={cat === i}
                    >
                      {c}
                    </button>
                  ))}
                </div>
              </div>
              {visibleTools.length === 0 ? (
                <p className="emptyTools panel">
                  Ничего не нашлось по запросу «{query}». Попробуйте другое слово,
                  например «PDF» или «музыку».
                </p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                  {visibleTools.map((t) => {
                    const Icon = t.icon;
                    return (
                      <a
                        className="card panel flex items-center text-left"
                        key={t.id}
                        href={hrefTool(t.id)}
                      >
                        <span className={"tile " + t.color}>
                          <Icon size={23} strokeWidth={1.95} />
                        </span>
                        <span className="flex-1">
                          <strong>{t.title}</strong>
                          <small>{t.description}</small>
                        </span>
                        <ArrowUpRight className="arrow" size={17} />
                      </a>
                    );
                  })}
                </div>
              )}
            </section>

            <AdSense
              slot={ADSENSE_SLOTS.HOME_LEADERBOARD}
              format="horizontal"
            />

            <section className="featuresSection">
              <h2>Почему Forma</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                {features.map((feat) => {
                  const Icon = feat.icon;
                  return (
                    <div className="featureCard panel" key={feat.title}>
                      <span className="tile orange">
                        <Icon size={22} strokeWidth={1.95} />
                      </span>
                      <strong>{feat.title}</strong>
                      <small>{feat.text}</small>
                    </div>
                  );
                })}
              </div>
            </section>

            <AdSense slot={ADSENSE_SLOTS.HOME_RECTANGLE} format="rectangle" />

            <section className="faqSection">
              <h2>Частые вопросы</h2>
              {FAQ_ITEMS.slice(0, 5).map(([question, answer]) => (
                <details className="faq panel" key={question}>
                  <summary>{question}</summary>
                  <p>{answer}</p>
                </details>
              ))}
              <p className="faqMore">
                <a className="link" href={hrefPage("faq")}>
                  Все вопросы и ответы →
                </a>
              </p>
            </section>
          </>
        )}

        <footer>
          <span className="footerNote">
            <ShieldCheck size={16} />
            Локальная обработка без загрузки на сервер · © {new Date().getFullYear()} Forma
          </span>
          <nav className="footerLinks" aria-label="Служебные страницы">
            <a href={hrefPage("about")}>О проекте</a>
            <a href={hrefPage("faq")}>FAQ</a>
            <a href={hrefPage("privacy")}>Конфиденциальность</a>
            <a href={hrefPage("terms")}>Условия использования</a>
          </nav>
        </footer>
      </main>

      {over && (
        <div className="overlay" aria-hidden="true">
          Отпустите файлы здесь
        </div>
      )}
      {toast && (
        <div className="toast" role="status" aria-live="polite">
          <span style={{ whiteSpace: "pre-line" }}>{toast}</span>
          <button
            type="button"
            aria-label="Закрыть уведомление"
            onClick={() => message("")}
          >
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
            <button
              type="button"
              aria-label="Закрыть"
              onClick={() => help.current?.close()}
            >
              <X />
            </button>
          </div>
          {[
            "Перетащите файлы на страницу, вставьте их из буфера обмена (Ctrl+V) или выберите инструмент в каталоге.",
            "Настройте результат: формат, качество, размер страницы, поворот и другие параметры — они запомнятся на этом устройстве.",
            "Запустите обработку и скачайте результат отдельно или одним ZIP-архивом.",
            "Всё происходит на вашем устройстве, файлы никуда не отправляются. После закрытия вкладки очередь исчезнет.",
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
