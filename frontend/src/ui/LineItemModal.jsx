import { useState } from "react";
import RichTextEditor from "./RichTextEditor";
import useDialog from "./useDialog";
import { IconSearch, IconX } from "./icons";

function fmt(n) {
  const v = Number(n || 0);
  return v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/** Shows a stored fraction (0.25) as a percent (25) and writes back the fraction. */
function PercentInput({ id, value, onChange, ...rest }) {
  const toText = (v) => {
    const n = Number(v || 0) * 100;
    if (!n) return "";
    return String(Math.round(n * 10000) / 10000);
  };
  const [text, setText] = useState(toText(value));
  const [seen, setSeen] = useState(value);
  if (value !== seen) {
    // value changed from outside (e.g. a product was picked): resync the text
    setSeen(value);
    const parsed = text === "" ? 0 : Number(text) / 100;
    if (Math.abs(parsed - Number(value || 0)) > 1e-9) setText(toText(value));
  }
  return (
    <input
      id={id}
      inputMode="decimal"
      value={text}
      onChange={(e) => {
        const t = e.target.value.replace(/[^\d.-]/g, "");
        setText(t);
        const n = Number(t);
        onChange(t === "" || Number.isNaN(n) ? 0 : n / 100);
      }}
      {...rest}
    />
  );
}

function Field({ label, htmlFor, children, prefix, suffix, className = "" }) {
  return (
    <div className={`lm-field ${className}`}>
      <label htmlFor={htmlFor}>{label}</label>
      <div className={`lm-input ${prefix ? "has-prefix" : ""} ${suffix ? "has-suffix" : ""}`}>
        {prefix && <span className="lm-affix lm-prefix">{prefix}</span>}
        {children}
        {suffix && <span className="lm-affix lm-suffix">{suffix}</span>}
      </div>
    </div>
  );
}

export default function LineItemModal({
  open,
  mode = "add",
  form,
  setForm,
  calc,
  busy,
  onSave,
  onCancel,
  searchText,
  onSearch,
  productResults = [],
  productMessage,
  onPickProduct,
  vendorResults = [],
  onVendorSearch,
  onPickVendor,
  onHeaderApplied,
}) {
  const dialogRef = useDialog(open, onCancel);
  if (!open) return null;
  const set = (name) => (e) => setForm((prev) => ({ ...prev, [name]: e.target.value }));
  const setVal = (name) => (v) => setForm((prev) => ({ ...prev, [name]: v }));
  const title = mode === "edit" ? "Edit Line Item" : "Add Line Item";

  return (
    <div className="lm-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onCancel(); }}>
      <div className="lm-dialog" role="dialog" aria-modal="true" aria-labelledby="lm-title" ref={dialogRef}>
        <form onSubmit={(e) => { e.preventDefault(); onSave(); }} className="lm-form">
          <header className="lm-head">
            <h2 id="lm-title">{title}</h2>
            <button type="button" className="lm-x" aria-label="Close" onClick={onCancel}><IconX size={20} /></button>
          </header>

          <div className="lm-body">
            <div className="lm-search lookup-field">
              <IconSearch size={18} className="lm-search-icon" />
              <input
                data-autofocus
                type="search"
                placeholder="Search by model, part number, or description"
                aria-label="Search products"
                value={searchText}
                onChange={(e) => onSearch(e.target.value)}
              />
              {productResults.length > 0 && (
                <div className="lm-results" role="listbox" aria-label="Product results">
                  {productResults.slice(0, 20).map((p) => (
                    <button type="button" role="option" aria-selected="false" key={p.id} onClick={() => onPickProduct(p)}>
                      <span className="lm-hit-title">{[p.category || p.type, p.part_number, p.model].filter(Boolean).join(" | ") || p.name}</span>
                      <span className="lm-hit-vendor">{p.vendor || p.manufacturer || ""}</span>
                      <span className="lm-hit-desc">{String(p.description || "").replace(/\*\*|\/\/|\[\/?[a-z-]+\]|!!/g, "").slice(0, 120)}</span>
                    </button>
                  ))}
                </div>
              )}
              {productMessage && searchText && productResults.length === 0 && (
                <div className="lm-search-msg">{productMessage}</div>
              )}
            </div>

            <section className="lm-section" aria-labelledby="lm-basic">
              <h3 id="lm-basic">Basic Info</h3>
              <div className="lm-grid-4">
                <div className="lm-field">
                  <label htmlFor="lm-tag">Tag</label>
                  <RichTextEditor
                    id="lm-tag"
                    variant="tag"
                    ariaLabel="Tag"
                    placeholder="e.g. B-1"
                    value={form.tag || ""}
                    onChange={setVal("tag")}
                  />
                </div>
                <Field label="Category" htmlFor="lm-category">
                  <input id="lm-category" value={form.item || ""} onChange={set("item")} placeholder="e.g. Boiler" />
                </Field>
                <div className="lm-field vendor-lookup">
                  <label htmlFor="lm-vendor">Vendor</label>
                  <div className="lm-input">
                    <input id="lm-vendor" value={form.vendor || ""} onChange={(e) => onVendorSearch(e.target.value)} placeholder="Vendor" autoComplete="off" />
                  </div>
                  {vendorResults.length > 0 && (
                    <div className="lm-results small">
                      {vendorResults.slice(0, 20).map((c) => (
                        <button type="button" key={c.id} onClick={() => onPickVendor(c)}>{c.name}</button>
                      ))}
                    </div>
                  )}
                </div>
                <Field label="Manufacturer / Series" htmlFor="lm-series">
                  <input id="lm-series" value={form.series || ""} onChange={set("series")} placeholder="e.g. XVers" />
                </Field>
                <Field label="Model" htmlFor="lm-model">
                  <input id="lm-model" value={form.model || ""} onChange={set("model")} placeholder="Model" />
                </Field>
                <Field label="Part Number" htmlFor="lm-part">
                  <input id="lm-part" value={form.part_number || ""} onChange={set("part_number")} placeholder="Part #" />
                </Field>
              </div>
              <div className="lm-field lm-desc">
                <label htmlFor="lm-description">Description</label>
                <RichTextEditor
                  id="lm-description"
                  variant="description"
                  ariaLabel="Description"
                  placeholder="Type or paste the description…"
                  value={form.description || ""}
                  onChange={setVal("description")}
                  onHeaderApplied={onHeaderApplied}
                  minHeight={150}
                />
              </div>
            </section>

            <section className="lm-section" aria-labelledby="lm-pricing">
              <h3 id="lm-pricing">Pricing</h3>
              <div className="lm-grid-3">
                <Field label="List Price" htmlFor="lm-list" prefix="$">
                  <input id="lm-list" inputMode="decimal" value={form.list_price ?? ""} onChange={set("list_price")} />
                </Field>
                <Field label="Multiplier" htmlFor="lm-mult">
                  <input id="lm-mult" inputMode="decimal" value={form.multiplier ?? ""} onChange={set("multiplier")} />
                </Field>
                <Field label="Markup" htmlFor="lm-markup" suffix="%">
                  <PercentInput id="lm-markup" value={form.markup} onChange={setVal("markup")} />
                </Field>

                <Field label="Freight" htmlFor="lm-freight" prefix="$">
                  <input id="lm-freight" inputMode="decimal" value={form.freight ?? ""} onChange={set("freight")} />
                </Field>
                <Field label="Startup" htmlFor="lm-startup" prefix="$">
                  <input id="lm-startup" inputMode="decimal" value={form.startup ?? ""} onChange={set("startup")} />
                </Field>
                <Field label="Other" htmlFor="lm-other" prefix="$">
                  <input id="lm-other" inputMode="decimal" value={form.other ?? ""} onChange={set("other")} />
                </Field>

                <Field label="Net" htmlFor="lm-net" prefix="$" className="is-readonly">
                  <input id="lm-net" readOnly tabIndex={-1} value={fmt(calc.net)} />
                </Field>
                <Field label="Sell Price" htmlFor="lm-sell" prefix="$" className="is-readonly">
                  <input id="lm-sell" readOnly tabIndex={-1} value={form.included ? "Included" : fmt(calc.sell)} />
                </Field>
                <Field label="Details" htmlFor="lm-other-details">
                  <input id="lm-other-details" maxLength={255} value={form.other_details || ""} onChange={set("other_details")} placeholder="What is the Other amount for?" />
                </Field>

                <Field label="Total" htmlFor="lm-total" prefix="$" className="is-readonly">
                  <input id="lm-total" readOnly tabIndex={-1} value={form.included ? "Included" : fmt(calc.total)} />
                </Field>
                <Field label="Surcharge" htmlFor="lm-surcharge" suffix="%">
                  <PercentInput id="lm-surcharge" value={form.surcharge} onChange={setVal("surcharge")} />
                </Field>
                <Field label="Qty" htmlFor="lm-qty">
                  <input id="lm-qty" inputMode="numeric" value={form.qty ?? ""} onChange={set("qty")} />
                </Field>
              </div>
            </section>

            <section className="lm-section" aria-labelledby="lm-other-h">
              <h3 id="lm-other-h">Other Details</h3>
              <div className="lm-grid-other">
                <div className="lm-field">
                  <label htmlFor="lm-terms">Terms</label>
                  <div className="lm-input">
                    <select id="lm-terms" value={form.terms || ""} onChange={set("terms")}>
                      <option value="" disabled>Select terms...</option>
                      <option value="FFA">FFA</option>
                      <option value="FOB">FOB</option>
                    </select>
                  </div>
                </div>
                <div className="lm-field">
                  <label htmlFor="lm-notes">Additional Notes</label>
                  <textarea id="lm-notes" rows={3} value={form.notes || ""} onChange={set("notes")} placeholder="Internal notes for this line" />
                </div>
              </div>
            </section>
          </div>

          <footer className="lm-foot">
            <button type="button" className="li-btn li-btn-outline" onClick={onCancel}>Cancel</button>
            <button type="submit" className="li-btn li-btn-green" disabled={busy}>
              {busy ? "Saving…" : mode === "edit" ? "Save Changes" : "Add Line Item"}
            </button>
          </footer>
        </form>
      </div>
    </div>
  );
}
