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
  "All",
  "Documents",
  "Images",
  "PDF",
  "Archives",
  "Audio",
  "Video",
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
  /** Input extensions, space-separated. "*" — any file. */
  input: string;
  /** Output extensions, space-separated. */
  output: string;
}

/** Legacy-compatible type name. */
export type Tool = ToolDef;

export const tools: ToolDef[] = [
  {
    id: "word",
    title: "Word to PDF",
    description: "Word (DOCX) → PDF, HTML, TXT — free online",
    icon: FileText,
    color: "blue",
    category: 1,
    input: "docx",
    output: "pdf html txt",
  },
  {
    id: "images",
    title: "Image Converter",
    description: "JPG, PNG, WEBP, GIF, BMP, AVIF, SVG, HEIC (iPhone) → JPG, PNG, WEBP",
    icon: Images,
    color: "purple",
    category: 2,
    input: "jpg png webp gif bmp avif svg heic heif",
    output: "png jpg webp",
  },
  {
    id: "merge",
    title: "Merge PDF",
    description: "Several PDFs into one",
    icon: FileStack,
    color: "red",
    category: 3,
    input: "pdf",
    output: "merge",
  },
  {
    id: "tables",
    title: "Table Converter",
    description: "XLSX, CSV, TSV, JSON",
    icon: Sheet,
    color: "green",
    category: 1,
    input: "xlsx csv tsv json",
    output: "xlsx csv tsv json",
  },
  {
    id: "compress",
    title: "Compress Images",
    description: "Reduce file size",
    icon: Minimize2,
    color: "orange",
    category: 2,
    input: "jpg png webp bmp avif",
    output: "compress",
  },
  {
    id: "split",
    title: "Split PDF",
    description: "Extract pages",
    icon: Scissors,
    color: "red",
    category: 3,
    input: "pdf",
    output: "split",
  },
  {
    id: "text",
    title: "Text and HTML",
    description: "TXT, Markdown, HTML → DOCX, PDF, HTML, MD",
    icon: FileType2,
    color: "blue",
    category: 1,
    input: "txt md html",
    output: "docx pdf html txt md",
  },
  {
    id: "photo",
    title: "Images to PDF",
    description: "JPG, PNG, WEBP, HEIC photos → PDF",
    icon: BookImage,
    color: "purple",
    category: 2,
    input: "jpg png webp gif bmp avif svg heic heif",
    output: "pdf",
  },
  {
    id: "render",
    title: "PDF to Images",
    description: "PDF → PNG, JPG (150–300 DPI), DOCX from text",
    icon: Images,
    color: "red",
    category: 3,
    input: "pdf",
    output: "png jpg docx",
  },
  {
    id: "zip",
    title: "Create ZIP",
    description: "Any files in one archive",
    icon: FileArchive,
    color: "orange",
    category: 4,
    input: "*",
    output: "zip",
  },
  {
    id: "unzip",
    title: "Unzip",
    description: "Browse and download files",
    icon: FolderOpen,
    color: "orange",
    category: 4,
    input: "zip",
    output: "unzip",
  },
  {
    id: "icons",
    title: "Favicon and Base64",
    description: "Icons for your site and code",
    icon: Braces,
    color: "green",
    category: 2,
    input: "jpg png webp svg",
    output: "favicon base64 ico",
  },
  {
    id: "audio",
    title: "Music and Audio",
    description: "MP3, WAV, OGG, M4A, FLAC → MP3, WAV",
    icon: Music,
    color: "purple",
    category: 5,
    input: "mp3 wav ogg m4a flac aac",
    output: "mp3 wav",
  },
  {
    id: "notation",
    title: "MuseScore and MusicXML Notation",
    description: ".mscz/.musicxml files \u2194, plus PDF/PNG/JPG sheet-music recognition",
    icon: Music2,
    color: "purple",
    category: 5,
    input: "mscz mscx mxl musicxml xml pdf png jpg webp gif bmp avif svg heic heif",
    output: "mscz mscx mxl musicxml",
  },
  {
    id: "video",
    title: "Video to GIF",
    description: "MP4, WebM, MOV → GIF, MP3 audio or a JPG/PNG frame",
    icon: Clapperboard,
    color: "red",
    category: 6,
    input: "mp4 webm mov",
    output: "gif jpg png mp3",
  },
  {
    id: "html",
    title: "HTML to PDF and Text",
    description: "HTML → PDF, Markdown, TXT, DOCX",
    icon: Globe,
    color: "blue",
    category: 1,
    input: "html",
    output: "pdf md txt docx",
  },
  {
    id: "qr",
    title: "QR Code from Text",
    description: "Text or link → PNG / SVG code",
    icon: QrCode,
    color: "green",
    category: 2,
    input: "txt",
    output: "png svg",
  },
];

export const names: Record<string, string> = {
  merge: "Merge PDF",
  split: "Extract Pages",
  zip: "Create ZIP",
  unzip: "Unzip",
  compress: "Compress",
  favicon: "Favicon Pack",
  base64: "Base64",
  ico: "ICO Icon",
  gif: "GIF",
};

const EXT_ALIAS: Record<string, string> = {
  jpeg: "jpg",
  htm: "html",
  markdown: "md",
};

/** File extension without the dot, normalized (jpeg→jpg, markdown→md). */
export function ext(file: { name: string }): string {
  const base = file.name.split(/[\\/]/).pop() ?? "";
  const i = base.lastIndexOf(".");
  // No dot, a name like ".gitignore", or a trailing dot — no extension.
  if (i <= 0 || i === base.length - 1) return "";
  const s = base.slice(i + 1).toLowerCase();
  return EXT_ALIAS[s] ?? s;
}

/** File name without extension (strips both suffixes for .tar.gz). */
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
  heic: "image/heic",
  heif: "image/heif",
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

/** Value for the accept attribute of <input type=file>. */
export function acceptFor(tool?: ToolDef): string | undefined {
  if (!tool || tool.input === "*") return undefined;
  const parts: string[] = [];
  for (const token of tool.input.split(" ")) {
    parts.push("." + token, ...(ACCEPT_EXTRA[token] ?? []));
    if (ACCEPT_MIME[token]) parts.push(ACCEPT_MIME[token]);
  }
  return parts.join(",");
}

// Any notation input can be saved as .mscz, .mscx, .mxl or .musicxml
// (containers are unpacked/repacked losslessly; MuseScore ↔ MusicXML
// goes through a basic note-model conversion; PDF/image pages of sheet
// music are recognized with the basic OMR in lib/omr.ts).
const NOTATION_PAIRS: Record<string, string[]> = {
  mscz: ["mscx", "mxl", "musicxml"],
  mscx: ["mscz", "mxl", "musicxml"],
  mxl: ["musicxml", "mscx", "mscz"],
  musicxml: ["mxl", "mscx", "mscz"],
  xml: ["musicxml", "mxl", "mscx", "mscz"],
  // Sheet-music images/PDF pages → notation via OCR (see lib/omr.ts)
  pdf: ["mscz", "musicxml", "mscx", "mxl"],
  png: ["mscz", "musicxml", "mscx", "mxl"],
  jpg: ["mscz", "musicxml", "mscx", "mxl"],
  webp: ["mscz", "musicxml", "mscx", "mxl"],
  gif: ["mscz", "musicxml", "mscx", "mxl"],
  bmp: ["mscz", "musicxml", "mscx", "mxl"],
  avif: ["mscz", "musicxml", "mscx", "mxl"],
  svg: ["mscz", "musicxml", "mscx", "mxl"],
  heic: ["mscz", "musicxml", "mscx", "mxl"],
  heif: ["mscz", "musicxml", "mscx", "mxl"],
};

export const options = (files: File[], tool?: ToolDef) =>
  Array.from(
    new Set(
      tools
        .filter(
          (t) => (!tool || tool === t) && files.every((f) => supports(t, f)),
        )
        .flatMap((t) => {
          // Notation: any input → any notation output except the same format
          if (t.id === "notation" && files.length) {
            const allowed = NOTATION_PAIRS[ext(files[0])] ?? [];
            return t.output.split(" ").filter((o) => allowed.includes(o));
          }
          const outputs = t.output.split(" ");
          // In manual mode (a specific tool is chosen) the same output format
          // is allowed: rotate JPG to JPG, trim MP3 to MP3,
          // rebuild a table as XLSX, etc. The "not the same format" filter
          // is only needed in the home page auto mode.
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
  /** JPEG/WebP quality and PDF recompression, 10–100. */
  quality: number;
  /** PDF margins, mm on each side. */
  margin: number;
  /** Page range for splitting: "1-3, 5". Empty — all pages. */
  range: string;
  /** Orientation of PDF pages with photos. */
  orientation: Orientation;
  /** Size of PDF pages with photos. */
  pageSize: PageSize;
  /** DPI for rendering PDF → images. */
  dpi: number;
  /** Image rotation, degrees. */
  rotate: 0 | 90 | 180 | 270;
  /** Mirror horizontally. */
  flip: boolean;
  /** Longest-side limit, px. 0 — no limit. */
  maxSide: number;
  /** Split the PDF into separate single-page files. */
  splitEach: boolean;
  /** MP3 bitrate, kbps. */
  bitrate: number;
  /** Audio volume, %. */
  volume: number;
  /** Mix audio down to mono. */
  mono: boolean;
  /** Audio speed (pitch changes with speed). */
  speed: number;
  /** Audio trim start, seconds. */
  trimStart: number;
  /** Audio trim end, seconds (0 — to the end of the file). */
  trimEnd: number;
  /** GIF duration from video, seconds. */
  videoSeconds: number;
  /** Frames per second in GIF. */
  videoFps: number;
};

/** Conversion progress callback: 0–100. */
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

/** Soft guards against an accidental upload that would freeze the tab. */
export const MAX_FILES = 200;
export const MAX_FILE_BYTES = 512 * 1024 * 1024;
export const MAX_TOTAL_BYTES = 2 * 1024 * 1024 * 1024;

export function size(n: number): string {
  if (!Number.isFinite(n) || n < 0) return "0 B";
  const fmt = (v: number, unit: string) =>
    v.toFixed(1).replace(/\.0$/, "") + " " + unit;
  if (n < 1024) return `${Math.round(n)} B`;
  if (n < 1048576) return fmt(n / 1024, "KB");
  if (n < 1073741824) return fmt(n / 1048576, "MB");
  return fmt(n / 1073741824, "GB");
}

/** Extension by result MIME type (the browser may return another type). */
export function extForMime(mime: string): string {
  const map: Record<string, string> = {
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
    "image/gif": "gif",
    "image/avif": "avif",
    "image/svg+xml": "svg",
    "image/heic": "heic",
    "image/heif": "heic",
    "application/pdf": "pdf",
    "application/zip": "zip",
    "text/plain": "txt",
    "text/html": "html",
    "text/csv": "csv",
    "application/json": "json",
  };
  return map[mime] ?? "bin";
}
