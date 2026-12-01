import { useState } from "react";


/** Shows a stored fraction (0.25) as a percent (25) and writes back the fraction. */
export function PercentInput({ id, value, onChange, ...rest }) {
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

export function Field({ label, htmlFor, children, prefix, suffix, className = "" }) {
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

