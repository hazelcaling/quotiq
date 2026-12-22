import { useState } from "react";
import RichTextEditor from "./RichTextEditor";
import WordPreview from "./WordPreview";
import useDialog from "./useDialog";
import { IconX } from "./icons";
import { Field, PercentInput } from "./formParts";
import { fmt } from "./format";
import { Hl } from "./highlight";

/** Text input with a dropdown of existing values (partial, case-insensitive, highlighted). */
function SuggestInput({ id, label, value, onChange, options = [], placeholder, className = "", maxLength, showOnFocus = false }) {
  const [open, setOpen] = useState(false);
  const term = String(value || "").trim().toLowerCase();
  const hits = term
    ? options.filter((o) => o.toLowerCase().includes(term) && o.toLowerCase() !== term).slice(0, 12)
    : (showOnFocus ? options.slice(0, 12) : []);
  return (
    <div className={`lm-field pm-suggest ${className}`}>
      <label htmlFor={id}>{label}</label>
      <div className="lm-input">
        <input
          id={id}
          value={value || ""}
          placeholder={placeholder}
          maxLength={maxLength}
          autoComplete="off"
          aria-autocomplete="list"
          aria-expanded={open && hits.length > 0}
          onChange={(e) => { onChange(e.target.value); setOpen(true); }}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 120)}
          onKeyDown={(e) => { if (e.key === "Escape" && open) { e.stopPropagation(); setOpen(false); } }}
        />
      </div>
      {open && hits.length > 0 && (
        <div className="lm-results small" role="listbox" aria-label={`${label} suggestions`}>
          {hits.map((o) => (
            <button type="button" role="option" aria-selected="false" key={o}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => { onChange(o); setOpen(false); }}>
              <span><Hl text={o} term={value} /></span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export default function ProductModal({ open, mode = "add", form, setForm, options = {}, busy, onSave, onCancel }) {
  const dialogRef = useDialog(open, onCancel);
  if (!open) return null;
  const setVal = (name) => (v) => setForm((prev) => ({ ...prev, [name]: v }));
  const set = (name) => (e) => setVal(name)(e.target.value);
  const net = Number(form.list_price || 0) * (1 + Number(form.surcharge || 0)) * Number(form.multiplier || 1);
  const title = mode === "edit" ? "Edit Product" : "Add Product";

  return (
    <div className="lm-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onCancel(); }}>
      <div className="lm-dialog" role="dialog" aria-modal="true" aria-labelledby="pm-title" ref={dialogRef}>
        <form onSubmit={(e) => { e.preventDefault(); onSave(); }} className="lm-form">
          <header className="lm-head">
            <h2 id="pm-title">{title}</h2>
            <button type="button" className="lm-x" aria-label="Close" onClick={onCancel}><IconX size={20} /></button>
          </header>

          <div className="lm-body">
            <section className="lm-section" aria-labelledby="pm-basic">
              <h3 id="pm-basic">Basic Info</h3>
              <div className="lm-grid-4">
                <div className="lm-field">
                  <label htmlFor="pm-tag">Tag</label>
                  <RichTextEditor
                    id="pm-tag"
                    variant="tag"
                    ariaLabel="Tag"
                    placeholder="e.g. B-1"
                    value={form.tag || ""}
                    onChange={setVal("tag")}
                  />
                </div>
                <SuggestInput id="pm-name" label="Product Name" className="pm-span-3" value={form.name} onChange={setVal("name")}
                  options={options.name} placeholder="e.g. Non-Condensing Hydronic Heating Boiler" />
                <SuggestInput id="pm-category" label="Category" value={form.category} onChange={setVal("category")}
                  options={options.category} placeholder="e.g. Boiler" />
                <SuggestInput id="pm-type" label="Type" value={form.type} onChange={setVal("type")}
                  options={options.type} placeholder="e.g. Condensing" />
                <SuggestInput id="pm-vendor" label="Vendor" value={form.vendor} onChange={setVal("vendor")}
                  options={options.vendor} placeholder="Vendor" showOnFocus />
                <SuggestInput id="pm-manufacturer" label="Manufacturer" value={form.manufacturer} onChange={setVal("manufacturer")}
                  options={options.manufacturer} placeholder="Manufacturer" showOnFocus />
                <SuggestInput id="pm-series" label="Series" value={form.series} onChange={setVal("series")}
                  options={options.series} placeholder="e.g. XVers" />
                <SuggestInput id="pm-model" label="Model" value={form.model} onChange={setVal("model")}
                  options={options.model} placeholder="Model" />
                <SuggestInput id="pm-part" label="Part Number" value={form.part_number} onChange={setVal("part_number")}
                  options={options.part_number} placeholder="Part #" />
              </div>
              <div className="lm-field lm-desc">
                <label htmlFor="pm-description">Description</label>
                <RichTextEditor
                  id="pm-description"
                  variant="description"
                  ariaLabel="Description"
                  placeholder="Type or paste the description…"
                  value={form.description || ""}
                  onChange={setVal("description")}
                  minHeight={150}
                />
              </div>
              <details className="lm-preview" open>
                <summary>Document preview <span className="wd-live">Updates as you type</span></summary>
                <WordPreview className="is-compact" title="Line preview" items={[{ tag: form.tag, description: form.description, qty: 1, sell_price: net, total_price: net }]} />
              </details>
            </section>

            <section className="lm-section" aria-labelledby="pm-pricing">
              <h3 id="pm-pricing">Pricing</h3>
              <div className="lm-grid-3">
                <Field label="List Price" htmlFor="pm-list" prefix="$">
                  <input id="pm-list" inputMode="decimal" value={form.list_price ?? ""} onChange={set("list_price")} />
                </Field>
                <Field label="Multiplier" htmlFor="pm-mult">
                  <input id="pm-mult" inputMode="decimal" value={form.multiplier ?? ""} onChange={set("multiplier")} />
                </Field>
                <Field label="Surcharge" htmlFor="pm-surcharge" suffix="%">
                  <PercentInput id="pm-surcharge" value={form.surcharge} onChange={setVal("surcharge")} />
                </Field>
                <Field label="Net" htmlFor="pm-net" prefix="$" className="is-readonly">
                  <input id="pm-net" readOnly tabIndex={-1} value={fmt(net)} />
                </Field>
              </div>
            </section>

            <section className="lm-section" aria-labelledby="pm-other">
              <h3 id="pm-other">Other Details</h3>
              <div className="lm-field">
                <label htmlFor="pm-notes">Product Notes</label>
                <textarea id="pm-notes" rows={3} value={form.notes || ""} onChange={set("notes")}
                  placeholder="Shown as a reminder when this product is picked on a quote" />
              </div>
            </section>
          </div>

          <footer className="lm-foot">
            <button type="button" className="li-btn li-btn-outline" onClick={onCancel}>Cancel</button>
            <button type="submit" className="li-btn li-btn-green" disabled={busy}>
              {busy ? "Saving…" : mode === "edit" ? "Save Changes" : "Add Product"}
            </button>
          </footer>
        </form>
      </div>
    </div>
  );
}
