import * as X from "xlsx";
import { ext, stem } from "../catalog";

const MAX_TEXT_BYTES = 50 * 1024 * 1024;

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === "object" && !Array.isArray(v);
}

export async function tables(file: File, to: string) {
  const from = ext(file);
  let sheet: X.WorkSheet;

  if (from === "json") {
    if (file.size > MAX_TEXT_BYTES)
      throw Error("That JSON is too large (over 50 MB)");
    const data: unknown = JSON.parse(await file.text());
    if (!Array.isArray(data) || !data.length)
      throw Error("JSON must be an array of objects or an array of rows");
    if (data.every((r) => Array.isArray(r))) {
      sheet = X.utils.aoa_to_sheet(data as unknown[][]);
    } else if (data.every(isPlainObject)) {
      sheet = X.utils.json_to_sheet(data as Record<string, unknown>[]);
    } else {
      throw Error("JSON: array items must be all objects or all arrays");
    }
  } else {
    const isText = from === "csv" || from === "tsv";
    if (isText && file.size > MAX_TEXT_BYTES)
      throw Error("The file is too large for a table (over 50 MB)");
    const book = isText
      ? X.read(await file.text(), { type: "string" })
      : X.read(await file.arrayBuffer(), {
          type: "array",
          sheetRows: to === "preview" ? 10 : 0,
        });
    const firstSheet = book.SheetNames[0];
    if (!firstSheet) throw Error("The file has no sheets");
    sheet = book.Sheets[firstSheet];
  }

  if (!sheet?.["!ref"]) throw Error("The table is empty");

  if (to === "preview") {
    const rows = X.utils.sheet_to_json(sheet, {
      header: 1,
      raw: false,
      defval: "",
    }) as string[][];
    // Don't render infinitely wide tables into the preview.
    return rows.slice(0, 10).map((r) => r.slice(0, 20));
  }

  const book = X.utils.book_new();
  X.utils.book_append_sheet(book, sheet, "Sheet1");
  const data =
    to === "csv"
      ? "\ufeff" + X.utils.sheet_to_csv(sheet)
      : to === "tsv"
        ? "\ufeff" + X.utils.sheet_to_csv(sheet, { FS: "\t" })
        : to === "json"
          ? JSON.stringify(
              X.utils.sheet_to_json(sheet, { defval: null }),
              null,
              2,
            )
          : X.write(book, { bookType: "xlsx", type: "array" });
  return [
    new File([data], stem(file) + "." + to, {
      type:
        to === "xlsx"
          ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          : to === "json"
            ? "application/json"
            : "text/csv;charset=utf-8",
    }),
  ];
}
