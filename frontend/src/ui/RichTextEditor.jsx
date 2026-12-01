import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  COLORS,
  HIGHLIGHTS,
  MAX_BULLET_LEVEL,
  cleanPastedText,
  editorToMarkers,
  markersToEditorHtml,
  isAutoTagLine,
  reconcileLeadBold,
  takeLeadOff,
} from "./richText";
import {
  IconBold,
  IconClearFormat,
  IconHighlighter,
  IconItalic,
  IconLink,
  IconList,
  IconUnbold,
  IconUnderline,
  IconUnhighlight,
} from "./icons";

const FONT_COLORS = ["black", "red", "green", "white"];
const HL_COLORS = ["yellow", "red", "green"];

function isTransparentBg(value) {
  const v = String(value || "").trim().toLowerCase();
  if (v === "transparent" || v === "none") return true;
  const m = v.match(/^rgba?\(\s*\d+\s*,\s*\d+\s*,\s*\d+(?:\s*,\s*([\d.]+))?\s*\)$/);
  return !!(m && m[1] !== undefined && Number(m[1]) === 0);
}

/** True if the line has a user-applied highlight or an explicit unhighlight. */
function hasExplicitHighlight(div) {
  const nodes = [div, ...div.querySelectorAll("[style], mark")];
  return nodes.some((n) => {
    if (n.tagName === "MARK") return true;
    const bg = (n.style && (n.style.backgroundColor || n.style.background)) || "";
    if (!bg) return false;
    return isTransparentBg(bg) || bg !== "inherit";
  });
}

function syncTagAutoHl(el) {
  if (!el) return;
  Array.from(el.children).forEach((div) => {
    if (!div || div.nodeType !== 1) return;
    const explicit = hasExplicitHighlight(div);
    div.classList.toggle("rt-auto-hl", isAutoTagLine(div.textContent) && !explicit);
  });
}

// ---------- selection helpers (character offsets over text nodes) ----------
function textNodes(root) {
  const out = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let n = walker.nextNode();
  while (n) { out.push(n); n = walker.nextNode(); }
  return out;
}
// Two position modes:
// - "line": the editor is normalised (one <div> per line). Positions count each
//   line break as one character, so an empty line keeps its own caret position
//   (plain character offsets would collapse it onto the end of the line above).
// - "char": legacy flat character offsets, used while lines are not normalised yet.
function isLineMode(root) {
  return root.childNodes.length > 0 && Array.from(root.childNodes).every((k) => k.nodeType === 1 && k.tagName === "DIV");
}
function saveSelection(root, forceChar = false) {
  const sel = window.getSelection();
  if (!sel || !sel.rangeCount) return null;
  const range = sel.getRangeAt(0);
  if (!root.contains(range.startContainer)) return null;
  if (!forceChar && isLineMode(root)) {
    const lines = Array.from(root.children);
    const pos = (container, offset) => {
      let idx;
      let inLine;
      if (container === root) {
        idx = Math.min(offset, lines.length - 1);
        inLine = offset >= lines.length ? lines[idx].textContent.length : 0;
      } else {
        let n = container;
        while (n && n.parentNode !== root) n = n.parentNode;
        idx = Math.max(0, lines.indexOf(n));
        const r = document.createRange();
        r.selectNodeContents(lines[idx]);
        r.setEnd(container, offset);
        inLine = r.toString().length;
      }
      let g = 0;
      for (let i = 0; i < idx; i += 1) g += lines[i].textContent.length + 1;
      return g + inLine;
    };
    return { mode: "line", start: pos(range.startContainer, range.startOffset), end: pos(range.endContainer, range.endOffset) };
  }
  const pos = (container, offset) => {
    const r = document.createRange();
    r.selectNodeContents(root);
    r.setEnd(container, offset);
    return r.toString().length;
  };
  return { mode: "char", start: pos(range.startContainer, range.startOffset), end: pos(range.endContainer, range.endOffset) };
}
function locateInLine(line, off) {
  const nodes = textNodes(line);
  let acc = 0;
  for (const n of nodes) {
    const len = n.textContent.length;
    if (off <= acc + len) return [n, off - acc];
    acc += len;
  }
  if (nodes.length) { const last = nodes[nodes.length - 1]; return [last, last.textContent.length]; }
  return [line, 0];
}
function restoreSelection(root, saved) {
  if (!saved) return;
  const range = document.createRange();
  if (saved.mode === "line" && isLineMode(root)) {
    const lines = Array.from(root.children);
    const find = (g) => {
      let acc = 0;
      for (let i = 0; i < lines.length; i += 1) {
        const len = lines[i].textContent.length;
        if (g <= acc + len) return locateInLine(lines[i], g - acc);
        acc += len + 1;
      }
      const last = lines[lines.length - 1];
      return locateInLine(last, last.textContent.length);
    };
    const [sn, so] = find(saved.start);
    const [en, eo] = find(saved.end);
    range.setStart(sn, so);
    range.setEnd(en, eo);
  } else {
    const nodes = textNodes(root);
    let acc = 0;
    let startNode = null; let startOff = 0; let endNode = null; let endOff = 0;
    for (const n of nodes) {
      const len = n.textContent.length;
      if (!startNode && saved.start <= acc + len) { startNode = n; startOff = saved.start - acc; }
      if (!endNode && saved.end <= acc + len) { endNode = n; endOff = saved.end - acc; break; }
      acc += len;
    }
    if (startNode) range.setStart(startNode, startOff); else { range.selectNodeContents(root); range.collapse(false); }
    if (endNode) range.setEnd(endNode, endOff); else if (startNode) range.collapse(true);
  }
  const sel = window.getSelection();
  sel.removeAllRanges();
  sel.addRange(range);
}

/** Make sure every top-level child of root is a <div> line. */
function normalizeLines(root) {
  const kids = Array.from(root.childNodes);
  if (kids.every((k) => k.nodeType === 1 && k.tagName === "DIV")) return false;
  const saved = saveSelection(root);
  let current = null;
  kids.forEach((k) => {
    if (k.nodeType === 1 && (k.tagName === "DIV" || k.tagName === "P")) {
      current = null;
      if (k.tagName === "P") {
        const d = document.createElement("div");
        while (k.firstChild) d.appendChild(k.firstChild);
        root.replaceChild(d, k);
      }
      return;
    }
    if (k.nodeType === 1 && k.tagName === "BR") {
      if (!current) { current = document.createElement("div"); root.insertBefore(current, k); current.appendChild(document.createElement("br")); }
      root.removeChild(k);
      current = null;
      return;
    }
    if (!current) { current = document.createElement("div"); root.insertBefore(current, k); }
    current.appendChild(k);
  });
  restoreSelection(root, saved);
  return true;
}

function selectedLines(root) {
  const sel = window.getSelection();
  if (!sel || !sel.rangeCount) return [];
  const range = sel.getRangeAt(0);
  if (!root.contains(range.commonAncestorContainer) && range.commonAncestorContainer !== root) return [];
  const lineOf = (node) => {
    let n = node;
    while (n && n.parentNode !== root) n = n.parentNode;
    return n && n.nodeType === 1 ? n : null;
  };
  const lines = Array.from(root.children);
  let a = lineOf(range.startContainer);
  let b = lineOf(range.endContainer);
  if (range.startContainer === root) a = lines[Math.min(range.startOffset, lines.length - 1)];
  if (range.endContainer === root) b = lines[Math.max(0, Math.min(range.endOffset - 1, lines.length - 1))];
  if (!a || !b) return [];
  const i = lines.indexOf(a); const j = lines.indexOf(b);
  return lines.slice(Math.min(i, j), Math.max(i, j) + 1);
}

function Popover({ open, onClose, children, label }) {
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => { if (ref.current && !ref.current.parentNode.contains(e.target)) onClose(); };
    const key = (e) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", key);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", key); };
  }, [open, onClose]);
  if (!open) return null;
  return <div ref={ref} className="rt-pop" role="menu" aria-label={label}>{children}</div>;
}

/**
 * Word-like editor that stores QuotIQ markers.
 * variant: "description" (full toolbar), "tag" (compact), "notes" (B I U link bullets)
 */
export default function RichTextEditor({
  value,
  onChange,
  variant = "description",
  placeholder = "",
  ariaLabel,
  headerMax = 40,
  onHeaderApplied,
  minHeight,
  id,
  autoFocus = false,
}) {
  const ref = useRef(null);
  const lastEmitted = useRef(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const [menu, setMenu] = useState("");
  const [note, setNote] = useState("");
  const [lineType, setLineType] = useState("text");
  const [empty, setEmpty] = useState(!value);

  useEffect(() => {
    const el = ref.current;
    if (!autoFocus || !el) return;
    el.focus();
    const sel = window.getSelection();
    const r = document.createRange();
    r.selectNodeContents(el);
    r.collapse(false);
    sel.removeAllRanges();
    sel.addRange(r);
  }, [autoFocus]);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (value === lastEmitted.current) return;
    const next = variant === "description" ? reconcileLeadBold(value || "", lastEmitted.current, "open") : (value || "");
    el.innerHTML = markersToEditorHtml(takeLeadOff(next).text);
    lastEmitted.current = next;
    setEmpty(!String(next).trim());
    if (variant === "tag") syncTagAutoHl(el);
    if (variant === "description" && next !== (value || "")) onChangeRef.current?.(next);
  }, [value, variant]);

  const opts = { allowUnderline: variant === "notes", allowLinks: variant === "notes" };

  function emit(reason = "input") {
    const el = ref.current;
    if (!el) return;
    if (typeof reason !== "string") reason = "input";
    if (variant === "tag") syncTagAutoHl(el);
    let markers = editorToMarkers(el, opts);
    if (variant === "description") {
      const next = reconcileLeadBold(markers, lastEmitted.current, reason);
      if (next !== markers) {
        const saved = saveSelection(el);
        el.innerHTML = markersToEditorHtml(takeLeadOff(next).text);
        if (saved) restoreSelection(el, saved);
        markers = next;
      }
    }
    lastEmitted.current = markers;
    setEmpty(!el.textContent.trim());
    onChange?.(markers);
  }

  function flash(msg) {
    setNote(msg);
    window.clearTimeout(flash.t);
    flash.t = window.setTimeout(() => setNote(""), 4500);
  }

  function focusEditor() {
    const el = ref.current;
    if (!el) return null;
    if (document.activeElement !== el) el.focus();
    document.execCommand("styleWithCSS", false, true);
    document.execCommand("defaultParagraphSeparator", false, "div");
    return el;
  }

  function exec(cmd, val) {
    const el = focusEditor();
    if (!el) return;
    document.execCommand(cmd, false, val);
    emit();
  }

  /** Clear highlight, including the automatic yellow on B-1-style tag lines. */
  function unhighlight() {
    const el = focusEditor();
    if (!el) return;
    document.execCommand("hiliteColor", false, "transparent");
    if (variant === "tag") {
      normalizeLines(el);
      const lines = selectedLines(el);
      const targets = lines.length ? lines : Array.from(el.children);
      targets.forEach((line) => {
        if (!line || !isAutoTagLine(line.textContent)) return;
        const span = document.createElement("span");
        span.style.backgroundColor = "transparent";
        while (line.firstChild) span.appendChild(line.firstChild);
        line.appendChild(span);
      });
    }
    emit();
  }

  function unbold() {
    const el = focusEditor();
    if (!el) return;
    if (!document.queryCommandState("bold")) document.execCommand("bold");
    document.execCommand("bold");
    emit();
  }

  function clearFormatting() {
    const el = focusEditor();
    if (!el) return;
    document.execCommand("removeFormat");
    selectedLines(el).forEach((line) => {
      line.classList.remove("rt-header");
      line.querySelectorAll("[style]").forEach((n) => {
        n.style.removeProperty("background-color");
        n.style.removeProperty("background");
        n.style.removeProperty("color");
        n.style.removeProperty("font-weight");
        n.style.removeProperty("font-style");
      });
    });
    normalizeLines(el);
    emit();
    refreshLineType();
  }

  function setLines(kind, level = 1) {
    const el = focusEditor();
    if (!el) return;
    normalizeLines(el);
    let lines = selectedLines(el);
    if (!lines.length && el.children.length === 0) {
      el.innerHTML = "<div><br></div>";
      lines = [el.firstChild];
    }
    const saved = saveSelection(el);
    if (kind === "header") {
      const tooLong = lines.find((l) => l.textContent.replace(/\s+/g, " ").trim().length > headerMax);
      if (tooLong) {
        flash(`Header max is ${headerMax} characters so it stays on one PDF line. Shorten the line first.`);
        return;
      }
      lines.forEach((l) => {
        l.classList.remove("rt-bullet");
        delete l.dataset.level;
        const plain = l.textContent;
        l.textContent = plain; // headers are plain text
        if (!l.textContent) l.innerHTML = "<br>";
        l.classList.add("rt-header");
      });
      onHeaderApplied?.();
      flash("Header set. Qty set to 0.");
    } else if (kind === "text") {
      lines.forEach((l) => { l.classList.remove("rt-header", "rt-bullet"); delete l.dataset.level; });
    } else if (kind === "bullet") {
      lines.forEach((l) => {
        l.classList.remove("rt-header");
        if (level <= 0) { l.classList.remove("rt-bullet"); delete l.dataset.level; return; }
        l.classList.add("rt-bullet");
        l.dataset.level = String(Math.min(MAX_BULLET_LEVEL, level));
      });
    }
    restoreSelection(el, saved);
    emit();
    refreshLineType();
  }

  function shiftBullet(delta) {
    const el = ref.current;
    normalizeLines(el);
    const lines = selectedLines(el).filter((l) => l.classList.contains("rt-bullet"));
    if (!lines.length) return false;
    lines.forEach((l) => {
      const next = Number(l.dataset.level || 1) + delta;
      if (next < 1) { l.classList.remove("rt-bullet"); delete l.dataset.level; }
      else l.dataset.level = String(Math.min(MAX_BULLET_LEVEL, next));
    });
    emit();
    refreshLineType();
    return true;
  }

  function refreshLineType() {
    const el = ref.current;
    if (!el) return;
    if (variant === "tag") syncTagAutoHl(el);
    const lines = selectedLines(el);
    const first = lines[0];
    if (!first) { setLineType("text"); return; }
    if (first.classList.contains("rt-header")) setLineType("header");
    else if (first.classList.contains("rt-bullet")) setLineType(`bullet${first.dataset.level || 1}`);
    else setLineType("text");
  }

  function insertLink() {
    const el = focusEditor();
    if (!el) return;
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed) { flash("Select the text to link first."); return; }
    const url = window.prompt("Link address (https://…)", "https://");
    if (!url || !/^https?:\/\//i.test(url)) return;
    document.execCommand("createLink", false, url);
    emit();
  }

  function onPaste(e) {
    e.preventDefault();
    const el = focusEditor();
    if (!el) return;
    const text = cleanPastedText(e.clipboardData?.getData("text/plain") || "");
    if (!text) return;
    const sel = window.getSelection();
    const before = saveSelection(el, true);
    document.execCommand("insertText", false, text);
    // Strip any formatting the inserted text picked up from where it landed.
    const after = saveSelection(el, true);
    if (before && after) {
      restoreSelection(el, { mode: "char", start: before.start, end: after.end });
      document.execCommand("removeFormat");
      document.execCommand("hiliteColor", false, "transparent");
      const s2 = saveSelection(el);
      if (s2) restoreSelection(el, { ...s2, start: s2.end });
      else sel.collapseToEnd();
    }
    normalizeLines(el);
    const all = !before || (before.mode === "char" && before.start === 0 && el.textContent.replace(/\s+/g, " ").trim().length === text.replace(/\s+/g, " ").trim().length);
    emit(variant === "description" && all ? "paste" : "input");
  }

  function onKeyDown(e) {
    const el = ref.current;
    if (e.key === "Tab" && variant !== "tag") {
      if (shiftBullet(e.shiftKey ? -1 : 1)) { e.preventDefault(); return; }
    }
    if ((e.metaKey || e.ctrlKey) && !e.altKey) {
      const k = e.key.toLowerCase();
      if (k === "b") { e.preventDefault(); exec("bold"); return; }
      if (k === "i") { e.preventDefault(); exec("italic"); return; }
      if (k === "u" && variant === "notes") { e.preventDefault(); exec("underline"); return; }
    }
    if (e.key === "Enter" && !e.shiftKey) {
      normalizeLines(el);
      const [line] = selectedLines(el);
      if (line && line.classList.contains("rt-bullet") && !line.textContent.trim()) {
        e.preventDefault();
        shiftBullet(-1);
        return;
      }
      if (line && line.classList.contains("rt-header")) {
        window.requestAnimationFrame(() => {
          const [cur] = selectedLines(el);
          if (cur && cur !== line) cur.classList.remove("rt-header");
          emit();
        });
      }
    }
  }

  const tb = (title, onClick, icon, extra = {}) => (
    <button
      type="button"
      className={`rt-btn ${extra.active ? "is-active" : ""}`}
      title={title}
      aria-label={title}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      {...(extra.menu ? { "aria-haspopup": "menu", "aria-expanded": menu === extra.menu } : {})}
    >
      {icon}
    </button>
  );

  const headerLabel = lineType === "header" ? "Header" : "Normal";

  return (
    <div className={`rt rt-${variant}`}>
      {variant !== "tag" && (
        <div className="rt-toolbar" role="toolbar" aria-label={`${ariaLabel || "Text"} formatting`}>
          {variant === "description" && (
            <>
              <div className="rt-group rt-rel">
                <button
                  type="button"
                  className="rt-style-btn"
                  aria-haspopup="menu"
                  aria-expanded={menu === "style"}
                  title="Text style"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => { refreshLineType(); setMenu(menu === "style" ? "" : "style"); }}
                >
                  {headerLabel}
                </button>
                <Popover open={menu === "style"} onClose={() => setMenu("")} label="Text style">
                  <button type="button" role="menuitem" onMouseDown={(e) => e.preventDefault()} onClick={() => { setMenu(""); setLines("text"); }}>Normal</button>
                  <button type="button" role="menuitem" className="rt-pop-header" onMouseDown={(e) => e.preventDefault()} onClick={() => { setMenu(""); setLines("header"); }}>Header</button>
                </Popover>
              </div>
              <span className="rt-sep" />
            </>
          )}
          <div className="rt-group">
            {tb("Bold (Ctrl+B)", () => exec("bold"), <IconBold size={15} />)}
            {tb("Italic (Ctrl+I)", () => exec("italic"), <IconItalic size={15} />)}
            {variant === "notes" && tb("Underline (Ctrl+U)", () => exec("underline"), <IconUnderline size={15} />)}
            {variant === "description" && tb("Unbold", unbold, <IconUnbold size={15} />)}
          </div>
          {variant === "description" && (
            <>
              <span className="rt-sep" />
              <div className="rt-group rt-rel">
                {tb("Highlight", () => setMenu(menu === "hl" ? "" : "hl"), <IconHighlighter size={15} />, { menu: "hl" })}
                <Popover open={menu === "hl"} onClose={() => setMenu("")} label="Highlight color">
                  {HL_COLORS.map((c) => (
                    <button key={c} type="button" role="menuitem" onMouseDown={(e) => e.preventDefault()} onClick={() => { setMenu(""); exec("hiliteColor", HIGHLIGHTS[c].css); }}>
                      <span className="rt-swatch" style={{ background: HIGHLIGHTS[c].css }} /> {HIGHLIGHTS[c].label}
                    </button>
                  ))}
                </Popover>
                {tb("Unhighlight", unhighlight, <IconUnhighlight size={15} />)}
              </div>
              <span className="rt-sep" />
              <div className="rt-group rt-rel">
                {tb("Font color", () => setMenu(menu === "color" ? "" : "color"), <span className="rt-a">A<span className="rt-a-bar" /></span>, { menu: "color" })}
                <Popover open={menu === "color"} onClose={() => setMenu("")} label="Font color">
                  {FONT_COLORS.map((c) => (
                    <button key={c} type="button" role="menuitem" onMouseDown={(e) => e.preventDefault()} onClick={() => { setMenu(""); exec("foreColor", COLORS[c].css); }}>
                      <span className={`rt-swatch ${c === "white" ? "is-white" : ""}`} style={{ background: COLORS[c].css }} /> {COLORS[c].label}
                    </button>
                  ))}
                </Popover>
              </div>
            </>
          )}
          {variant === "notes" && (
            <div className="rt-group">{tb("Link", insertLink, <IconLink size={15} />)}</div>
          )}
          <span className="rt-sep" />
          <div className="rt-group rt-rel">
            {tb("Bullet list (Tab / Shift+Tab to change level)", () => (variant === "notes" ? setLines("bullet", lineType.startsWith("bullet") ? 0 : 1) : setMenu(menu === "bullet" ? "" : "bullet")), <IconList size={15} />, { menu: variant === "notes" ? undefined : "bullet", active: lineType.startsWith("bullet") })}
            {variant !== "notes" && (
              <Popover open={menu === "bullet"} onClose={() => setMenu("")} label="Bullet level">
                {[1, 2, 3].map((lv) => (
                  <button key={lv} type="button" role="menuitem" onMouseDown={(e) => e.preventDefault()} onClick={() => { setMenu(""); setLines("bullet", lv); }}>
                    <span className="rt-bullet-demo" style={{ paddingLeft: (lv - 1) * 12 }}>{["•", "–", "·"][lv - 1]}</span> Level {lv}
                  </button>
                ))}
                <button type="button" role="menuitem" onMouseDown={(e) => e.preventDefault()} onClick={() => { setMenu(""); setLines("bullet", 0); }}>No bullet</button>
              </Popover>
            )}
          </div>
          <span className="rt-sep" />
          <div className="rt-group">
            {tb("Clear formatting", clearFormatting, <IconClearFormat size={15} />)}
          </div>
        </div>
      )}
      {variant === "tag" && (
        <div className="rt-mini" role="toolbar" aria-label="Tag formatting">
          {tb("Highlight", () => exec("hiliteColor", HIGHLIGHTS.yellow.css), <IconHighlighter size={13} />)}
          {tb("Unhighlight", unhighlight, <IconUnhighlight size={13} />)}
          <span className="rt-rel">
            {tb("Font color", () => setMenu(menu === "color" ? "" : "color"), <span className="rt-a rt-a-sm">A<span className="rt-a-bar" /></span>, { menu: "color" })}
            <Popover open={menu === "color"} onClose={() => setMenu("")} label="Tag font color">
              {FONT_COLORS.map((c) => (
                <button key={c} type="button" role="menuitem" onMouseDown={(e) => e.preventDefault()} onClick={() => { setMenu(""); exec("foreColor", COLORS[c].css); }}>
                  <span className={`rt-swatch ${c === "white" ? "is-white" : ""}`} style={{ background: COLORS[c].css }} /> {COLORS[c].label}
                </button>
              ))}
            </Popover>
          </span>
          {tb("Bold", () => exec("bold"), <IconBold size={13} />)}
          {tb("Clear formatting", clearFormatting, <IconClearFormat size={13} />)}
        </div>
      )}
      <div
        id={id}
        ref={ref}
        className={`rt-area ${empty ? "is-empty" : ""}`}
        style={minHeight ? { minHeight } : undefined}
        contentEditable
        suppressContentEditableWarning
        role="textbox"
        aria-multiline="true"
        aria-label={ariaLabel}
        data-placeholder={placeholder}
        spellCheck
        onInput={() => emit("input")}
        onPaste={onPaste}
        onKeyDown={onKeyDown}
        onKeyUp={refreshLineType}
        onMouseUp={refreshLineType}
        onFocus={() => { document.execCommand("defaultParagraphSeparator", false, "div"); if (ref.current && !ref.current.firstChild) ref.current.innerHTML = "<div><br></div>"; }}
        onDrop={(e) => {
          // dropped text is treated like a paste: plain text only
          const text = e.dataTransfer?.getData("text/plain");
          if (text) { e.preventDefault(); const fresh = !ref.current?.textContent?.trim(); focusEditor(); document.execCommand("insertText", false, cleanPastedText(text)); emit(fresh ? "paste" : "input"); }
        }}
      />
      {note && <div className="rt-note" role="status">{note}</div>}
    </div>
  );
}
