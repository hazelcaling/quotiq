// Document ("Word page") rendering of tags and descriptions.
// Mirrors the PDF rules in App.jsx printQuotePdf so the on-screen document
// looks like the printed quote:
//  - description lines preserve user blank lines and intentional spacing;
//    headers (!!x!!) are blue, bold and centred, bullets are italic with
//    level glyphs (• – ·), "##" bullets are red. User-applied styles (bold,
//    italic, color, highlight) are shown as stored. The opening phrase is
//    auto-bolded at display time only when there is no [lead-off] flag and
//    the lead has no explicit bold (same helper as the editor).
//  - tags are bold, lines like "B-1" get an automatic yellow highlight unless
//    the line has [hl-off] or another explicit highlight, "VE Option" /
//    "Basis of Design" are blue, "(Required)" is red, "Option…" lines are small,
//    "Budgetary…" lines are red.
// Output is escaped HTML built from the stored markers only.
import { parseInline, runsToHtml, stripMarkers, BULLET_GLYPHS, isAutoTagLine, HL_OFF, displayLeadBold } from "./richText";

const inline = (s) => runsToHtml(parseInline(s));

const escapeHtml = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export function descriptionBlocks(description) {
  const raw = String(description || "").replace(/\r\n?/g, "\n");
  if (!raw.trim()) return [];
  const lines = raw.split("\n");
  // Trim only trailing blank lines; preserve internal and leading user blank lines.
  while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
  const blocks = [];
  lines.forEach((line) => {
    const t = line.trim();
    if (!t) {
      blocks.push({ type: "blank" });
      return;
    }
    // Only an explicit Header style (!!...!!) is a heading. A line that is just
    // bold (**...**) stays normal-size bold body text.
    const section = t.match(/^!!(.+)!!$/);
    if (section) {
      blocks.push({ type: "section", text: section[1].replace(/\*\*/g, "").trim() });
      return;
    }
    if (t.startsWith("•") || t.startsWith("-")) {
      let content = t.replace(/^[•-]\s*/, "").trim();
      const red = content.includes("##");
      if (red) content = content.replace(/##/g, "").trim();
      const lead = (line.match(/^\s*/) || [""])[0].replace(/\t/g, "  ").length;
      blocks.push({ type: "bullet", text: content, red, level: Math.min(3, Math.floor(lead / 2) + 1) });
      return;
    }
    if (/^NOTES:\s*/i.test(t)) {
      blocks.push({ type: "notes" });
      const after = t.replace(/^NOTES:\s*/i, "").trim();
      if (after) blocks.push({ type: "flow", text: after });
      return;
    }
    blocks.push({ type: "flow", text: line.replace(/\s+$/, "") });
  });
  return blocks;
}

/** Word-style HTML for a description (as printed / as edited). */
export function docDescriptionHtml(description) {
  return descriptionBlocks(displayLeadBold(description)).map((b) => {
    if (b.type === "blank") return `<p class="wd-blank" aria-hidden="true">&nbsp;</p>`;
    if (b.type === "section") return `<p class="wd-h">${escapeHtml(stripMarkers(b.text))}</p>`;
    if (b.type === "notes") return `<p class="wd-notes">NOTES:</p>`;
    if (b.type === "bullet") {
      const glyph = BULLET_GLYPHS[(b.level || 1) - 1] || "•";
      return `<p class="wd-li${b.red ? " is-red" : ""}" data-level="${b.level || 1}"><span class="wd-glyph" aria-hidden="true">${glyph}</span><span>${inline(b.text)}</span></p>`;
    }
    return `<p class="wd-p">${inline(b.text)}</p>`;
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
    const autoHl = isAutoTagLine(plain);
    const optionSmall = /^Option\b/i.test(plain);
    const budgetary = /^Budgetary\b/i.test(plain);
    raw = raw.replace(/\(([^()]*?Specification[^()]*?)\)/gi, "//($1)//");
    raw = raw.replace(/(VE Option|Basis of Design)/gi, "[blue]$1[/blue]");
    raw = raw.replace(/\(Required\)/gi, "[red](Required)[/red]");
    const runs = parseInline(raw);
    runs.forEach((r) => {
      if (r.highlight === HL_OFF) r.highlight = null;
      else if (autoHl && !r.highlight) r.highlight = "yellow";
    });
    let body = runsToHtml(runs);
    body = body.replace(/(\([^)]*Specification[^)]*\))/gi, '<span class="wd-spec">$1</span>');
    const cls = ["wd-tag", optionSmall ? "is-option" : "", budgetary ? "is-budgetary" : "", autoHl ? "is-auto-hl" : ""].filter(Boolean).join(" ");
    return `<div class="${cls}">${body}</div>`;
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
