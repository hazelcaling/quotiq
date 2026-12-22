import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { restrictToVerticalAxis, restrictToParent } from "./dndModifiers";
import { CSS } from "@dnd-kit/utilities";
import { IconCopy, IconEye, IconMenu, IconMore, IconNote, IconPencil, IconPlus, IconTrash } from "./icons";
import { plainPreview } from "./richText";
import { docDescriptionHtml } from "./docRender";
import WordPreview from "./WordPreview";
import { displayExt, displayNet, displayQty } from "./format";

function fmt(value) {
  const n = Number(value || 0);
  if (!n) return "—";
  return n.toLocaleString("en-US", { style: "currency", currency: "USD" });
}
function fmtMult(value) {
  if (value === null || value === undefined || value === "") return "—";
  const n = Number(value);
  if (!Number.isFinite(n)) return "—";
  return String(Number(n.toFixed(4)));
}
function fmtPct(value) {
  const n = Number(value || 0) * 100;
  if (!n) return "—";
  return `${Math.round(n * 100) / 100}%`;
}

function RowMenu({ item, onAdd, onEdit, onView, onNotes, canNotes, onDelete, deleting, open, setOpen, label }) {
  const wrapRef = useRef(null);
  const btnRef = useRef(null);
  const closeTimer = useRef(null);
  const openedBy = useRef(null);
  const menuRef = useRef(null);
  const [pos, setPos] = useState(null); // fixed-position coords for the portaled menu
  const items = [
    { key: "add", label: "Add Line Item", icon: <IconPlus size={16} />, run: () => onAdd(item) },
    { key: "edit", label: "Edit", icon: <IconPencil size={16} />, run: () => onEdit(item) },
    { key: "view", label: "View Details", icon: <IconEye size={16} />, run: () => onView(item) },
    ...(canNotes && onNotes ? [{ key: "notes", label: "Line Item Notes", icon: <IconNote size={16} />, run: () => onNotes(item) }] : []),
    { key: "delete", label: deleting ? "Deleting…" : "Delete", icon: <IconTrash size={16} />, run: () => onDelete(item), danger: true, disabled: deleting },
  ];

  const show = (how = "hover") => {
    window.clearTimeout(closeTimer.current);
    if (!open) openedBy.current = how;
    setOpen(true);
  };
  const hideSoon = () => {
    window.clearTimeout(closeTimer.current);
    if (openedBy.current === "click") return; // opened by click/keyboard: stays until dismissed
    closeTimer.current = window.setTimeout(() => setOpen(false), 160);
  };

  // Position the portaled menu relative to the "..." button, opening upward when there
  // is not enough room below. Rendered in document.body so the table's overflow can never clip it.
  const place = () => {
    const btn = btnRef.current;
    if (!btn) return;
    const r = btn.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const gap = 6;
    const menuH = menuRef.current?.offsetHeight || 220;
    const spaceBelow = vh - r.bottom - gap;
    const spaceAbove = r.top - gap;
    const up = spaceBelow < menuH && spaceAbove > spaceBelow;
    const next = { right: Math.max(8, vw - r.right) };
    if (up) {
      // keep the top edge on screen
      const maxBottom = Math.max(8, vh - menuH - 8);
      next.bottom = Math.min(vh - r.top + gap, maxBottom);
      next.up = true;
    } else {
      next.top = Math.max(8, Math.min(r.bottom + gap, vh - menuH - 8));
      next.up = false;
    }
    setPos((prev) => (prev && prev.right === next.right && prev.top === next.top && prev.bottom === next.bottom && prev.up === next.up ? prev : next));
  };

  useLayoutEffect(() => {
    if (!open) return undefined;
    place();
    const onMove = (e) => {
      // ignore scrolls that happen inside the menu itself
      if (e && e.type === "scroll" && menuRef.current && e.target instanceof Node && menuRef.current.contains(e.target)) return;
      place();
    };
    window.addEventListener("resize", onMove);
    window.addEventListener("scroll", onMove, true);
    return () => {
      window.removeEventListener("resize", onMove);
      window.removeEventListener("scroll", onMove, true);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    const onDoc = (e) => {
      const inWrap = wrapRef.current && wrapRef.current.contains(e.target);
      const inMenu = menuRef.current && menuRef.current.contains(e.target);
      if (!inWrap && !inMenu) setOpen(false);
    };
    // capture phase: runs before other document mousedown handlers that re-render and would drop this listener
    document.addEventListener("mousedown", onDoc, true);
    return () => document.removeEventListener("mousedown", onDoc, true);
  }, [open, setOpen]);

  useEffect(() => () => window.clearTimeout(closeTimer.current), []);

  const focusItem = (idx) => {
    const nodes = menuRef.current?.querySelectorAll('[role="menuitem"]');
    if (!nodes || !nodes.length) return;
    nodes[(idx + nodes.length) % nodes.length].focus();
  };

  const onButtonKey = (e) => {
    if (e.key === "ArrowDown" || e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      openedBy.current = "click";
      show("click");
      window.requestAnimationFrame(() => focusItem(0));
    }
    if (e.key === "Escape") setOpen(false);
  };

  const onMenuKey = (e) => {
    const nodes = Array.from(menuRef.current?.querySelectorAll('[role="menuitem"]') || []);
    const idx = nodes.indexOf(document.activeElement);
    if (e.key === "ArrowDown") { e.preventDefault(); focusItem(idx + 1); }
    if (e.key === "ArrowUp") { e.preventDefault(); focusItem(idx - 1); }
    if (e.key === "Home") { e.preventDefault(); focusItem(0); }
    if (e.key === "End") { e.preventDefault(); focusItem(nodes.length - 1); }
    if (e.key === "Escape" || e.key === "Tab") { setOpen(false); if (e.key === "Escape") btnRef.current?.focus(); }
  };

  return (
    <div className="li-menu-wrap" ref={wrapRef} onMouseEnter={show} onMouseLeave={hideSoon}>
      <button
        ref={btnRef}
        type="button"
        className={`li-icon-btn li-more ${open ? "is-open" : ""}`}
        aria-label={`More actions for ${label}`}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => {
          // a click right after hover-open keeps it open (pinned); a second click closes it
          if (open && openedBy.current === "click") setOpen(false);
          else { openedBy.current = "click"; show("click"); }
        }}
        onKeyDown={onButtonKey}
      >
        <IconMore size={18} />
      </button>
      {open && createPortal(
        <div
          ref={menuRef}
          className={`li-menu li-menu-portal ${pos?.up ? "flip-up" : ""}`}
          role="menu"
          aria-label={`Actions for ${label}`}
          onKeyDown={onMenuKey}
          onMouseEnter={() => show()}
          onMouseLeave={hideSoon}
          style={{
            position: "fixed",
            zIndex: 9999,
            right: pos ? pos.right : 0,
            left: "auto",
            top: pos && !pos.up ? pos.top : "auto",
            bottom: pos && pos.up ? pos.bottom : "auto",
            visibility: pos ? "visible" : "hidden",
          }}
        >
          {items.map((m) => (
            <button
              key={m.key}
              type="button"
              role="menuitem"
              className={`li-menu-item ${m.danger ? "danger" : ""}`}
              disabled={m.disabled}
              onClick={() => { setOpen(false); m.run(); }}
            >
              {m.icon}
              <span>{m.label}</span>
            </button>
          ))}
        </div>,
        document.body
      )}
    </div>
  );
}

function SortableRow({ item, index, selected, onToggle, menuOpen, setMenuOpen, handlers, deletingId, tagHtml, dragDisabled }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: item.id, disabled: dragDisabled });
  const style = {
    transform: CSS.Translate.toString(transform),
    transition,
  };
  const desc = plainPreview(item.description);
  const label = plainPreview(item.tag).split(" ")[0] || `line ${index + 1}`;
  const priceText = displayNet(item, fmt);
  const totalText = displayExt(item, fmt) || "—";
  return (
    <div
      ref={setNodeRef}
      style={style}
      role="row"
      aria-rowindex={index + 2}
      aria-selected={selected}
      className={`li-row ${selected ? "is-selected" : ""} ${menuOpen ? "is-menu-open" : ""} ${isDragging ? "is-dragging" : ""}`}
    >
      <div className="li-cell li-check" role="gridcell">
        <input
          type="checkbox"
          className="li-checkbox"
          checked={selected}
          onChange={() => onToggle(item.id)}
          aria-label={`Select ${label}`}
        />
      </div>
      <div className="li-cell li-tag" role="gridcell">
        <div className="li-tag-preview" dangerouslySetInnerHTML={{ __html: tagHtml }} />
      </div>
      <div className="li-cell li-desc" role="gridcell">
        {desc
          ? <div className="li-desc-rich is-clamped" title={desc} dangerouslySetInnerHTML={{ __html: docDescriptionHtml(item.description) }} />
          : <div className="li-desc-text"><span className="li-muted">No description</span></div>}
      </div>
      <div className="li-cell li-num li-col-meta" role="gridcell">{fmt(item.list_price)}</div>
      <div className="li-cell li-num li-col-meta" role="gridcell">{fmtMult(item.multiplier)}</div>
      <div className="li-cell li-num li-col-meta" role="gridcell">{fmtPct(item.markup)}</div>
      <div className="li-cell li-num li-col-meta" role="gridcell">{fmt(item.freight)}</div>
      <div className="li-cell li-num" role="gridcell">{priceText}</div>
      <div className="li-cell li-qty" role="gridcell">{displayQty(item)}</div>
      <div className="li-cell li-num li-total" role="gridcell">{totalText}</div>
      <div className="li-cell li-actions" role="gridcell">
        <button
          type="button"
          ref={setActivatorNodeRef}
          className="li-icon-btn li-handle"
          aria-label={`Drag to reorder ${label}. Press space to pick up, arrow keys to move.`}
          disabled={dragDisabled}
          {...attributes}
          {...listeners}
        >
          <IconMenu size={18} />
        </button>
        <span className="li-actions-divider" aria-hidden="true" />
        <RowMenu
          item={item}
          label={label}
          open={menuOpen}
          setOpen={(v) => setMenuOpen(v ? item.id : null)}
          deleting={deletingId === item.id}
          {...handlers}
        />
      </div>
    </div>
  );
}

export default function LineItemsTable({
  items,
  tagToHtml,
  onAdd,
  onEdit,
  onView,
  onNotes,
  canNotes = false,
  onDelete,
  onReorder,
  onBulkDelete,
  onBulkCopy,
  onPaste,
  clipboardCount = 0,
  deletingId,
  busy,
  message,
  showNoSpec = true,
  noSpecMessage = "",
}) {
  const [rawSelected, setSelected] = useState(() => new Set());
  const [menuOpenId, setMenuOpenId] = useState(null);
  const [view, setView] = useState("table");
  const ids = useMemo(() => items.map((x) => x.id), [items]);
  // ignore selections for rows that no longer exist
  const selected = useMemo(() => new Set([...rawSelected].filter((id) => ids.includes(id))), [rawSelected, ids]);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  const allSelected = items.length > 0 && selected.size === items.length;
  const someSelected = selected.size > 0 && !allSelected;
  const toggle = (id) => setSelected(() => {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });
  const toggleAll = () => setSelected(allSelected ? new Set() : new Set(ids));
  const selectedItems = items.filter((x) => selected.has(x.id));

  const headCheckRef = useRef(null);
  useEffect(() => {
    if (headCheckRef.current) headCheckRef.current.indeterminate = someSelected;
  }, [someSelected]);

  const onDragEnd = ({ active, over }) => {
    if (!over || active.id === over.id) return;
    const from = ids.indexOf(active.id);
    const to = ids.indexOf(over.id);
    if (from < 0 || to < 0) return;
    onReorder(arrayMove(items, from, to));
  };

  const handlers = {
    onAdd: (item) => onAdd(item.id),
    onEdit,
    onView,
    onNotes,
    canNotes,
    onDelete,
  };

  return (
    <section className="li-card" aria-labelledby="li-title">
      <div className="li-card-head">
        <h2 id="li-title" className="li-title">Line Items</h2>
        <div className="li-head-actions">
          <div className="li-view-toggle" role="group" aria-label="Line items view">
            <button type="button" aria-pressed={view === "table"} onClick={() => setView("table")}>Table</button>
            <button type="button" aria-pressed={view === "document"} onClick={() => setView("document")}>Document</button>
          </div>
          {clipboardCount > 0 && (
            <button type="button" className="li-btn li-btn-outline" onClick={onPaste} disabled={busy}>
              <IconCopy size={16} /> Paste {clipboardCount} copied
            </button>
          )}
          <button type="button" className="li-btn li-btn-green" onClick={() => onAdd(null)}>
            <IconPlus size={16} /> Add Line Item
          </button>
        </div>
      </div>
      {message && <div className="li-message" role="status">{message}</div>}

      {view === "document" ? (
        <WordPreview items={items} title="Quote line items" onRowClick={onEdit} caption="Document view: click a line to edit it" showNoSpec={showNoSpec} noSpecMessage={noSpecMessage} />
      ) : (
      <div className="li-table" role="grid" aria-label="Line items" aria-rowcount={items.length + 1} aria-multiselectable="true">
        {selected.size > 0 ? (
          <div className="li-head li-bulk" role="row" aria-rowindex={1}>
            <div className="li-cell li-check" role="columnheader">
              <input
                ref={headCheckRef}
                type="checkbox"
                className="li-checkbox"
                checked={allSelected || someSelected}
                onChange={toggleAll}
                aria-label={allSelected ? "Clear selection" : "Select all line items"}
              />
            </div>
            <div className="li-bulk-bar">
              <span className="li-bulk-count" aria-live="polite">{selected.size} selected</span>
              <button type="button" className="li-btn li-btn-outline" disabled={busy} onClick={() => onBulkCopy(selectedItems, () => setSelected(new Set()))}>
                <IconCopy size={16} /> Copy
              </button>
              <button type="button" className="li-btn li-btn-outline-danger" disabled={busy} onClick={() => onBulkDelete(selectedItems, () => setSelected(new Set()))}>
                <IconTrash size={16} /> Delete
              </button>
            </div>
          </div>
        ) : (
          <div className="li-head" role="row" aria-rowindex={1}>
            <div className="li-cell li-check" role="columnheader">
              <input
                ref={headCheckRef}
                type="checkbox"
                className="li-checkbox"
                checked={false}
                onChange={toggleAll}
                disabled={!items.length}
                aria-label="Select all line items"
              />
            </div>
            <div className="li-cell li-tag" role="columnheader">Tag</div>
            <div className="li-cell li-desc" role="columnheader">Description</div>
            <div className="li-cell li-num li-col-meta" role="columnheader">List</div>
            <div className="li-cell li-num li-col-meta" role="columnheader">Mult.</div>
            <div className="li-cell li-num li-col-meta" role="columnheader">Markup</div>
            <div className="li-cell li-num li-col-meta" role="columnheader">Freight</div>
            <div className="li-cell li-num" role="columnheader">Sell</div>
            <div className="li-cell li-qty" role="columnheader">Qty</div>
            <div className="li-cell li-num" role="columnheader">Total</div>
            <div className="li-cell li-actions li-actions-head" role="columnheader">Actions</div>
          </div>
        )}

        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd} modifiers={[restrictToVerticalAxis, restrictToParent]}>
          <SortableContext items={ids} strategy={verticalListSortingStrategy}>
            <div className="li-body">
              {items.map((item, index) => (
                <SortableRow
                  key={item.id}
                  item={item}
                  index={index}
                  selected={selected.has(item.id)}
                  onToggle={toggle}
                  menuOpen={menuOpenId === item.id}
                  setMenuOpen={setMenuOpenId}
                  handlers={handlers}
                  deletingId={deletingId}
                  tagHtml={tagToHtml(item.tag)}
                  dragDisabled={busy}
                />
              ))}
            </div>
          </SortableContext>
        </DndContext>

        {items.length === 0 && (
          <div className="li-empty">No line items yet. Click <b>Add Line Item</b> to add the first one.</div>
        )}
      </div>
      )}
    </section>
  );
}
