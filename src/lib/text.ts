import { Document, Paragraph, TextRun, Packer, HeadingLevel } from "docx";
import { marked } from "marked";
import { ext, stem } from "../catalog";
export async function textDoc(file: File) {
  const raw = await file.text(),
    children: Paragraph[] = [];
  if (ext(file) === "txt")
    for (const text of raw.split(/\r?\n/))
      children.push(new Paragraph({ text }));
  else {
    const template = document.createElement("template");
    template.innerHTML = ext(file) === "md" ? await marked.parse(raw) : raw;
    let runs: TextRun[] = [],
      heading: (typeof HeadingLevel)[keyof typeof HeadingLevel] | undefined;
    function flush() {
      if (runs.length)
        children.push(new Paragraph({ children: runs, heading }));
      runs = [];
      heading = undefined;
    }
    function visit(node: Node) {
      const el = node as HTMLElement,
        tag = el.nodeName;
      if (["STYLE", "SCRIPT", "TITLE", "IFRAME", "OBJECT"].includes(tag))
        return;
      if (node.nodeType === 3) {
        const p = node.parentElement,
          text = node.textContent || "";
        if (text.trim() || runs.length)
          runs.push(
            new TextRun({
              text,
              bold: !!p?.closest("b,strong,th"),
              italics: !!p?.closest("em,i"),
              underline: p?.closest("u") ? {} : undefined,
              strike: !!p?.closest("s,del"),
            }),
          );
        return;
      }
      const block = /^(P|DIV|H[1-6]|LI|TR|PRE|BLOCKQUOTE)$/.test(tag);
      if (block) flush();
      if (/^H[1-6]$/.test(tag))
        heading =
          HeadingLevel[`HEADING_${tag[1]}` as keyof typeof HeadingLevel];
      if (tag === "LI") runs.push(new TextRun("• "));
      if (tag === "BR") runs.push(new TextRun({ break: 1 }));
      node.childNodes.forEach(visit);
      if (tag === "TD" || tag === "TH") runs.push(new TextRun("    "));
      if (block) flush();
    }
    visit(template.content);
    flush();
  }
  const blob = await Packer.toBlob(new Document({ sections: [{ children }] }));
  return [new File([blob], stem(file) + ".docx", { type: blob.type })];
}
