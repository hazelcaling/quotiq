// Rich text <-> marker conversion for QuotIQ.
//
// Stored format (backward compatible with existing data and the PDF code):
//   !!Header line!!            whole-line header (description only)
//   **bold**   //italic//      bold / italic
//   [hl]..[/hl]                yellow highlight (existing)
//   [hl-red]..[/hl-red]        red highlight (new)
//   [hl-green]..[/hl-green]    green highlight (new)
//   [red] [green] [blue] [black] [white] ..[/x]   font colors
//   [u]..[/u]                  underline (quote notes only, never printed)
//   [text](https://url)        link (quote notes only)
//   "• text"                   bullet level 1; each extra level adds two leading spaces
//                              ("  • text" = level 2, "    • text" = level 3).
//                              Legacy "- text" lines are read as level-1 bullets.
// Markers nest in a fixed order: highlight > color > bold > italic, e.g.
//   [hl][white]**//text//**[/white][/hl]
// Combinations (bold+italic+color+highlight) are all stored and parsed together.
//   [hl-off]..[/hl-off]        explicit “no highlight” (overrides auto yellow on B-1 tags)
//   [lead-off]                 user opted out of auto-bold on the opening phrase

export const HIGHLIGHTS = {
  yellow: { marker: "hl", css: "#ffe56a", pdf: [255, 255, 0], label: "Yellow" },
  red: { marker: "hl-red", css: "#fca5a5", pdf: [255, 150, 150], label: "Red" },
  green: { marker: "hl-green", css: "#86efac", pdf: [150, 235, 170], label: "Green" },
};

/** Explicit “no highlight”. Used to turn off the automatic yellow on B-1-style tags. */
export const HL_OFF = "off";
export const HL_OFF_MARKER = "hl-off";

export const COLORS = {
  black: { css: "#000000", pdf: [0, 0, 0], label: "Black" },
  red: { css: "#c80000", pdf: [200, 0, 0], label: "Red" },
  green: { css: "#15803d", pdf: [21, 128, 61], label: "Green" },
  white: { css: "#ffffff", pdf: [255, 255, 255], label: "White" },
  blue: { css: "#325aa5", pdf: [29, 78, 216], label: "Blue" }, // legacy, kept for old data
};

export const BULLET_GLYPHS = ["•", "–", "·"];
export const MAX_BULLET_LEVEL = 3;

const COLOR_NAMES = Object.keys(COLORS);
const HL_MARKERS = Object.values(HIGHLIGHTS).map((h) => h.marker);

// Regex fragments used by strip helpers elsewhere.
export const MARKER_TAG_RE = /\[\/?(?:hl(?:-red|-green|-off)?|lead-off|red|blue|green|black|white|u)\]/g;

export function stripMarkers(text) {
  return String(text || "")
    .replace(/!!/g, "")
    .replace(/\*\*/g, "")
    .replace(/(^|[^:])\/\//g, "$1")
    .replace(MARKER_TAG_RE, "")
    .replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, "$1");
}

/** Plain one-paragraph text for compact previews (table cell, details). */
export function plainPreview(text) {
  return String(text || "")
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((l) => stripMarkers(l).replace(/^\s*[•–·-]\s*/, "").trim())
    .filter(Boolean)
    .join(" ")
    .replace(/##/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

// ---------------------------------------------------------------------------
// Marker string -> styled runs (stack based, supports nesting)
// ---------------------------------------------------------------------------
const TAG_TOKENS = [
  ...HL_MARKERS.flatMap((m) => [`[${m}]`, `[/${m}]`]),
  `[${HL_OFF_MARKER}]`, `[/${HL_OFF_MARKER}]`,
  "[lead-off]", "[/lead-off]",
  ...COLOR_NAMES.flatMap((c) => [`[${c}]`, `[/${c}]`]),
  "[u]", "[/u]",
].sort((a, b) => b.length - a.length);

/**
 * Parse an inline marker string into runs:
 *   [{ text, bold, italic, underline, color, highlight, explicit }]
 * color / highlight hold the palette key (e.g. "red") or null.
 * Unmatched markers are dropped (same as the original PDF tokenizer).
 */
export function parseInline(input) {
  const text = String(input || "");
  const runs = [];
  const st = { bold: false, italic: false, underline: false, color: [], highlight: [] };
  let buf = "";
  const flush = () => {
    if (!buf) return;
    runs.push({
      text: buf,
      bold: st.bold,
      italic: st.italic,
      underline: st.underline,
      color: st.color.length ? st.color[st.color.length - 1] : null,
      highlight: st.highlight.length ? st.highlight[st.highlight.length - 1] : null,
      explicit: st.bold || st.italic || st.underline || st.color.length > 0 || st.highlight.length > 0,
    });
    buf = "";
  };
  let i = 0;
  while (i < text.length) {
    // toggles
    if (text.startsWith("**", i)) {
      if (st.bold || text.indexOf("**", i + 2) !== -1) {
        flush(); st.bold = !st.bold; i += 2; continue;
      }
      i += 2; continue; // unmatched -> dropped
    }
    if (text.startsWith("//", i) && text[i - 1] !== ":") {
      let next = text.indexOf("//", i + 2);
      while (next !== -1 && text[next - 1] === ":") next = text.indexOf("//", next + 2);
      if (st.italic || next !== -1) {
        flush(); st.italic = !st.italic; i += 2; continue;
      }
      i += 2; continue;
    }
    if (text[i] === "[") {
      const tok = TAG_TOKENS.find((t) => text.startsWith(t, i));
      if (tok) {
        const closing = tok[1] === "/";
        const name = tok.slice(closing ? 2 : 1, -1);
        if (!closing && text.indexOf(`[/${name}]`, i + tok.length) === -1) { i += tok.length; continue; }
        flush();
        if (name === "u") st.underline = !closing;
        else if (name === HL_OFF_MARKER || HL_MARKERS.includes(name)) {
          const key = name === HL_OFF_MARKER ? HL_OFF : Object.keys(HIGHLIGHTS).find((k) => HIGHLIGHTS[k].marker === name);
          if (closing) { const at = st.highlight.lastIndexOf(key); if (at > -1) st.highlight.splice(at, 1); }
          else st.highlight.push(key);
        } else {
          if (closing) { const at = st.color.lastIndexOf(name); if (at > -1) st.color.splice(at, 1); }
          else st.color.push(name);
        }
        i += tok.length;
        continue;
      }
    }
    buf += text[i];
    i += 1;
  }
  flush();
  return runs.filter((r) => r.text);
}

// ---------------------------------------------------------------------------
// Line model
// ---------------------------------------------------------------------------
export function parseLine(line) {
  const raw = String(line ?? "");
  const header = raw.match(/^\s*!!([\s\S]*?)!!\s*$/);
  if (header) return { type: "header", content: header[1] };
  const bullet = raw.match(/^(\s*)[•–·-]\s*([\s\S]*)$/);
  if (bullet) {
    const level = Math.min(MAX_BULLET_LEVEL, Math.floor(bullet[1].replace(/\t/g, "  ").length / 2) + 1);
    return { type: "bullet", level, content: bullet[2] };
  }
  return { type: "text", content: raw };
}

export function bulletPrefix(level) {
  const lv = Math.max(1, Math.min(MAX_BULLET_LEVEL, level || 1));
  return `${"  ".repeat(lv - 1)}• `;
}

// ---------------------------------------------------------------------------
// Markers -> editor HTML
// ---------------------------------------------------------------------------
const esc = (s) => String(s || "")
  .replace(/&/g, "&amp;")
  .replace(/</g, "&lt;")
  .replace(/>/g, "&gt;")
  .replace(/"/g, "&quot;");

export function runsToHtml(runs) {
  return runs.map((r) => {
    let html = esc(r.text);
    html = html.replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, (_, t, u) => `<a href="${u}" target="_blank" rel="noopener noreferrer">${t}</a>`);
    if (r.italic) html = `<i>${html}</i>`;
    if (r.bold) html = `<b>${html}</b>`;
    if (r.underline) html = `<u>${html}</u>`;
    const style = [];
    if (r.color && COLORS[r.color]) style.push(`color: ${COLORS[r.color].css}`);
    if (r.highlight === HL_OFF) style.push("background-color: transparent");
    else if (r.highlight && HIGHLIGHTS[r.highlight]) style.push(`background-color: ${HIGHLIGHTS[r.highlight].css}`);
    if (style.length) html = `<span style="${style.join("; ")}">${html}</span>`;
    return html;
  }).join("");
}

export function markersToEditorHtml(value) {
  const lines = String(value || "").replace(/\r\n/g, "\n").split("\n");
  return lines.map((line) => {
    const l = parseLine(line);
    const inner = runsToHtml(parseInline(l.content)) || "<br>";
    if (l.type === "header") return `<div class="rt-header">${inner}</div>`;
    if (l.type === "bullet") return `<div class="rt-bullet" data-level="${l.level}">${inner}</div>`;
    return `<div>${inner}</div>`;
  }).join("");
}

// ---------------------------------------------------------------------------
// Editor DOM -> markers
// ---------------------------------------------------------------------------
function parseRgb(value) {
  const v = String(value || "").trim().toLowerCase();
  if (!v || v === "transparent" || v === "inherit" || v === "initial" || v === "none") return null;
  let m = v.match(/^#([0-9a-f]{3})$/);
  if (m) return m[1].split("").map((h) => parseInt(h + h, 16));
  m = v.match(/^#([0-9a-f]{6})$/);
  if (m) return [0, 2, 4].map((o) => parseInt(m[1].slice(o, o + 2), 16));
  m = v.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([\d.]+))?\s*\)$/);
  if (m) {
    if (m[4] !== undefined && Number(m[4]) === 0) return null;
    return [Number(m[1]), Number(m[2]), Number(m[3])];
  }
  const named = { yellow: [255, 255, 0], red: [255, 0, 0], green: [0, 128, 0], white: [255, 255, 255], black: [0, 0, 0], blue: [0, 0, 255] };
  return named[v] || null;
}

const dist = (a, b) => Math.sqrt((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2);

function nearest(rgb, table, extra = {}) {
  if (!rgb) return null;
  let best = null;
  let bestD = Infinity;
  const candidates = [];
  Object.entries(table).forEach(([k, v]) => {
    candidates.push([k, parseRgb(v.css)]);
    if (v.pdf) candidates.push([k, v.pdf]);
  });
  Object.entries(extra).forEach(([k, list]) => list.forEach((c) => candidates.push([k, c])));
  candidates.forEach(([k, c]) => {
    const d = dist(rgb, c);
    if (d < bestD) { bestD = d; best = k; }
  });
  return bestD <= 120 ? best : null;
}

function isTransparentBg(value) {
  const v = String(value || "").trim().toLowerCase();
  if (v === "transparent" || v === "none") return true;
  const m = v.match(/^rgba?\(\s*\d+\s*,\s*\d+\s*,\s*\d+(?:\s*,\s*([\d.]+))?\s*\)$/);
  return !!(m && m[1] !== undefined && Number(m[1]) === 0);
}

/** Tag lines like “B-1” or “ET-12” get an automatic yellow highlight unless overridden. */
export function isAutoTagLine(plain) {
  const p = String(plain || "").trim();
  if (!p || /^Option\b/i.test(p) || /^Budgetary\b/i.test(p)) return false;
  return /^[A-Za-z]+-\d/.test(p);
}

function colorKey(value) {
  return nearest(parseRgb(value), COLORS, { red: [[204, 0, 0], [220, 38, 38]], blue: [[29, 78, 216]], black: [[17, 17, 17], [17, 24, 39]] });
}

function highlightKey(value) {
  return nearest(parseRgb(value), HIGHLIGHTS, { yellow: [[255, 243, 163], [254, 240, 138]] });
}

function inlineStyleFor(node, root) {
  // nearest explicit definition wins
  const s = { bold: undefined, italic: undefined, underline: undefined, color: undefined, highlight: undefined, href: undefined };
  let el = node.nodeType === 1 ? node : node.parentNode;
  while (el && el !== root && el.nodeType === 1) {
    const tag = el.tagName.toLowerCase();
    const st = el.style || {};
    if (s.bold === undefined) {
      const fw = st.fontWeight;
      if (fw) s.bold = fw === "bold" || fw === "bolder" || Number(fw) >= 600;
      else if (tag === "b" || tag === "strong") s.bold = true;
    }
    if (s.italic === undefined) {
      if (st.fontStyle) s.italic = st.fontStyle === "italic" || st.fontStyle === "oblique";
      else if (tag === "i" || tag === "em") s.italic = true;
    }
    if (s.underline === undefined) {
      const td = st.textDecoration || st.textDecorationLine || "";
      if (td) s.underline = td.includes("underline");
      else if (tag === "u") s.underline = true;
    }
    if (s.color === undefined) {
      if (st.color) s.color = colorKey(st.color);
      else if (tag === "font" && el.getAttribute("color")) s.color = colorKey(el.getAttribute("color"));
    }
    if (s.highlight === undefined) {
      const bg = st.backgroundColor || st.background;
      if (bg) s.highlight = isTransparentBg(bg) ? HL_OFF : highlightKey(bg);
      else if (tag === "mark") s.highlight = "yellow";
    }
    if (s.href === undefined && tag === "a" && el.getAttribute("href")) s.href = el.getAttribute("href");
    el = el.parentNode;
  }
  return {
    bold: !!s.bold,
    italic: !!s.italic,
    underline: !!s.underline,
    color: s.color || null,
    highlight: s.highlight || null,
    href: s.href || null,
  };
}

function runsToMarkers(runs, { allowUnderline = false, allowLinks = false } = {}) {
  // merge adjacent runs with identical styles
  const merged = [];
  runs.forEach((r) => {
    const last = merged[merged.length - 1];
    const same = last && last.bold === r.bold && last.italic === r.italic && last.underline === r.underline
      && last.color === r.color && last.highlight === r.highlight && last.href === r.href;
    if (same) last.text += r.text;
    else merged.push({ ...r });
  });
  return merged.map((r) => {
    let t = r.text;
    if (!t) return "";
    // keep surrounding whitespace outside of markers so PDF word wrapping is stable
    const lead = t.match(/^\s*/)[0];
    const trail = t.slice(lead.length).match(/\s*$/)[0];
    let core = t.slice(lead.length, t.length - trail.length);
    if (!core) return t;
    if (allowLinks && r.href) core = `[${core}](${r.href})`;
    if (r.italic) core = `//${core}//`;
    if (r.bold) core = `**${core}**`;
    if (allowUnderline && r.underline) core = `[u]${core}[/u]`;
    if (r.color) core = `[${r.color}]${core}[/${r.color}]`;
    if (r.highlight === HL_OFF) core = `[${HL_OFF_MARKER}]${core}[/${HL_OFF_MARKER}]`;
    else if (r.highlight && HIGHLIGHTS[r.highlight]) core = `[${HIGHLIGHTS[r.highlight].marker}]${core}[/${HIGHLIGHTS[r.highlight].marker}]`;
    return lead + core + trail;
  }).join("");
}

function collectRuns(container, root, out) {
  container.childNodes.forEach((node) => {
    if (node.nodeType === 3) {
      const text = (node.textContent || "").replace(/\u00a0/g, " ").replace(/\u200b/g, "");
      if (text) out.push({ text, ...inlineStyleFor(node, root) });
    } else if (node.nodeType === 1) {
      const tag = node.tagName.toLowerCase();
      if (tag === "br") out.push({ text: "\n", br: true });
      else if (tag === "div" || tag === "p" || tag === "li") {
        out.push({ text: "\n", br: true });
        collectRuns(node, root, out);
      } else collectRuns(node, root, out);
    }
  });
}

function lineInfo(div) {
  if (!div || div.nodeType !== 1) return { type: "text" };
  if (div.classList.contains("rt-header")) return { type: "header" };
  if (div.classList.contains("rt-bullet")) return { type: "bullet", level: Number(div.dataset.level || 1) };
  return { type: "text" };
}

/** Serialize an editor root (live element or HTML string) to markers. */
export function editorToMarkers(rootOrHtml, opts = {}) {
  let root = rootOrHtml;
  if (typeof rootOrHtml === "string" || !rootOrHtml) {
    const doc = new DOMParser().parseFromString(`<div>${rootOrHtml || ""}</div>`, "text/html");
    root = doc.body.firstChild;
  }
  // Group top-level nodes into lines; each top-level DIV is one line.
  const lines = [];
  let pending = [];
  const flushPending = () => {
    if (!pending.length) return;
    const runs = [];
    pending.forEach((n) => {
      if (n.nodeType === 3) {
        const text = (n.textContent || "").replace(/\u00a0/g, " ").replace(/\u200b/g, "");
        if (text) runs.push({ text, ...inlineStyleFor(n, root) });
      } else if (n.nodeType === 1) {
        const wrap = [];
        collectRuns({ childNodes: [n] }, root, wrap);
        runs.push(...wrap);
      }
    });
    splitRunsIntoLines(runs).forEach((r) => lines.push({ info: { type: "text" }, runs: r }));
    pending = [];
  };
  Array.from(root.childNodes).forEach((node) => {
    if (node.nodeType === 1 && node.tagName === "BR") {
      if (pending.length) flushPending(); else lines.push({ info: { type: "text" }, runs: [] });
      return;
    }
    if (node.nodeType === 1 && (node.tagName === "DIV" || node.tagName === "P")) {
      flushPending();
      const runs = [];
      collectRuns(node, root, runs);
      const parts = splitRunsIntoLines(runs);
      const info = lineInfo(node);
      parts.forEach((r, idx) => lines.push({ info: idx === 0 ? info : { type: "text" }, runs: r }));
      return;
    }
    pending.push(node);
  });
  flushPending();

  const out = lines.map(({ info, runs }) => {
    if (info.type === "header") {
      const plain = runs.map((r) => r.text).join("").replace(/\s+/g, " ").trim();
      return plain ? `!!${plain}!!` : "";
    }
    // a pasted/typed line that already starts with a bullet char stays a bullet
    let body = runsToMarkers(runs, opts);
    if (info.type === "bullet") {
      body = body.replace(/^\s*[•–·]\s*/, "");
      return bulletPrefix(info.level) + body.trimStart();
    }
    return body;
  });
  // trim trailing empty lines
  while (out.length && !out[out.length - 1].trim()) out.pop();
  return out.join("\n");
}

function splitRunsIntoLines(runs) {
  const lines = [[]];
  runs.forEach((r) => {
    if (r.br) {
      // a <br> that is the very last child of a line div is only a placeholder
      lines.push([]);
      return;
    }
    const parts = r.text.split("\n");
    parts.forEach((p, i) => {
      if (i > 0) lines.push([]);
      if (p) lines[lines.length - 1].push({ ...r, text: p });
    });
  });
  // collapse the leading "\n" emitted for nested block wrappers and placeholder <br>s
  while (lines.length > 1 && lines[0].length === 0) lines.shift();
  while (lines.length > 1 && lines[lines.length - 1].length === 0) lines.pop();
  return lines;
}

// ---------------------------------------------------------------------------
// Read-only HTML preview (details panel, active quote notes)
// ---------------------------------------------------------------------------
export function markersToPreviewHtml(value) {
  const lines = String(value || "").replace(/\r\n/g, "\n").split("\n");
  return lines.map((line) => {
    const l = parseLine(line);
    const inner = runsToHtml(parseInline(l.content.replace(/##/g, "")));
    if (l.type === "header") return `<div class="rt-header">${inner}</div>`;
    if (l.type === "bullet") return `<div class="rt-bullet" data-level="${l.level}">${inner}</div>`;
    return inner ? `<div>${inner}</div>` : `<div class="rt-blank"></div>`;
  }).join("");
}

/** Normalise pasted text: plain, no styles, unify line breaks and spaces. */
export function cleanPastedText(text) {
  return String(text || "")
    .replace(/\r\n?/g, "\n")
    .replace(/[\u00a0\u2007\u202f]/g, " ")
    .replace(/[\u200b-\u200d\ufeff]/g, "")
    .replace(/\t/g, " ");
}

// ---------------------------------------------------------------------------
// Auto-bold of the opening phrase (stored as real **bold**, not a render rule)
// The phrase runs from the start of the first paragraph to the first comma or
// period that is not inside a number (12.5, 1,000, $100.50, R12.5).
// [lead-off] at the start means the user changed that bold and we must not
// re-apply it.
// ---------------------------------------------------------------------------
export const LEAD_OFF_MARKER = "lead-off";

export function takeLeadOff(value) {
  const src = String(value || "");
  const m = src.match(/^(\s*)\[lead-off\]/);
  if (!m) return { off: false, text: src };
  return { off: true, text: m[1] + src.slice(m[0].length) };
}

export function stampLeadOff(value) {
  const { text } = takeLeadOff(value);
  if (!String(text).trim()) return text;
  return `[lead-off]${text}`;
}

/** Index of the first comma/period that is not between two digits, or -1. */
export function findLeadEnd(plain) {
  const s = String(plain || "");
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

function firstFlowLine(value) {
  const lines = String(value || "").replace(/\r\n/g, "\n").split("\n");
  let i = 0;
  while (i < lines.length && !lines[i].trim()) i += 1;
  if (i >= lines.length) return null;
  if (parseLine(lines[i]).type !== "text") return null;
  return { index: i, lines, raw: lines[i] };
}

function leadCharCount(raw) {
  const plain = stripMarkers(raw);
  const end = findLeadEnd(plain);
  if (end < 0) return 0;
  if (!plain.slice(0, end + 1).trim()) return 0;
  return end + 1;
}

function splitRunsAt(runs, charCount) {
  const before = [];
  const after = [];
  let n = 0;
  runs.forEach((r) => {
    const len = r.text.length;
    if (n >= charCount) after.push({ ...r });
    else if (n + len <= charCount) before.push({ ...r });
    else {
      const cut = charCount - n;
      before.push({ ...r, text: r.text.slice(0, cut) });
      after.push({ ...r, text: r.text.slice(cut) });
    }
    n += len;
  });
  return { before, after };
}

function leadRuns(value) {
  const { text } = takeLeadOff(value);
  const flow = firstFlowLine(text);
  if (!flow) return null;
  const count = leadCharCount(flow.raw);
  if (!count) return null;
  const { before } = splitRunsAt(parseInline(flow.raw), count);
  return { flow, count, before };
}

/** "off" | "all" | "partial" | "none" */
export function leadBoldState(value) {
  if (takeLeadOff(value).off) return "off";
  const lead = leadRuns(value);
  if (!lead) return "none";
  const meaningful = lead.before.filter((r) => /\S/.test(r.text));
  if (!meaningful.length) return "none";
  const any = meaningful.some((r) => r.bold);
  const all = meaningful.every((r) => r.bold);
  if (all) return "all";
  if (any) return "partial";
  return "none";
}

/** Wrap the opening phrase in real bold markers. No-op if opted out or already bold. */
export function applyLeadBold(value) {
  const { off, text } = takeLeadOff(value);
  if (off) return value;
  const lead = leadRuns(text);
  if (!lead) return text;
  const meaningful = lead.before.filter((r) => /\S/.test(r.text));
  if (!meaningful.length || meaningful.some((r) => r.bold)) return text;
  const { before, after } = splitRunsAt(parseInline(lead.flow.raw), lead.count);
  const bolded = before.map((r) => (/\S/.test(r.text) ? { ...r, bold: true } : r));
  const lines = lead.flow.lines.slice();
  lines[lead.flow.index] = runsToMarkers([...bolded, ...after]);
  return lines.join("\n");
}

/**
 * Display-time auto-bold of the opening phrase. Same rules as opening the
 * editor: apply only when there is no [lead-off] flag and the lead phrase
 * has no explicit bold. Does not change stored data, so the table, Document
 * view, PDF, and lists stay in sync with the editor.
 */
export function displayLeadBold(value) {
  return applyLeadBold(value || "");
}

/**
 * Keep stored auto-bold in sync with typing, paste, product fill, and open.
 * reason: "open" | "input" | "paste" | "product"
 */
export function reconcileLeadBold(value, previous, reason = "input") {
  const current = String(value || "");
  if (!current.trim()) return current;
  const incomingOff = takeLeadOff(current).off;
  const prevOff = takeLeadOff(previous || "").off;
  const curState = leadBoldState(current);

  if (reason === "open" || reason === "product") {
    if (incomingOff) return current;
    if (curState === "none") return applyLeadBold(current);
    return current;
  }
  if (reason === "paste") {
    if (incomingOff) return current;
    if (curState === "none") return applyLeadBold(current);
    if (curState === "partial") return stampLeadOff(current);
    return current;
  }
  // typing / toolbar
  if (prevOff) return stampLeadOff(current);
  const prevState = leadBoldState(previous);
  if (prevState === "all" && curState !== "all") return stampLeadOff(current);
  if (curState === "partial") return stampLeadOff(current);
  if (curState === "none") return applyLeadBold(current);
  return current;
}
