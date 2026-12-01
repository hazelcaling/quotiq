// Document ("Word page") rendering of tags and descriptions.
// Mirrors the PDF rules in App.jsx printQuotePdf so the on-screen document
// looks like the printed quote:
//  - description lines are grouped into paragraphs, headers (!!x!!) are blue,
//    bold and centred, bullets are italic with level glyphs (• – ·), "##" bullets
//    are red, and the first phrase of the first paragraph is bold;
//  - tags are bold, lines like "B-1" get the yellow tag highlight, "VE Option" /
//    "Basis of Design" are blue, "(Required)" is red, "Option…" lines are small,
//    "Budgetary…" lines are red.
// Output is escaped HTML built from the stored markers only.
import { parseInline, runsToHtml, stripMarkers, BULLET_GLYPHS } from "./richText";

const inline = (s) => runsToHtml(parseInline(s));

function leadSplit(s) {
  for (let i = 0; i < s.length; i += 1) {
    const ch = s[i];
    if (ch !== "." && ch !== ",") continue;
    const prev = i > 0 ? s[i - 1] : "";
    const next = i + 1 < s.length ? s[i + 1] : "";
    if (/\d/.test(prev) && /\d/.test(next)) continue;
    return i;
  }
  return -1;
}

const escapeHtml = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export function descriptionBlocks(description) {
  const lines = String(description || "").replace(/\r\n?/g, "\n").trim().split("\n");
  const blocks = [];
  let flow = [];
  const flush = () => {
    if (!flow.length) return;
    blocks.push({ type: "flow", text: flow.join(" ").replace(/\s+/g, " ").trim() });
    flow = [];
  };
  lines.forEach((line) => {
    const t = line.trim();
    if (!t) { flush(); return; }
    const section = t.match(/^!!(.+)!!$/);
    const boldHeader = t.match(/^\*\*(.{1,40})\*\*$/);
    if (section || boldHeader) {
      flush();
      blocks.push({ type: "section", text: (section ? section[1] : boldHeader[1]).replace(/\*\*/g, "").trim() });
      return;
    }
    if (t.startsWith("•") || t.startsWith("-")) {
      flush();
      let content = t.replace(/^[•-]\s*/, "").trim();
      const red = content.includes("##");
      if (red) content = content.replace(/##/g, "").trim();
      const lead = (line.match(/^\s*/) || [""])[0].replace(/\t/g, "  ").length;
      blocks.push({ type: "bullet", text: content, red, level: Math.min(3, Math.floor(lead / 2) + 1) });
      return;
    }
    if (/^NOTES:\s*/i.test(t)) {
      flush();
      blocks.push({ type: "notes" });
      const after = t.replace(/^NOTES:\s*/i, "").trim();
      if (after) flow.push(after);
      return;
    }
    flow.push(t);
  });
  flush();
  return blocks;
}

/** Word-style HTML for a description (as printed). */
export function docDescriptionHtml(description, { leadBold = true } = {}) {
  let usedFlow = false;
  return descriptionBlocks(description).map((b) => {
    if (b.type === "section") return `<p class="wd-h">${escapeHtml(stripMarkers(b.text))}</p>`;
    if (b.type === "notes") return `<p class="wd-notes">NOTES:</p>`;
    if (b.type === "bullet") {
      const glyph = BULLET_GLYPHS[(b.level || 1) - 1] || "•";
      return `<p class="wd-li${b.red ? " is-red" : ""}" data-level="${b.level || 1}"><span class="wd-glyph" aria-hidden="true">${glyph}</span><span>${inline(b.text)}</span></p>`;
    }
    const first = leadBold && !usedFlow;
    usedFlow = true;
    if (!first) return `<p class="wd-p">${inline(b.text)}</p>`;
    const idx = leadSplit(b.text);
    if (idx === -1) return `<p class="wd-p"><strong>${escapeHtml(stripMarkers(b.text))}</strong></p>`;
    const lead = stripMarkers(b.text.slice(0, idx + 1)).trim();
    const rest = b.text.slice(idx + 1).trim();
    return `<p class="wd-p"><strong>${escapeHtml(lead)}</strong>${rest ? ` ${inline(rest)}` : ""}</p>`;
  }).join("");
}

/** Word-style HTML for a tag (as printed). */
export function docTagHtml(tag) {
  const lines = String(tag || "").replace(/\r\n?/g, "\n").split("\n");
  return lines.map((line) => {
    const header = line.match(/^\s*!!([\s\S]*?)!!\s*$/);
    let raw = header ? header[1] : line;
    const plain = stripMarkers(raw).trim();
    if (!plain) return "";
    const autoHl = /^[A-Za-z]+-\d/.test(plain);
    const optionSmall = /^Option\b/i.test(plain);
    const budgetary = /^Budgetary\b/i.test(plain);
    raw = raw.replace(/\(([^()]*?Specification[^()]*?)\)/gi, "//($1)//");
    raw = raw.replace(/(VE Option|Basis of Design)/gi, "[blue]$1[/blue]");
    raw = raw.replace(/\(Required\)/gi, "[red](Required)[/red]");
    let body = inline(raw);
    body = body.replace(/(\([^)]*Specification[^)]*\))/gi, '<span class="wd-spec">$1</span>');
    const cls = ["wd-tag", optionSmall ? "is-option" : "", budgetary ? "is-budgetary" : "", autoHl && !optionSmall && !budgetary ? "is-auto-hl" : ""].filter(Boolean).join(" ");
    return `<div class="${cls}">${autoHl && !optionSmall && !budgetary ? `<mark class="wd-auto">${body}</mark>` : body}</div>`;
  }).join("");
}

/** Single-line rich snippet: the first line containing `term` (or the first line). */
export function richLineFor(value, term) {
  const lines = String(value || "").replace(/\r\n?/g, "\n").split("\n").filter((l) => stripMarkers(l).trim());
  const t = String(term || "").trim().toLowerCase();
  const hit = t ? lines.find((l) => stripMarkers(l).toLowerCase().includes(t)) : null;
  return (hit || lines[0] || "").replace(/^\s*[•-]\s*/, "").replace(/##/g, "").replace(/^!!(.*)!!$/, "$1");
}

export function inlineHtml(s) {
  return inline(s);
}
