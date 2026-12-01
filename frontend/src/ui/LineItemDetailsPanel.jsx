import { useState } from "react";
import useDialog from "./useDialog";
import { IconNote, IconPencil, IconX } from "./icons";
import { docDescriptionHtml } from "./docRender";
import { displayExt, displayNet, displayQty } from "./format";

const money = (v) => {
  const n = Number(v || 0);
  return n ? n.toLocaleString("en-US", { style: "currency", currency: "USD" }) : "—";
};
const pct = (v) => {
  const n = Number(v || 0) * 100;
  return n ? `${Math.round(n * 100) / 100}%` : "—";
};

function Row({ label, children }) {
  return (
    <div className="dp-row">
      <dt>{label}</dt>
      <dd>{children === "" || children === null || children === undefined ? "—" : children}</dd>
    </div>
  );
}

export default function LineItemDetailsPanel({ item, tagToHtml, onClose, onEdit, onNotes, canNotes }) {
  // keep the last item rendered so the panel can slide out after closing
  const [shown, setShown] = useState(item);
  if (item && item !== shown) setShown(item);
  const visible = !!item;

  const dialogRef = useDialog(visible, onClose);
  if (!shown) return null;
  const it = shown;
  const notes = (it.notes_selected || []).filter((n) => n.is_selected);

  return (
    <div className={`dp-backdrop ${visible ? "is-open" : ""}`} aria-hidden={!visible} inert={!visible} onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <aside className={`dp-panel ${visible ? "is-open" : ""}`} role="dialog" aria-modal="true" aria-labelledby="dp-title" ref={dialogRef}>
        <header className="dp-head">
          <div>
            <div className="dp-kicker">Line Item Details</div>
            <h2 id="dp-title" className="dp-title" dangerouslySetInnerHTML={{ __html: tagToHtml(it.tag) || "Untitled" }} />
          </div>
          <button type="button" className="lm-x" aria-label="Close details" onClick={onClose} data-autofocus><IconX size={20} /></button>
        </header>
        <div className="dp-body">
          <section className="dp-section">
            <h3>Description</h3>
            <div className="dp-desc wd-sheet" dangerouslySetInnerHTML={{ __html: docDescriptionHtml(it.description) || '<p class="wd-placeholder">No description</p>' }} />
          </section>
          <section className="dp-section">
            <h3>Basic Info</h3>
            <dl className="dp-list">
              <Row label="Category">{it.item}</Row>
              <Row label="Vendor">{it.vendor}</Row>
              <Row label="Manufacturer">{it.manufacturer}</Row>
              <Row label="Series">{it.series}</Row>
              <Row label="Model">{it.model}</Row>
              <Row label="Part Number">{it.part_number}</Row>
            </dl>
          </section>
          <section className="dp-section">
            <h3>Pricing</h3>
            <dl className="dp-list dp-list-2">
              <Row label="List Price">{money(it.list_price)}</Row>
              <Row label="Multiplier">{it.multiplier || "—"}</Row>
              <Row label="Markup">{pct(it.markup)}</Row>
              <Row label="Surcharge">{pct(it.surcharge)}</Row>
              <Row label="Freight">{money(it.freight)}</Row>
              <Row label="Startup">{money(it.startup)}</Row>
              <Row label="Other">{money(it.other)}</Row>
              <Row label="Details">{it.other_details}</Row>
              <Row label="Net">{money(it.net_cost)}</Row>
              <Row label="Sell Price">{displayNet(it, money)}</Row>
              <Row label="Qty">{displayQty(it)}</Row>
              <Row label="Total"><b>{displayExt(it, money)}</b></Row>
            </dl>
          </section>
          <section className="dp-section">
            <h3>Other Details</h3>
            <dl className="dp-list">
              <Row label="Terms">{it.terms}</Row>
              <Row label="Additional Notes">{it.notes}</Row>
            </dl>
          </section>
          {notes.length > 0 && (
            <section className="dp-section">
              <h3>Selected Line Notes</h3>
              <ul className="dp-notes">
                {notes.map((n) => <li key={n.id || n.text}>{n.text}</li>)}
              </ul>
            </section>
          )}
        </div>
        <footer className="dp-foot">
          {canNotes && (
            <button type="button" className="li-btn li-btn-outline" onClick={() => onNotes(it)}>
              <IconNote size={16} /> Line Notes
            </button>
          )}
          <button type="button" className="li-btn li-btn-green" onClick={() => onEdit(it)}>
            <IconPencil size={16} /> Edit
          </button>
        </footer>
      </aside>
    </div>
  );
}
