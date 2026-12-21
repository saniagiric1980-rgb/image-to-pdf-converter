import {
  Document,
  Paragraph,
  TextRun,
  ExternalHyperlink,
  Packer,
  HeadingLevel,
} from "docx";
import { marked } from "marked";
import DOMPurify from "dompurify";
import TurndownService from "turndown";
import { htmlToPdf } from "./htmlPdf";
import { ext, stem, type Progress } from "../catalog";

type Run = TextRun | ExternalHyperlink;

/**
 * TXT / Markdown / HTML → DOCX.
 * HTML обязательно проходит DOMPurify: файл от пользователя нельзя
 * вставлять в DOM как есть. Ссылки сохраняются как живые гиперссылки,
 * картинки превращаются в текстовую пометку (docx без встроенных
 * изображений осознанно не тянет внешние URL).
 */
export async function textDoc(file: File) {
  const raw = await file.text();
  const children: Paragraph[] = [];

  if (ext(file) === "txt") {
    for (const text of raw.split(/\r?\n/)) children.push(new Paragraph({ text }));
  } else {
    const sourceHtml = ext(file) === "md" ? await marked.parse(raw) : raw;
    const clean = DOMPurify.sanitize(sourceHtml, {
      USE_PROFILES: { html: true },
      FORBID_TAGS: [
        "style", "script", "iframe", "object", "embed", "form",
        "input", "button", "link", "meta", "title", "base",
      ],
      FORBID_ATTR: ["style", "srcset"],
    });
    const template = document.createElement("template");
    template.innerHTML = clean;
    let runs: Run[] = [];
    let heading: (typeof HeadingLevel)[keyof typeof HeadingLevel] | undefined;

    function flush() {
      if (runs.length) children.push(new Paragraph({ children: runs, heading }));
      runs = [];
      heading = undefined;
    }

    function styledText(el: HTMLElement, text: string) {
      return new TextRun({
        text,
        bold: !!el.closest("b,strong,th"),
        italics: !!el.closest("em,i"),
        underline: el.closest("u") ? {} : undefined,
        strike: !!el.closest("s,del"),
      });
    }

    function visit(node: Node) {
      const el = node as HTMLElement;
      const tag = el.nodeName;

      if (node.nodeType === 3) {
        const p = node.parentElement;
        const text = node.textContent || "";
        if (p && (text.trim() || runs.length)) runs.push(styledText(p, text));
        return;
      }
      if (node.nodeType !== 1) return;
      if (["STYLE", "SCRIPT", "TITLE", "IFRAME", "OBJECT"].includes(tag)) return;

      if (tag === "IMG") {
        const alt = el.getAttribute("alt")?.trim();
        runs.push(new TextRun({ text: alt ? `[изображение: ${alt}]` : "[изображение]", italics: true }));
        return;
      }

      if (tag === "A") {
        const href = el.getAttribute("href") || "";
        const text = (el.textContent || "").trim() || href;
        if (text && /^(https?:\/\/|mailto:)/i.test(href)) {
          runs.push(
            new ExternalHyperlink({
              link: href,
              children: [styledText(el, text)],
            }),
          );
        } else if (text) {
          runs.push(styledText(el, text));
        }
        return;
      }

      const block = /^(P|DIV|H[1-6]|LI|TR|PRE|BLOCKQUOTE)$/.test(tag);
      if (block) flush();
      if (/^H[1-6]$/.test(tag))
        heading = HeadingLevel[`HEADING_${tag[1]}` as keyof typeof HeadingLevel];
      if (tag === "LI") runs.push(new TextRun("• "));
      if (tag === "BR") runs.push(new TextRun({ break: 1 }));
      node.childNodes.forEach(visit);
      if (tag === "TD" || tag === "TH") runs.push(new TextRun("\t"));
      if (block) flush();
    }

    visit(template.content);
    flush();
  }

  if (!children.length) children.push(new Paragraph({ text: "" }));
  const blob = await Packer.toBlob(
    new Document({
      title: stem(file),
      sections: [{ children }],
    }),
  );
  return [new File([blob], stem(file) + ".docx", { type: blob.type })];
}


const PAGE_STYLE = `body{margin:0;font:16px/1.6 Arial;color:#171717;overflow-wrap:anywhere}h1,h2,h3{line-height:1.25}img{max-width:100%}table{border-collapse:collapse;width:100%}td,th{padding:6px;border:1px solid #bbb}pre{white-space:pre-wrap;background:#f5f5f5;padding:12px;border-radius:8px}code{background:#f0f0f0;padding:1px 5px;border-radius:4px}blockquote{border-left:3px solid #ccc;margin-left:0;padding-left:14px;color:#444}a{color:#0b5fff}`;

function escapeHtml(s: string) {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function standalonePage(bodyHtml: string, title: string) {
  return `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(title)}</title><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'"><style>${PAGE_STYLE}</style></head><body>${bodyHtml}</body></html>`;
}

function sanitizeHtml(html: string) {
  return DOMPurify.sanitize(html, {
    USE_PROFILES: { html: true },
    FORBID_TAGS: [
      "style", "script", "iframe", "object", "embed", "form",
      "input", "button", "link", "meta", "title", "base",
    ],
    FORBID_ATTR: ["style", "srcset"],
  });
}

function htmlToPlainText(html: string): string {
  const div = document.createElement("div");
  div.innerHTML = sanitizeHtml(html);
  const text = div.innerText || div.textContent || "";
  return text.replace(/\n{3,}/g, "\n\n").trim() + "\n";
}

async function bodyHtmlFor(file: File, raw: string): Promise<string> {
  const from = ext(file);
  if (from === "txt") {
    return raw
      .split(/\r?\n/)
      .map((line) => `<p>${escapeHtml(line) || "&nbsp;"}</p>`)
      .join("");
  }
  if (from === "md") return sanitizeHtml(await marked.parse(raw));
  // HTML санитизируем: в PDF попадут текст, разметка и data-картинки,
  // а скрипты/чужие ресурсы — нет (плюс CSP у страницы-обёртки).
  return sanitizeHtml(raw);
}

/**
 * TXT/Markdown/HTML в PDF, HTML, TXT и MD.
 * Для PDF HTML рендерится в sandbox-iframe без скриптов,
 * Markdown предварительно санитизируется DOMPurify.
 */
export async function textToAny(
  file: File,
  to: string,
  progress: Progress,
): Promise<File[]> {
  const from = ext(file);
  const raw = await file.text();

  if (to === "pdf") {
    const body = await bodyHtmlFor(file, raw);
    return htmlToPdf(standalonePage(body, stem(file)), stem(file) + ".pdf", progress);
  }
  if (to === "html") {
    const body =
      from === "html" && /<!doctype|<html[\s>]/i.test(raw)
        ? raw
        : standalonePage(await bodyHtmlFor(file, raw), stem(file));
    return [new File([body], stem(file) + ".html", { type: "text/html" })];
  }
  if (to === "txt") {
    if (from === "txt") return [file];
    const html = from === "md" ? await marked.parse(raw) : raw;
    return [
      new File([htmlToPlainText(html)], stem(file) + ".txt", {
        type: "text/plain",
      }),
    ];
  }
  if (to === "md") {
    if (from === "md") return [file];
    if (from === "txt")
      return [new File([raw], stem(file) + ".md", { type: "text/markdown" })];
    if (from === "html") {
      const md = new TurndownService({
        headingStyle: "atx",
        codeBlockStyle: "fenced",
      }).turndown(sanitizeHtml(raw));
      return [new File([md + "\n"], stem(file) + ".md", { type: "text/markdown" })];
    }
  }
  throw Error(`Не умеем конвертировать ${from.toUpperCase()} в ${to.toUpperCase()}`);
}
