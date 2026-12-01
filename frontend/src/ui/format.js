export function fmt(n) {
  const v = Number(n || 0);
  return v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/** Parse a typed amount. Accepts optional $ and commas. Returns null for free text. */
export function parseAmount(value) {
  if (value == null || value === "") return null;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  const cleaned = String(value).trim().replace(/[$,]/g, "");
  if (!cleaned || !/^[+-]?\d+(\.\d+)?$/.test(cleaned)) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

/** Qty is stored as an integer when the typed value is a whole number. */
export function isWholeQty(value) {
  const n = parseAmount(value);
  return n != null && Number.isInteger(n);
}

export function displayQty(item) {
  const label = String(item?.qty_label || "").trim();
  if (label) return label;
  const n = Number(item?.qty);
  return n > 0 ? String(item.qty) : "";
}

export function displayNet(item, formatMoney) {
  const label = String(item?.sell_label || "").trim();
  if (label) return label;
  if (item?.included) return "Included";
  return formatMoney(item?.sell_price);
}

export function displayExt(item, formatMoney) {
  const label = String(item?.total_label || "").trim();
  if (label) return label;
  if (String(item?.qty_label || "").trim() || String(item?.sell_label || "").trim()) return "";
  if (item?.included) return "Included";
  return formatMoney(item?.total_price);
}

/** Numeric contribution of a line to quote / dashboard totals. Text amounts are skipped. */
export function lineNumericTotal(item) {
  if (String(item?.total_label || "").trim()) return 0;
  if (String(item?.qty_label || "").trim() || String(item?.sell_label || "").trim()) return 0;
  return Number(item?.total_price || 0);
}
