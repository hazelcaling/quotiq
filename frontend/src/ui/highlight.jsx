// Search-term highlighting shared by every list and search result.
// - Case-insensitive, partial (substring) matches, every occurrence.
// - Plain strings render as React nodes (no HTML injection).
// - Rich text (QuotIQ markers) is rendered to preview HTML first and the
//   highlight is applied to its text nodes only, so formatting is preserved
//   and matches may span styled runs (e.g. "Boiler, Manu" across bold/plain).
import { useLayoutEffect, useRef } from "react";
import { markersToPreviewHtml, stripMarkers, displayLeadBold } from "./richText";
import { normTerm, matchRanges, hasMatch, highlightHtml } from "./highlightText";
import { docTagHtml, inlineHtml, richLineFor } from "./docRender";

/** Plain text with matches wrapped in <mark class="qx-hl">. */
export function Hl({ text, term }) {
  const s = text == null ? "" : String(text);
  const ranges = matchRanges(s, term);
  if (!ranges.length) return s;
  const parts = [];
  let last = 0;
  ranges.forEach(([a, b], k) => {
    if (a > last) parts.push(s.slice(last, a));
    parts.push(<mark className="qx-hl" key={k}>{s.slice(a, b)}</mark>);
    last = b;
  });
  if (last < s.length) parts.push(s.slice(last));
  return <>{parts}</>;
}

/** Rich (marker) text rendered read-only with highlights. */
export function RichHl({ value, term, className = "", clampText }) {
  if (clampText) {
    // compact single-paragraph preview for narrow cells / result lists
    const plain = stripMarkers(String(value || "")).replace(/##/g, "").replace(/\s*\n\s*/g, " ").trim();
    return <div className={className}><Hl text={plain} term={term} /></div>;
  }
  return (
    <div
      className={`rt-preview ${className}`}
      dangerouslySetInnerHTML={{ __html: highlightHtml(markersToPreviewHtml(value), term) }}
    />
  );
}

/**
 * Textarea that keeps working as a normal editable field but paints search
 * highlights behind its text (mirror backdrop). Used where results are editable.
 */
const MIRROR_PROPS = [
  "fontFamily", "fontSize", "fontWeight", "fontStyle", "lineHeight", "letterSpacing",
  "paddingTop", "paddingRight", "paddingBottom", "paddingLeft",
  "borderTopWidth", "borderRightWidth", "borderBottomWidth", "borderLeftWidth",
  "borderRadius", "textAlign", "tabSize",
];

export function HlTextarea({ term, value, className = "", onScroll, ...rest }) {
  const backRef = useRef(null);
  const taRef = useRef(null);
  const active = !!normTerm(term) && hasMatch(value, term);
  useLayoutEffect(() => {
    const back = backRef.current;
    const ta = taRef.current;
    if (!back || !ta) return;
    const cs = window.getComputedStyle(ta);
    MIRROR_PROPS.forEach((k) => { back.style[k] = cs[k]; });
    back.style.borderStyle = "solid";
    back.style.borderColor = "transparent";
    back.style.backgroundColor = cs.backgroundColor === "rgba(0, 0, 0, 0)" ? "#fff" : cs.backgroundColor;
    back.scrollTop = ta.scrollTop;
  });
  return (
    <div className={`qx-hl-ta ${active ? "is-active" : ""} ${className}`}>
      {active && (
        <div className="qx-hl-ta-back" aria-hidden="true" ref={backRef}>
          <Hl text={String(value || "") + "\n"} term={term} />
        </div>
      )}
      <textarea
        ref={taRef}
        value={value}
        onScroll={(e) => {
          if (backRef.current) backRef.current.scrollTop = e.currentTarget.scrollTop;
          onScroll?.(e);
        }}
        {...rest}
      />
    </div>
  );
}

/** One styled line of rich text (no raw markers), centred on the first match. */
export function RichLine({ value, term, className = "" }) {
  const html = highlightHtml(`<span>${inlineHtml(richLineFor(displayLeadBold(value), term))}</span>`, term);
  return <span className={`qx-rich-line ${className}`} dangerouslySetInnerHTML={{ __html: html }} />;
}

/** A tag rendered exactly as it prints (bold, colors, auto rules), with highlights. */
export function RichTag({ value, term, className = "" }) {
  const html = highlightHtml(docTagHtml(value), term);
  return <span className={`qx-rich-tag ${className}`} dangerouslySetInnerHTML={{ __html: html }} />;
}
