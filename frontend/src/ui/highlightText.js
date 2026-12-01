// Pure search-highlight helpers (no React).
import { stripMarkers } from "./richText";

export function normTerm(term) {
  return String(term ?? "").trim();
}

/** Non-overlapping [start, end) ranges of `term` inside `text`. */
export function matchRanges(text, term) {
  const t = normTerm(term).toLowerCase();
  const s = String(text ?? "");
  if (!t || !s) return [];
  const hay = s.toLowerCase();
  const out = [];
  let i = hay.indexOf(t);
  while (i !== -1) {
    out.push([i, i + t.length]);
    i = hay.indexOf(t, i + t.length);
  }
  return out;
}

export function hasMatch(text, term) {
  return matchRanges(text, term).length > 0;
}

function wrapBlock(block, term, doc) {
  const walker = doc.createTreeWalker(block, NodeFilter.SHOW_TEXT);
  const nodes = [];
  let full = "";
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    nodes.push({ node: n, start: full.length });
    full += n.nodeValue;
  }
  const ranges = matchRanges(full, term);
  if (!ranges.length) return;
  // walk backwards so earlier offsets stay valid while we split nodes
  for (let r = ranges.length - 1; r >= 0; r -= 1) {
    const [a, b] = ranges[r];
    for (let k = nodes.length - 1; k >= 0; k -= 1) {
      const { node, start } = nodes[k];
      const end = start + node.nodeValue.length;
      if (end <= a || start >= b) continue;
      const from = Math.max(a, start) - start;
      const to = Math.min(b, end) - start;
      let target = node;
      if (to < target.nodeValue.length) target.splitText(to);
      if (from > 0) target = target.splitText(from);
      const mark = doc.createElement("mark");
      mark.className = "qx-hl";
      target.parentNode.insertBefore(mark, target);
      mark.appendChild(target);
    }
  }
}

/** Apply highlights to an HTML string (each top-level line block separately). */
export function highlightHtml(html, term) {
  if (!normTerm(term) || typeof document === "undefined") return html;
  const tpl = document.createElement("template");
  tpl.innerHTML = html;
  const root = tpl.content;
  const blocks = root.children.length ? Array.from(root.children) : [root];
  blocks.forEach((b) => wrapBlock(b, term, document));
  return tpl.innerHTML;
}

/** A short excerpt of plain text centred on the first match. */
export function excerptAround(text, term, radius = 60) {
  const plain = stripMarkers(String(text || "")).replace(/##/g, "").replace(/\s*\n\s*/g, " ").trim();
  const [first] = matchRanges(plain, term);
  if (!first) return plain.slice(0, radius * 2);
  const a = Math.max(0, first[0] - radius);
  const b = Math.min(plain.length, first[1] + radius);
  return `${a > 0 ? "…" : ""}${plain.slice(a, b)}${b < plain.length ? "…" : ""}`;
}

