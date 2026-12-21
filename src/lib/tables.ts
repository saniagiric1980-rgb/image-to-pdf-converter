import * as X from "xlsx";
import { ext, stem } from "../catalog";
export async function tables(file: File, to: string) {
  let sheet: X.WorkSheet;
  if (ext(file) === "json") {
    const data = JSON.parse(await file.text());
    if (
      !Array.isArray(data) ||
      !data.length ||
      data.some((r) => !r || typeof r !== "object")
    )
      throw Error("JSON должен содержать массив объектов или строк таблицы");
    sheet = Array.isArray(data[0])
      ? X.utils.aoa_to_sheet(data)
      : X.utils.json_to_sheet(data);
  } else {
    const book =
      ext(file) === "csv"
        ? X.read(await file.text(), { type: "string", raw: true })
        : X.read(await file.arrayBuffer(), {
            type: "array",
            sheetRows: to === "preview" ? 10 : 0,
          });
    sheet = book.Sheets[book.SheetNames[0]];
  }
  if (!sheet?.["!ref"]) throw Error("Таблица пуста");
  if (to === "preview")
    return X.utils
      .sheet_to_json(sheet, { header: 1, raw: false, defval: "" })
      .slice(0, 10);
  const book = X.utils.book_new();
  X.utils.book_append_sheet(book, sheet, "Лист1");
  const data =
    to === "csv"
      ? "\ufeff" + X.utils.sheet_to_csv(sheet)
      : to === "json"
        ? JSON.stringify(
            X.utils.sheet_to_json(sheet, { defval: null }),
            null,
            2,
          )
        : X.write(book, { bookType: "xlsx", type: "array" });
  return [new File([data], stem(file) + "." + to)];
}
