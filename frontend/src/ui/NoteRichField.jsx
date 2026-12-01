import { useState } from "react";
import RichTextEditor from "./RichTextEditor";
import { RichHl } from "./highlight";

/**
 * A note shown as formatted text (with search highlights). Click to edit it in
 * the Word-like editor; leaving the editor returns to the formatted view.
 */
export default function NoteRichField({ value, onChange, term, placeholder = "Click to add note text", ariaLabel = "Note text" }) {
  const [editing, setEditing] = useState(false);
  if (editing) {
    return (
      <div
        className="qx-note-field is-editing"
        onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setEditing(false); }}
      >
        <RichTextEditor variant="notes" value={value || ""} onChange={onChange} ariaLabel={ariaLabel} minHeight={70} autoFocus />
      </div>
    );
  }
  return (
    <div
      className="qx-note-field"
      role="button"
      tabIndex={0}
      title="Click to edit"
      onClick={() => setEditing(true)}
      onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setEditing(true); } }}
    >
      {String(value || "").trim()
        ? <RichHl value={value} term={term} className="wd-note" />
        : <span className="wd-placeholder">{placeholder}</span>}
    </div>
  );
}
