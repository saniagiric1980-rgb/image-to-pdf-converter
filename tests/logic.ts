// Тесты чистой логики: catalog (options/ext/size) и router (parseHash).
// Запуск: npx esbuild tests/logic.ts --bundle --platform=node --format=esm --outfile=/tmp/logic.mjs && node /tmp/logic.mjs
import {
  ext,
  stem,
  size,
  supports,
  options,
  tools,
  acceptFor,
} from "../src/catalog";
import { parseHash } from "../src/lib/router";

let failures = 0;
function check(name: string, cond: boolean, extra = "") {
  if (cond) console.log(`  ✓ ${name}`);
  else {
    failures++;
    console.log(`  ✗ ${name} ${extra}`);
  }
}
function eq(name: string, got: unknown, want: unknown) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  check(name, ok, `— got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`);
}
const F = (name: string) => new File(["x"], name);

console.log("ext / stem / size");
eq("ext jpg", ext(F("a.JPG")), "jpg");
eq("ext jpeg→jpg", ext(F("a.jpeg")), "jpg");
eq("ext markdown→md", ext(F("a.markdown")), "md");
eq("ext htm→html", ext(F("a.htm")), "html");
eq("ext no ext", ext(F("README")), "");
eq("ext dotfile", ext(F(".gitignore")), "");
eq("ext trailing dot", ext(F("a.")), "");
eq("ext tar.gz", ext(F("a.tar.gz")), "gz");
eq("stem tar.gz", stem(F("a.tar.gz")), "a");
eq("stem simple", stem(F("a.jpg")), "a");
eq("stem no ext", stem(F("README")), "README");
eq("size 0", size(0), "0 B");
eq("size bytes", size(512), "512 B");
eq("size KB", size(1536), "1.5 KB");
eq("size MB", size(2 * 1048576), "2 MB");
eq("size GB", size(2 * 1073741824), "2 GB");
eq("size NaN", size(NaN), "0 B");

console.log("supports / acceptFor");
const images = tools.find((t) => t.id === "images")!;
check("images supports jpg", supports(images, F("a.jpg")));
check("images rejects pdf", !supports(images, F("a.pdf")));
const zipTool = tools.find((t) => t.id === "zip")!;
check("zip supports any", supports(zipTool, F("a.exe")));
check("acceptFor images contains .jpg", (acceptFor(images) ?? "").includes(".jpg"));
check("acceptFor home undefined", acceptFor(undefined) === undefined);
check("acceptFor zip undefined", acceptFor(zipTool) === undefined);

console.log("options — авто-режим (главная)");
eq("auto jpg", options([F("a.jpg")]).includes("png"), true);
eq("auto jpg no same-format", options([F("a.jpg")]).includes("jpg"), false);
eq("auto pdf has png", options([F("a.pdf")]).includes("png"), true);
eq("auto pdf has merge", options([F("a.pdf")]).includes("merge"), true);
eq("auto mp3 has wav", options([F("a.mp3")]).includes("wav"), true);
eq("auto mp3 no same-format", options([F("a.mp3")]).includes("mp3"), false);
check("auto always has zip", options([F("a.jpg")]).includes("zip"));
check("auto mixed jpg+pdf has zip+notation", options([F("a.jpg"), F("b.pdf")]).includes("zip") && options([F("a.jpg"), F("b.pdf")]).includes("mscz") && options([F("a.jpg"), F("b.pdf")]).includes("musicxml"));

console.log("options — режим инструмента (тот же формат должен быть доступен)");
const audio = tools.find((t) => t.id === "audio")!;
eq("audio mp3→mp3 allowed", options([F("a.mp3")], audio).includes("mp3"), true);
eq("audio mp3→wav allowed", options([F("a.mp3")], audio).includes("wav"), true);
eq("images jpg→jpg allowed", options([F("a.jpg")], images).includes("jpg"), true);
eq("images jpg→png allowed", options([F("a.jpg")], images).includes("png"), true);
const tables = tools.find((t) => t.id === "tables")!;
eq("tables xlsx→xlsx allowed", options([F("a.xlsx")], tables).includes("xlsx"), true);
eq("tables xlsx→csv allowed", options([F("a.xlsx")], tables).includes("csv"), true);
const text = tools.find((t) => t.id === "text")!;
eq("text txt→txt allowed", options([F("a.txt")], text).includes("txt"), true);
eq("text md→md allowed", options([F("a.md")], text).includes("md"), true);
eq("text html→html allowed", options([F("a.html")], text).includes("html"), true);
const word = tools.find((t) => t.id === "word")!;
eq("word docx→pdf allowed", options([F("a.docx")], word).includes("pdf"), true);
eq("word docx→txt allowed", options([F("a.docx")], word).includes("txt"), true);
const notation = tools.find((t) => t.id === "notation")!;
eq("notation mscz→mscx", options([F("a.mscz")], notation).includes("mscx"), true);
eq("notation mscz→musicxml", options([F("a.mscz")], notation).includes("musicxml"), true);
eq("notation mscz→mxl", options([F("a.mscz")], notation).includes("mxl"), true);
eq("notation mscz→mscz excluded", options([F("a.mscz")], notation).includes("mscz"), false);
eq("notation mxl→musicxml", options([F("a.mxl")], notation).includes("musicxml"), true);
eq("notation mxl→mscz", options([F("a.mxl")], notation).includes("mscz"), true);
eq("notation musicxml→mscz", options([F("a.musicxml")], notation).includes("mscz"), true);
eq("notation xml→mxl", options([F("a.xml")], notation).includes("mxl"), true);
eq("notation xml→mscz", options([F("a.xml")], notation).includes("mscz"), true);
eq("notation pdf→mscz (OCR)", options([F("a.pdf")], notation).includes("mscz"), true);
eq("notation pdf→musicxml (OCR)", options([F("a.pdf")], notation).includes("musicxml"), true);
eq("notation png→mscz (OCR)", options([F("a.png")], notation).includes("mscz"), true);
eq("notation png→musicxml (OCR)", options([F("a.png")], notation).includes("musicxml"), true);
eq("notation jpg→mscz (OCR)", options([F("a.jpeg")], notation).includes("mscz"), true);
check("notation supports pdf input", supports(notation, F("a.pdf")));
check("notation supports png input", supports(notation, F("a.png")));
eq("notation heic→mscz (OCR)", options([F("a.heic")], notation).includes("mscz"), true);

console.log("HEIC и видео→MP3");
const photo = tools.find((t) => t.id === "photo")!;
const video = tools.find((t) => t.id === "video")!;
check("images supports heic", supports(images, F("IMG_0001.HEIC")));
check("images supports heif", supports(images, F("a.heif")));
check("photo supports heic", supports(photo, F("a.heic")));
eq("images heic→jpg allowed", options([F("a.heic")], images).includes("jpg"), true);
eq("images heic→png allowed", options([F("a.heic")], images).includes("png"), true);
eq("photo heic→pdf allowed", options([F("a.heic")], photo).includes("pdf"), true);
eq("photo jpg→pdf allowed", options([F("a.jpg")], photo).includes("pdf"), true);
eq("video mp4→mp3 allowed", options([F("a.mp4")], video).includes("mp3"), true);
eq("video webm→mp3 allowed", options([F("a.webm")], video).includes("mp3"), true);
eq("video mp4→gif allowed", options([F("a.mp4")], video).includes("gif"), true);
eq("auto heic has jpg", options([F("a.heic")]).includes("jpg"), true);
eq("word docx→pdf in auto", options([F("a.docx")]).includes("pdf"), true);

console.log("parseHash");
eq("home", parseHash("#/"), { name: "home" });
eq("empty", parseHash(""), { name: "home" });
eq("tool", parseHash("#/tool/audio"), { name: "tool", id: "audio" });
eq("page faq", parseHash("#/faq"), { name: "page", id: "faq" });
eq("unknown → home", parseHash("#/nope"), { name: "home" });
let crashed = false;
try {
  parseHash("#/tool/%E0%A4%A");
} catch {
  crashed = true;
}
check("malformed hash does not crash", !crashed);

console.log(failures ? `\n❌ ${failures} провалов` : "\n✅ Все тесты пройдены");
process.exit(failures ? 1 : 0);
