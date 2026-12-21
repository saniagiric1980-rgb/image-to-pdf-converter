import {
  FileText,
  Images,
  FileStack,
  Sheet,
  Minimize2,
  FileArchive,
  FileType2,
  Scissors,
  Braces,
  BookImage,
  FolderOpen,
  Music,
  Music2,
  Clapperboard,
  Globe,
  QrCode,
  type LucideIcon,
} from "lucide-react";

export const categories = [
  "Все",
  "Документы",
  "Изображения",
  "PDF",
  "Архивы",
  "Аудио",
  "Видео",
] as const;

export const AUDIO_EXTS = ["mp3", "wav", "ogg", "m4a", "flac", "aac"];
export const VIDEO_EXTS = ["mp4", "webm", "mov"];

export interface ToolDef {
  id: string;
  title: string;
  description: string;
  icon: LucideIcon;
  color: string;
  category: number;
  /** Расширения на входе, через пробел. "*" — любой файл. */
  input: string;
  /** Расширения на выходе, через пробел. */
  output: string;
}

/** Совместимое имя старого типа. */
export type Tool = ToolDef;

export const tools: ToolDef[] = [
  {
    id: "word",
    title: "Word в PDF",
    description: "DOCX → PDF, HTML, TXT",
    icon: FileText,
    color: "blue",
    category: 1,
    input: "docx",
    output: "pdf html txt",
  },
  {
    id: "images",
    title: "Конвертер изображений",
    description: "PNG, JPG, WEBP, GIF, BMP, AVIF, SVG",
    icon: Images,
    color: "purple",
    category: 2,
    input: "jpg png webp gif bmp avif svg",
    output: "png jpg webp",
  },
  {
    id: "merge",
    title: "Объединить PDF",
    description: "Несколько PDF в один",
    icon: FileStack,
    color: "red",
    category: 3,
    input: "pdf",
    output: "merge",
  },
  {
    id: "tables",
    title: "Конвертер таблиц",
    description: "XLSX, CSV, TSV, JSON",
    icon: Sheet,
    color: "green",
    category: 1,
    input: "xlsx csv tsv json",
    output: "xlsx csv tsv json",
  },
  {
    id: "compress",
    title: "Сжать изображения",
    description: "Уменьшение размера файла",
    icon: Minimize2,
    color: "orange",
    category: 2,
    input: "jpg png webp bmp avif",
    output: "compress",
  },
  {
    id: "split",
    title: "Разделить PDF",
    description: "Извлечение страниц",
    icon: Scissors,
    color: "red",
    category: 3,
    input: "pdf",
    output: "split",
  },
  {
    id: "text",
    title: "Текст и HTML",
    description: "TXT, Markdown, HTML → DOCX, PDF, HTML, MD",
    icon: FileType2,
    color: "blue",
    category: 1,
    input: "txt md html",
    output: "docx pdf html txt md",
  },
  {
    id: "photo",
    title: "Изображения в PDF",
    description: "JPG, PNG, WEBP и др. → PDF",
    icon: BookImage,
    color: "purple",
    category: 2,
    input: "jpg png webp gif bmp avif svg",
    output: "pdf",
  },
  {
    id: "render",
    title: "PDF в изображения",
    description: "PDF → PNG, JPG (150–300 DPI), DOCX по тексту",
    icon: Images,
    color: "red",
    category: 3,
    input: "pdf",
    output: "png jpg docx",
  },
  {
    id: "zip",
    title: "Создать ZIP",
    description: "Любые файлы в один архив",
    icon: FileArchive,
    color: "orange",
    category: 4,
    input: "*",
    output: "zip",
  },
  {
    id: "unzip",
    title: "Распаковать ZIP",
    description: "Просмотр и скачивание файлов",
    icon: FolderOpen,
    color: "orange",
    category: 4,
    input: "zip",
    output: "unzip",
  },
  {
    id: "icons",
    title: "Favicon и Base64",
    description: "Иконки для сайта и код",
    icon: Braces,
    color: "green",
    category: 2,
    input: "jpg png webp svg",
    output: "favicon base64 ico",
  },
  {
    id: "audio",
    title: "Музыка и аудио",
    description: "MP3, WAV, OGG, M4A, FLAC → MP3, WAV",
    icon: Music,
    color: "purple",
    category: 5,
    input: "mp3 wav ogg m4a flac aac",
    output: "mp3 wav",
  },
  {
    id: "notation",
    title: "Ноты MuseScore и MusicXML",
    description: ".mscz \u2194 .mscx, .mxl \u2194 .musicxml",
    icon: Music2,
    color: "purple",
    category: 5,
    input: "mscz mscx mxl musicxml xml",
    output: "mscz mscx mxl musicxml",
  },
  {
    id: "video",
    title: "Видео в GIF",
    description: "MP4, WebM, MOV → GIF или кадр JPG/PNG",
    icon: Clapperboard,
    color: "red",
    category: 6,
    input: "mp4 webm mov",
    output: "gif jpg png",
  },
  {
    id: "html",
    title: "HTML в PDF и текст",
    description: "HTML → PDF, Markdown, TXT, DOCX",
    icon: Globe,
    color: "blue",
    category: 1,
    input: "html",
    output: "pdf md txt docx",
  },
  {
    id: "qr",
    title: "QR-код из текста",
    description: "Текст или ссылка → PNG / SVG код",
    icon: QrCode,
    color: "green",
    category: 2,
    input: "txt",
    output: "png svg",
  },
];

export const names: Record<string, string> = {
  merge: "Объединить PDF",
  split: "Извлечь страницы",
  zip: "Создать ZIP",
  unzip: "Распаковать ZIP",
  compress: "Сжать",
  favicon: "Favicon Pack",
  base64: "Base64",
  ico: "ICO-иконка",
  gif: "GIF",
};

const EXT_ALIAS: Record<string, string> = {
  jpeg: "jpg",
  htm: "html",
  markdown: "md",
};

/** Расширение файла без точки, нормализованное (jpeg→jpg, markdown→md). */
export function ext(file: { name: string }): string {
  const base = file.name.split(/[\\/]/).pop() ?? "";
  const i = base.lastIndexOf(".");
  // Нет точки, имя вида ".gitignore" или точка в конце — расширения нет.
  if (i <= 0 || i === base.length - 1) return "";
  const s = base.slice(i + 1).toLowerCase();
  return EXT_ALIAS[s] ?? s;
}

/** Имя файла без расширения (для .tar.gz убирает оба суффикса). */
export function stem(f: { name: string }): string {
  if (/\.tar\.gz$/i.test(f.name)) return f.name.replace(/\.tar\.gz$/i, "");
  const i = f.name.lastIndexOf(".");
  return i > 0 ? f.name.slice(0, i) : f.name;
}

export const supports = (t: ToolDef, f: File) =>
  t.input === "*" || t.input.split(" ").includes(ext(f));

const ACCEPT_MIME: Record<string, string> = {
  jpg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
  bmp: "image/bmp",
  avif: "image/avif",
  svg: "image/svg+xml",
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  txt: "text/plain",
  md: "text/markdown",
  html: "text/html",
  csv: "text/csv",
  tsv: "text/tab-separated-values",
  json: "application/json",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  zip: "application/zip",
  mp3: "audio/mpeg",
  wav: "audio/wav",
  ogg: "audio/ogg",
  m4a: "audio/mp4",
  flac: "audio/flac",
  aac: "audio/aac",
  mp4: "video/mp4",
  webm: "video/webm",
  mov: "video/quicktime",
  mscz: "application/octet-stream",
  mscx: "application/octet-stream",
  mxl: "application/octet-stream",
  musicxml: "application/vnd.recordare.musicxml+xml",
};

const ACCEPT_EXTRA: Record<string, string[]> = {
  jpg: [".jpeg"],
  md: [".markdown"],
  html: [".htm"],
};

/** Значение для атрибута accept у <input type=file>. */
export function acceptFor(tool?: ToolDef): string | undefined {
  if (!tool || tool.input === "*") return undefined;
  const parts: string[] = [];
  for (const token of tool.input.split(" ")) {
    parts.push("." + token, ...(ACCEPT_EXTRA[token] ?? []));
    if (ACCEPT_MIME[token]) parts.push(ACCEPT_MIME[token]);
  }
  return parts.join(",");
}

const NOTATION_PAIRS: Record<string, string[]> = {
  mscz: ["mscx"],
  mscx: ["mscz"],
  mxl: ["musicxml"],
  musicxml: ["mxl"],
  xml: ["mxl"],
};

export const options = (files: File[], tool?: ToolDef) =>
  Array.from(
    new Set(
      tools
        .filter(
          (t) => (!tool || tool === t) && files.every((f) => supports(t, f)),
        )
        .flatMap((t) => {
          // Ноты: только родные пары .mscz<->.mscx и .mxl<->.musicxml
          if (t.id === "notation" && files.length) {
            const allowed = NOTATION_PAIRS[ext(files[0])] ?? [];
            return t.output.split(" ").filter((o) => allowed.includes(o));
          }
          const outputs = t.output.split(" ");
          // В ручном режиме (выбран конкретный инструмент) тот же формат
          // на выходе разрешён: поворот JPG в JPG, обрезка MP3 в MP3,
          // пересборка таблицы в XLSX и т.д. Фильтр «не тот же формат»
          // нужен только в авто-режиме главной страницы.
          if (tool) return outputs;
          return outputs.filter(
            (o) =>
              !files.length ||
              !files.every((f) => ext(f) === o) ||
              o === "zip",
          );
        }),
    ),
  );

export type Orientation = "auto" | "portrait" | "landscape";
export type PageSize = "a4" | "letter" | "fit";

export type Settings = {
  /** Качество JPEG/WebP и пережатие в PDF, 10–100. */
  quality: number;
  /** Поля в PDF, мм с каждой стороны. */
  margin: number;
  /** Диапазон страниц для разделения: "1-3, 5". Пусто — все. */
  range: string;
  /** Ориентация страниц PDF с фото. */
  orientation: Orientation;
  /** Размер страниц PDF с фото. */
  pageSize: PageSize;
  /** DPI рендера PDF → изображения. */
  dpi: number;
  /** Поворот изображений, градусов. */
  rotate: 0 | 90 | 180 | 270;
  /** Зеркальное отражение по горизонтали. */
  flip: boolean;
  /** Ограничение длинной стороны, px. 0 — без ограничения. */
  maxSide: number;
  /** Разделять PDF на отдельные файлы по страницам. */
  splitEach: boolean;
  /** Битрейт MP3, кбит/с. */
  bitrate: number;
  /** Громкость аудио, %. */
  volume: number;
  /** Сводить аудио в моно. */
  mono: boolean;
  /** Скорость аудио (тон меняется вместе со скоростью). */
  speed: number;
  /** Начало обрезки аудио, секунды. */
  trimStart: number;
  /** Конец обрезки аудио, секунды (0 — до конца файла). */
  trimEnd: number;
  /** Длительность GIF из видео, секунды. */
  videoSeconds: number;
  /** Кадров в секунду в GIF. */
  videoFps: number;
};

/** Колбэк прогресса конвертации: 0–100. */
export type Progress = (n: number) => void;

export const defaultSettings: Settings = {
  quality: 90,
  margin: 10,
  range: "",
  orientation: "auto",
  pageSize: "a4",
  dpi: 200,
  rotate: 0,
  flip: false,
  maxSide: 0,
  splitEach: false,
  bitrate: 192,
  volume: 100,
  mono: false,
  speed: 1,
  trimStart: 0,
  trimEnd: 0,
  videoSeconds: 5,
  videoFps: 12,
};

/** Мягкие защиты от случайной загрузки, которая положит вкладку. */
export const MAX_FILES = 200;
export const MAX_FILE_BYTES = 512 * 1024 * 1024;
export const MAX_TOTAL_BYTES = 2 * 1024 * 1024 * 1024;

export function size(n: number): string {
  if (!Number.isFinite(n) || n < 0) return "0 Б";
  const fmt = (v: number, unit: string) =>
    v.toFixed(1).replace(/\.0$/, "").replace(".", ",") + " " + unit;
  if (n < 1024) return `${Math.round(n)} Б`;
  if (n < 1048576) return fmt(n / 1024, "КБ");
  if (n < 1073741824) return fmt(n / 1048576, "МБ");
  return fmt(n / 1073741824, "ГБ");
}

/** Расширение по MIME-типу результата (браузер может вернуть другой тип). */
export function extForMime(mime: string): string {
  const map: Record<string, string> = {
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
    "image/gif": "gif",
    "image/avif": "avif",
    "image/svg+xml": "svg",
    "application/pdf": "pdf",
    "application/zip": "zip",
    "text/plain": "txt",
    "text/html": "html",
    "text/csv": "csv",
    "application/json": "json",
  };
  return map[mime] ?? "bin";
}
