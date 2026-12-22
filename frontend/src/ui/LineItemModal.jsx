import RichTextEditor from "./RichTextEditor";
import WordPreview from "./WordPreview";
import useDialog from "./useDialog";
import { IconSearch, IconX } from "./icons";
import { Field, PercentInput } from "./formParts";
import { fmt, isWholeQty, parseAmount } from "./format";
import { Hl, RichLine } from "./highlight";
import { markersToPreviewHtml } from "./richText";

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
  manufacturerResults = [],
  onManufacturerSearch,
  onPickManufacturer,
  vendorNotes = "",
  onHeaderApplied,
  suggestedManufacturer = "",
}) {
  const dialogRef = useDialog(open, onCancel);
  if (!open) return null;
  const set = (name) => (e) => setForm((prev) => ({ ...prev, [name]: e.target.value }));
  const setVal = (name) => (v) => setForm((prev) => ({ ...prev, [name]: v }));
  const setQty = (e) => {
    const v = e.target.value;
    setForm((prev) => {
      if (v.trim() === "") return { ...prev, qty: "", qty_label: "" };
      if (isWholeQty(v)) return { ...prev, qty: parseAmount(v), qty_label: "" };
      return { ...prev, qty: 0, qty_label: v };
    });
  };
  const setSell = (e) => {
    const v = e.target.value;
    setForm((prev) => {
      if (v.trim() === "" || parseAmount(v) != null) return { ...prev, sell_label: "" };
      return { ...prev, sell_label: v };
    });
  };
  const setTotal = (e) => {
    const v = e.target.value;
    setForm((prev) => {
      if (v.trim() === "" || parseAmount(v) != null) return { ...prev, total_label: "" };
      return { ...prev, total_label: v };
    });
  };
  const qtyText = form.qty_label || (form.qty ?? "");
  const sellIsText = Boolean(String(form.sell_label || "").trim());
  const totalIsText = Boolean(String(form.total_label || "").trim());
  const qtyIsText = Boolean(String(form.qty_label || "").trim());
  const sellText = sellIsText
    ? form.sell_label
    : (form.included ? "Included" : fmt(calc.sell));
  const totalText = totalIsText
    ? form.total_label
    : ((qtyIsText || sellIsText) ? "" : (form.included ? "Included" : fmt(calc.total)));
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
                      <span className="lm-hit-title"><Hl text={[p.category || p.type, p.part_number, p.model].filter(Boolean).join(" | ") || p.name} term={searchText} /></span>
                      <span className="lm-hit-vendor"><Hl text={p.vendor || p.manufacturer || ""} term={searchText} /></span>
                      <span className="lm-hit-desc"><RichLine value={p.description} term={searchText} /></span>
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
                        <button type="button" key={c.id} onClick={() => onPickVendor(c)}><span><Hl text={c.name} term={form.vendor} /></span></button>
                      ))}
                    </div>
                  )}
                </div>
                <div className="lm-field vendor-lookup">
                  <label htmlFor="lm-manufacturer">Manufacturer</label>
                  <div className="lm-input">
                    <input
                      id="lm-manufacturer"
                      maxLength={100}
                      value={form.manufacturer || ""}
                      onChange={(e) => (onManufacturerSearch ? onManufacturerSearch(e.target.value) : set("manufacturer")(e))}
                      placeholder="e.g. Raypak"
                      autoComplete="off"
                    />
                  </div>
                  {manufacturerResults.length > 0 && (
                    <div className="lm-results small">
                      {manufacturerResults.slice(0, 20).map((c) => (
                        <button type="button" key={c.id} onClick={() => onPickManufacturer && onPickManufacturer(c)}>
                          <span><Hl text={c.name} term={form.manufacturer} /></span>
                        </button>
                      ))}
                    </div>
                  )}
                  {!String(form.manufacturer || "").trim() && suggestedManufacturer && (
                    <button type="button" className="lm-suggest-chip" onClick={() => setForm((prev) => ({ ...prev, manufacturer: suggestedManufacturer }))}>
                      Use “{suggestedManufacturer}”
                    </button>
                  )}
                </div>
                <Field label="Series" htmlFor="lm-series">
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
              <details className="lm-preview" open>
                <summary>Document preview <span className="wd-live">Updates as you type</span></summary>
                <WordPreview className="is-compact" title="Line preview" items={[{ tag: form.tag, description: form.description, qty: form.qty, qty_label: form.qty_label, sell_price: calc.sell, sell_label: form.sell_label, total_price: calc.total, total_label: form.total_label, included: form.included }]} />
              </details>
            </section>

            <section className="lm-section" aria-labelledby="lm-pricing">
              <h3 id="lm-pricing">Pricing</h3>
              <p className="lm-hint">Qty, Net Each, and Ext. Total accept a number or text such as TBD, Included, or Included in the above cost. Text is shown as typed and is not added to quote totals.</p>
              <div className="lm-grid-3">
                <Field label="List Price" htmlFor="lm-list" prefix="$">
                  <input id="lm-list" inputMode="decimal" value={form.list_price ?? ""} onChange={set("list_price")} />
                </Field>
                <div className="lm-mult-wrap">
                  <Field label={vendorNotes ? "Multiplier ⓘ" : "Multiplier"} htmlFor="lm-mult">
                    <input id="lm-mult" inputMode="decimal" value={form.multiplier ?? ""} onChange={set("multiplier")} />
                  </Field>
                  {vendorNotes && (
                    <div className="lm-vendor-tooltip" role="tooltip">
                      <div className="lm-vendor-tooltip-head">Vendor Notes{form.vendor ? ` — ${form.vendor}` : ""}</div>
                      <div className="rt-preview lm-vendor-tooltip-body" dangerouslySetInnerHTML={{ __html: markersToPreviewHtml(vendorNotes) }} />
                    </div>
                  )}
                </div>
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
                <Field label="Net Each" htmlFor="lm-sell" prefix={sellIsText ? undefined : "$"}>
                  <input id="lm-sell" value={sellText} onChange={setSell} onFocus={(e) => e.target.select()} placeholder="Amount or text" />
                </Field>
                <Field label="Details" htmlFor="lm-other-details">
                  <input id="lm-other-details" maxLength={255} value={form.other_details || ""} onChange={set("other_details")} placeholder="What is the Other amount for?" />
                </Field>

                <Field label="Ext. Total" htmlFor="lm-total" prefix={(totalIsText || ((qtyIsText || sellIsText) && !totalIsText)) ? undefined : "$"}>
                  <input id="lm-total" value={totalText} onChange={setTotal} onFocus={(e) => e.target.select()} placeholder={qtyIsText || sellIsText ? "Text or leave blank" : "Amount or text"} />
                </Field>
                <Field label="Surcharge" htmlFor="lm-surcharge" suffix="%">
                  <PercentInput id="lm-surcharge" value={form.surcharge} onChange={setVal("surcharge")} />
                </Field>
                <Field label="Qty" htmlFor="lm-qty">
                  <input id="lm-qty" value={qtyText} onChange={setQty} onFocus={(e) => e.target.select()} placeholder="Number or text" />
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
