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
} from "lucide-react";
export const categories = ["Все", "Документы", "Изображения", "PDF", "Архивы"];
export const tools = [
  [
    "word",
    "Word в PDF",
    "DOCX → PDF, HTML, TXT",
    FileText,
    "blue",
    1,
    "docx",
    "pdf html txt",
  ],
  [
    "images",
    "Конвертер изображений",
    "PNG, JPG, WEBP",
    Images,
    "purple",
    2,
    "png jpg webp",
    "png jpg webp",
  ],
  [
    "merge",
    "Объединить PDF",
    "Несколько PDF в один",
    FileStack,
    "red",
    3,
    "pdf",
    "merge",
  ],
  [
    "tables",
    "Конвертер таблиц",
    "XLSX, CSV, JSON",
    Sheet,
    "green",
    1,
    "xlsx csv json",
    "xlsx csv json",
  ],
  [
    "compress",
    "Сжать изображения",
    "Уменьшение размера файла",
    Minimize2,
    "orange",
    2,
    "png jpg webp",
    "compress",
  ],
  [
    "split",
    "Разделить PDF",
    "Извлечение страниц",
    Scissors,
    "red",
    3,
    "pdf",
    "split",
  ],
  [
    "text",
    "Текст в Word",
    "TXT, Markdown, HTML → DOCX",
    FileType2,
    "blue",
    1,
    "txt md html",
    "docx",
  ],
  [
    "photo",
    "Изображения в PDF",
    "JPG, PNG, WEBP → PDF",
    BookImage,
    "purple",
    2,
    "jpg png webp",
    "pdf",
  ],
  [
    "render",
    "PDF в изображения",
    "PDF → PNG, JPG",
    Images,
    "red",
    3,
    "pdf",
    "png jpg",
  ],
  [
    "zip",
    "Создать ZIP",
    "Любые файлы в один архив",
    FileArchive,
    "orange",
    4,
    "*",
    "zip",
  ],
  [
    "unzip",
    "Распаковать ZIP",
    "Просмотр и скачивание файлов",
    FolderOpen,
    "orange",
    4,
    "zip",
    "unzip",
  ],
  [
    "icons",
    "Favicon и Base64",
    "Иконки для сайта и код",
    Braces,
    "green",
    2,
    "png jpg webp",
    "favicon base64",
  ],
] as const;
export type Tool = (typeof tools)[number];
export const names: Record<string, string> = {
  merge: "Объединить PDF",
  split: "Извлечь страницы",
  zip: "Создать ZIP",
  unzip: "Распаковать ZIP",
  compress: "Сжать",
  favicon: "Favicon Pack",
  base64: "Base64",
};
export const ext = (f: File) => {
  const s = f.name.split(".").pop()!.toLowerCase();
  return (
    ({ jpeg: "jpg", htm: "html", markdown: "md" } as Record<string, string>)[
      s
    ] || s
  );
};
export const stem = (f: File) => f.name.replace(/\.[^.]+$/, "");
export const supports = (t: Tool, f: File) =>
  t[6] === "*" || t[6].split(" ").includes(ext(f));
export const options = (files: File[], tool?: Tool) =>
  Array.from(
    new Set(
      tools
        .filter(
          (t) => (!tool || tool === t) && files.every((f) => supports(t, f)),
        )
        .flatMap((t) =>
          t[7]
            .split(" ")
            .filter(
              (o) =>
                !files.length ||
                !files.every((f) => ext(f) === o) ||
                o === "zip",
            ),
        ),
    ),
  );
export type Settings = {
  quality: number;
  landscape: boolean;
  margin: number;
  range: string;
};
export type Progress = (n: number) => void;
export const size = (n: number) =>
  n < 1024
    ? n + " Б"
    : n < 1048576
      ? (n / 1024).toFixed(1) + " КБ"
      : (n / 1048576).toFixed(2) + " МБ";
