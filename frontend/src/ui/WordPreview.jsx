import { docDescriptionHtml, docTagHtml } from "./docRender";

function money(value) {
  const n = Number(value || 0);
  if (n === 0) return "";
  return n.toLocaleString("en-US", { style: "currency", currency: "USD" });
}

/** One quote line as it prints: TAG | QTY | DESCRIPTION | NET EACH | EXT. TOTAL. */
export function WordLineRow({ item, onClick }) {
  const qty = Number(item.qty) > 0 ? String(item.qty) : "";
  const net = item.included ? "Included" : money(item.sell_price);
  const ext = item.included ? "Included" : money(item.total_price);
  const tagHtml = docTagHtml(item.tag);
  const descHtml = docDescriptionHtml(item.description);
  return (
    <tr className={`wd-row ${onClick ? "is-clickable" : ""}`} onClick={onClick ? () => onClick(item) : undefined} title={onClick ? "Click to edit" : undefined}>
      <td className="wd-c-tag" dangerouslySetInnerHTML={{ __html: tagHtml || "" }} />
      <td className="wd-c-qty">{qty}</td>
      <td className="wd-c-desc">
        {descHtml
          ? <div dangerouslySetInnerHTML={{ __html: descHtml }} />
          : <span className="wd-placeholder">Description will appear here.</span>}
      </td>
      <td className="wd-c-num">{net}</td>
      <td className="wd-c-num wd-strong">{ext}</td>
    </tr>
  );
}

/** A Word-like page (white sheet on a gray canvas) with the quote line table. */
export default function WordPreview({ items = [], title, caption, footer, className = "", maxHeight, onRowClick }) {
  return (
    <div className={`wd-canvas ${className}`} style={maxHeight ? { maxHeight } : undefined}>
      <div className="wd-page" role="document" aria-label={title || "Document preview"}>
        {caption && <div className="wd-caption">{caption}</div>}
        <table className="wd-table">
          <thead>
            <tr><th className="wd-c-tag">TAG</th><th className="wd-c-qty">QTY</th><th>DESCRIPTION</th><th className="wd-c-num">NET EACH</th><th className="wd-c-num">EXT. TOTAL</th></tr>
          </thead>
          <tbody>
            {items.length
              ? items.map((it, i) => <WordLineRow key={it.id ?? i} item={it} onClick={onRowClick} />)
              : <tr><td colSpan={5} className="wd-placeholder wd-empty">No line items yet.</td></tr>}
          </tbody>
        </table>
        {footer}
      </div>
    </div>
  );
}
