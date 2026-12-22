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

/** Per-tool <title> for search engines (falls back to "<title> online — Forma"). */
const TOOL_TITLES: Record<string, string> = {
  word: "Word to PDF online — DOCX to PDF converter — Forma",
  photo: "JPG to PDF online — photos to PDF converter — Forma",
  images: "HEIC to JPG online — image converter — Forma",
  video: "Video to MP3 and GIF online — MP4 converter — Forma",
  render: "PDF to JPG online — PDF to images converter — Forma",
};

const PAGE_TITLES: Record<string, string> = {
  faq: "Frequently Asked Questions",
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
      // ignore private mode
    }
  }, [dark]);

  // On page change: scroll to top, set the tab title.
  // Files are kept if they fit the new tool — otherwise the user
  // would lose the queue on every catalog navigation.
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
        `"Files don't fit the "${tool.title}" tool — the list was cleared`,
      );
    }
    write(false);
    inputText("");
    window.scrollTo({ top: 0 });
    document.title =
      route.name === "tool" && tool
        ? (TOOL_TITLES[tool.id] ?? `${tool.title} online — Forma`)
        : route.name === "page"
          ? `${PAGE_TITLES[route.id] ?? "Forma"} — Forma`
          : "Forma — Word to PDF, JPG to PDF, HEIC to JPG, video to MP3 converter online (free)";
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [route]);

  function notify(msg: string) {
    message(msg);
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => message(""), 6000);
  }

  function add(batch: File[]) {
    if (!batch.length) return;
    if (busy) {
      notify("Wait for processing to finish, then add files");
      return;
    }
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
        problems.push(`"${f.name}" — wrong format`);
        continue;
      }
      if (f.size > MAX_FILE_BYTES) {
        problems.push(`"${f.name}" — larger than 512 MB, the file is too big`);
        continue;
      }
      if (files.length + accepted.length >= MAX_FILES) {
        problems.push(`Maximum ${MAX_FILES} files at a time`);
        continue;
      }
      if (totalBytes + f.size > MAX_TOTAL_BYTES) {
        problems.push(`"${f.name}" — total size over 2 GB`);
        continue;
      }
      if (duplicate(f)) {
        problems.push(`"${f.name}" — already added`);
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
        problems.length > 3 ? `"\n…and ${problems.length - 3} more"` : "";
      notify(shown + rest);
    }
  }

  // Paste files from the clipboard (Ctrl+V) — handy for screenshots.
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
      title: "Private by default",
      text: "Files are processed in your browser and never sent anywhere. Close the tab — no trace remains.",
    },
    {
      icon: Zap,
      title: "Fast, with no queue",
      text: "No server processing and no waiting: conversion starts instantly and doesn't depend on your network speed.",
    },
    {
      icon: Images,
      title: "Lossless quality where possible",
      text: "Original JPG and PNG files are embedded into PDFs byte for byte, and PDFs are rendered to images at up to 300 DPI.",
    },
    {
      icon: FileDown,
      title: "No watermarks",
      text: "No logos stamped on your documents, no “3 files a day” limits and no mandatory sign-up.",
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
        Skip to content
      </button>
      <header>
        <nav className="flex items-center justify-between" aria-label="Main navigation">
          <a className="brand flex items-center" href="#/" aria-label="Forma — home">
            <span>
              <Layers size={25} strokeWidth={2.4} />
            </span>
            Forma
          </a>
          <div className="flex items-center gap-5">
            <div className="mainNav">
              <a href="#/" aria-current={route.name === "home" ? "page" : undefined}>
                Home
              </a>
              <a href={hrefPage("faq")} aria-current={pageId === "faq" ? "page" : undefined}>
                FAQ
              </a>
              <a href={hrefPage("about")} aria-current={pageId === "about" ? "page" : undefined}>
                About
              </a>
            </div>
            <button
              type="button"
              className="help flex items-center gap-2"
              aria-label="How it works"
              onClick={() => help.current?.showModal()}
            >
              <CircleHelp size={18} />
              <span>How it works</span>
            </button>
            <div className="divider" />
            <button
              type="button"
              className="theme"
              aria-label={dark ? "Light theme" : "Dark theme"}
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
              All tools
            </a>
            {hasFiles && (
              <button
                type="button"
                className="link"
                disabled={busy}
                onClick={() => update([])}
              >
                Clear
              </button>
            )}
          </div>
        )}

        {!pageId && (
          <div className="intro text-center">
            <h1>
              {tool?.title || "File Converter"}
              <span>.</span>
            </h1>
            <p>
              {tool
                ? tool.description
                : "Convert documents, images, music and video right in your browser — no server uploads, watermarks or sign-up. Popular conversions: Word to PDF, JPG to PDF, HEIC to JPG, PDF to JPG, video to MP3 and GIF"}
            </p>
            {!tool && (
              <div className="badges" aria-label="Benefits">
                <span>No server</span>
                <span>No watermarks</span>
                <span>No limits</span>
                <span>Ctrl+V — paste files</span>
              </div>
            )}
          </div>
        )}

        {pageId ? (
          <section className="panel pageWrap">
            <a className="link backLink flex gap-2 items-center" href="#/">
              <ArrowLeft size={16} /> Back to home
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
                  ? "Paste a link or text for a QR code…"
                  : "Type or paste text…"
              }
              value={content}
              onChange={(e) => inputText(e.target.value)}
              aria-label="Document text"
              autoFocus
            />
            <small>
              {content.length.toLocaleString("en-US")} characters
            </small>
            <div className="settings mt-4">
              {!manualText || tool?.id === "text" ? (
                <label>
                  Format{" "}
                  <select
                    aria-label="Text format"
                    value={format}
                    onChange={(e) => pickFormat(e.target.value)}
                  >
                    <option value="txt">Text</option>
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
                      tool?.id === "qr" ? "qr-text.txt" : "Document." + format,
                    ),
                  ])
                }
              >
                Continue
              </button>
              <button type="button" className="ghost" onClick={() => write(false)}>
                Cancel
              </button>
            </div>
          </section>
        ) : (
          <section
            className="drop panel flex flex-col items-center justify-center text-center"
            aria-label="Upload files: drag them here, paste from the clipboard, or click the Select files button"
            onClick={pick}
          >
            <Artwork />
            <h2>Drag files here</h2>
            <p className="dropHint">
              or paste from the clipboard — Ctrl+V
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
              Select files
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
                Type text manually
              </button>
            ) : (
              <div className="privacy">
                <LockKeyhole size={15} />
                Files never leave your device
              </div>
            )}
            {tool && (
              <small className="dropFormats">
                Allowed formats:{" "}
                {tool.input === "*"
                  ? "any files"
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
                <h2>Tools</h2>
                <div className="searchBox">
                  <Search size={16} aria-hidden="true" />
                  <input
                    type="search"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Search tools…"
                    aria-label="Search tool"
                  />
                </div>
                <div className="tabs flex" role="group" aria-label="Categories">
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
                  No tools found for “{query}”. Try another word,
                  like “PDF” or “music”.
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
              <h2>Why Forma</h2>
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
              <h2>Frequently Asked Questions</h2>
              {FAQ_ITEMS.slice(0, 5).map(([question, answer]) => (
                <details className="faq panel" key={question}>
                  <summary>{question}</summary>
                  <p>{answer}</p>
                </details>
              ))}
              <p className="faqMore">
                <a className="link" href={hrefPage("faq")}>
                  All questions and answers →
                </a>
              </p>
            </section>
          </>
        )}

        <footer>
          <span className="footerNote">
            <ShieldCheck size={16} />
            Local processing — nothing is uploaded to a server · © {new Date().getFullYear()} Forma
          </span>
          <nav className="footerLinks" aria-label="Service pages">
            <a href={hrefPage("about")}>About</a>
            <a href={hrefPage("faq")}>FAQ</a>
            <a href={hrefPage("privacy")}>Privacy</a>
            <a href={hrefPage("terms")}>Terms of Use</a>
          </nav>
        </footer>
      </main>

      {over && (
        <div className="overlay" aria-hidden="true">
          Drop files here
        </div>
      )}
      {toast && (
        <div className="toast" role="status" aria-live="polite">
          <span style={{ whiteSpace: "pre-line" }}>{toast}</span>
          <button
            type="button"
            aria-label="Close notification"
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
            <h2>How it works</h2>
            <button
              type="button"
              aria-label="Close"
              onClick={() => help.current?.close()}
            >
              <X />
            </button>
          </div>
          {[
            "Drag files onto the page, paste them from the clipboard (Ctrl+V), or pick a tool from the catalog.",
            "Set up the result: format, quality, page size, rotation and other options — they will be remembered on this device.",
            "Run the conversion and download the result separately or as a single ZIP archive.",
            "Everything happens on your device and files are never sent anywhere. Closing the tab clears the queue.",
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
