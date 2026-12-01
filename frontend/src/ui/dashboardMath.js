export const SUBMITTED_EXCLUDED = new Set(["Draft"]);
export const PENDING_STATUSES = new Set([
  "Not Started", "In Progress", "Bid Submitted", "Bid Submitted - to Sales", "Pending Instruction from Sales",
]);

export function isSubmittedStatus(status) {
  return !SUBMITTED_EXCLUDED.has(status);
}
export function isPendingStatus(status) {
  return PENDING_STATUSES.has(status);
}

/** Quote date (ISO yyyy-mm-dd) with created_at (mm/dd/yyyy) as fallback, as a local Date. */
export function quoteDate(q) {
  const iso = String(q.date || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return new Date(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]));
  const us = String(q.created_at || "").match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  if (us) return new Date(Number(us[3]), Number(us[1]) - 1, Number(us[2]));
  return null;
}

export function periodStart(period, now = new Date()) {
  if (period === "week") {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    d.setDate(d.getDate() - d.getDay());
    return d;
  }
  if (period === "month") return new Date(now.getFullYear(), now.getMonth(), 1);
  return new Date(now.getFullYear(), 0, 1);
}

export function moneyShort(v) {
  const n = Number(v || 0);
  const a = Math.abs(n);
  if (a >= 1e6) return `$${(n / 1e6).toFixed(a >= 1e7 ? 1 : 2)}M`;
  if (a >= 1e3) return `$${(n / 1e3).toFixed(a >= 1e5 ? 0 : 1)}K`;
  return `$${n.toFixed(0)}`;
}
export function moneyFull(v) {
  return Number(v || 0).toLocaleString("en-US", { style: "currency", currency: "USD" });
}
