import { useMemo, useState } from "react";
import { stripMarkers } from "./richText";
import { periodStart, quoteDate, moneyShort, moneyFull, isSubmittedStatus, isPendingStatus, buildProductIndex, manufacturerOf } from "./dashboardMath";
import { lineNumericTotal } from "./format";

function Stat({ tone, label, count, value, pct, hint }) {
  return (
    <div className={`dx-stat is-${tone}`}>
      <div className="dx-stat-label">{label}</div>
      <div className="dx-stat-count">{count.toLocaleString()}{pct != null && <span className="dx-stat-pct">{pct}%</span>}</div>
      <div className="dx-stat-value" title={moneyFull(value)}>{moneyShort(value)}</div>
      {hint && <div className="dx-stat-hint">{hint}</div>}
    </div>
  );
}

function Segmented({ value, onChange, options, label }) {
  return (
    <div className="dx-seg" role="group" aria-label={label}>
      {options.map(([v, l]) => (
        <button key={v} type="button" className={value === v ? "is-on" : ""} aria-pressed={value === v} onClick={() => onChange(v)}>{l}</button>
      ))}
    </div>
  );
}

function RankList({ rows, empty = "No data yet.", unit = "lines" }) {
  if (!rows.length) return <p className="dx-empty">{empty}</p>;
  const max = Math.max(...rows.map((r) => r.value), 1);
  return (
    <ol className="dx-rank">
      {rows.map((r, i) => (
        <li key={r.name}>
          <span className="dx-rank-n">{i + 1}</span>
          <div className="dx-rank-body">
            <div className="dx-rank-top">
              <span className="dx-rank-name" title={r.name}>{r.name}</span>
              <span className="dx-rank-val" title={moneyFull(r.value)}>{moneyShort(r.value)}</span>
            </div>
            <div className="dx-bar"><span style={{ width: `${Math.max(2, (r.value / max) * 100)}%` }} /></div>
            <div className="dx-rank-sub">{r.quotes} quote{r.quotes === 1 ? "" : "s"} · {r.count} {r.count === 1 ? unit.replace(/s$/, "") : unit}</div>
          </div>
        </li>
      ))}
    </ol>
  );
}

/** Groups line items (from quotes in range) by a key function. */
function groupLines(entries, keyFn, limit = 5) {
  const map = new Map();
  entries.forEach(({ q, li }) => {
    const raw = keyFn(li, q);
    const name = String(raw || "").trim();
    if (!name) return;
    const k = name.toLowerCase();
    if (!map.has(k)) map.set(k, { name, value: 0, count: 0, quoteIds: new Set() });
    const g = map.get(k);
    g.value += lineNumericTotal(li);
    g.count += 1;
    g.quoteIds.add(q.id);
  });
  return [...map.values()]
    .map((g) => ({ name: g.name, value: g.value, count: g.count, quotes: g.quoteIds.size }))
    .sort((a, b) => b.value - a.value || b.count - a.count)
    .slice(0, limit);
}

export default function DashboardInsights({ quotes = [], products = [] }) {
  const now = useMemo(() => new Date(), []);
  const currentYear = now.getFullYear();
  const [selectedYear, setSelectedYear] = useState(String(currentYear));
  const [catPeriod, setCatPeriod] = useState("month");
  const [itemDim, setItemDim] = useState("series");

  const availableYears = useMemo(() => {
    const set = new Set([currentYear]);
    quotes.forEach((q) => {
      const d = quoteDate(q);
      if (d && Number.isFinite(d.getFullYear())) set.add(d.getFullYear());
    });
    return [...set].sort((a, b) => b - a);
  }, [quotes, currentYear]);

  const activeYearNum = selectedYear === "all" ? null : Number(selectedYear);
  const yearLabel = selectedYear === "all"
    ? "All Time"
    : activeYearNum === currentYear
      ? `${currentYear} YTD`
      : String(activeYearNum);

  const scopedQuotes = useMemo(() => {
    if (activeYearNum === null) return quotes;
    return quotes.filter((q) => {
      const d = quoteDate(q);
      return d && d.getFullYear() === activeYearNum;
    });
  }, [quotes, activeYearNum]);

  const overview = useMemo(() => {
    const sum = (list) => list.reduce((s, q) => s + Number(q.total || 0), 0);
    const nonDraft = scopedQuotes.filter((q) => q.status !== "Draft");
    const submitted = nonDraft.filter((q) => isSubmittedStatus(q.status));
    const won = scopedQuotes.filter((q) => q.status === "Won");
    const lost = scopedQuotes.filter((q) => q.status === "Lost");
    const pending = scopedQuotes.filter((q) => isPendingStatus(q.status));
    const drafts = scopedQuotes.filter((q) => q.status === "Draft");
    const pct = (n) => (submitted.length ? Math.round((n / submitted.length) * 100) : 0);
    return {
      submitted: { count: submitted.length, value: sum(submitted) },
      won: { count: won.length, value: sum(won), pct: pct(won.length) },
      lost: { count: lost.length, value: sum(lost), pct: pct(lost.length) },
      pending: { count: pending.length, value: sum(pending), pct: pct(pending.length) },
      drafts: drafts.length,
    };
  }, [scopedQuotes]);

  const scopedEntries = useMemo(() => {
    const out = [];
    scopedQuotes.forEach((q) => {
      (q.line_items || []).forEach((li) => out.push({ q, li }));
    });
    return out;
  }, [scopedQuotes]);

  const catEntries = useMemo(() => {
    if (catPeriod === "year") return scopedEntries;
    const start = periodStart(catPeriod, now);
    const out = [];
    quotes.forEach((q) => {
      const d = quoteDate(q);
      if (!d || d < start) return;
      (q.line_items || []).forEach((li) => out.push({ q, li }));
    });
    return out;
  }, [quotes, scopedEntries, catPeriod, now]);

  const categories = useMemo(
    () => groupLines(catEntries, (li) => li.item || "Uncategorized", 8),
    [catEntries]
  );
  const catTotal = useMemo(() => categories.reduce((s, c) => s + c.value, 0), [categories]);

  const productIndex = useMemo(() => buildProductIndex(products), [products]);
  const vendors = useMemo(() => groupLines(scopedEntries, (li) => li.vendor), [scopedEntries]);
  const manufacturers = useMemo(
    () => groupLines(scopedEntries, (li) => manufacturerOf(li, productIndex, stripMarkers)),
    [scopedEntries, productIndex]
  );
  const items = useMemo(() => groupLines(scopedEntries, (li) => li[itemDim]), [scopedEntries, itemDim]);

  const yearOptions = useMemo(() => [
    ["all", "All Time"],
    ...availableYears.map((y) => [String(y), String(y)]),
  ], [availableYears]);

  return (
    <div className="dx-wrap" aria-label="Dashboard insights">
      <section className="dx-card" aria-labelledby="dx-perf">
        <div className="dx-head">
          <div>
            <h2 id="dx-perf">Quote Performance Overview</h2>
            <span className="dx-sub">
              {yearLabel} · {scopedQuotes.length} quote{scopedQuotes.length === 1 ? "" : "s"} in view
              {overview.drafts ? ` · ${overview.drafts} draft${overview.drafts === 1 ? "" : "s"} not counted` : ""}
            </span>
          </div>
          <Segmented label="Year filter" value={selectedYear} onChange={setSelectedYear} options={yearOptions} />
        </div>
        <div className="dx-stats">
          <Stat tone="neutral" label="Submitted" {...overview.submitted} hint="All non-draft quotes" />
          <Stat tone="won" label="Won" {...overview.won} />
          <Stat tone="lost" label="Lost" {...overview.lost} />
          <Stat tone="pending" label="Pending / Follow-up" {...overview.pending} />
        </div>
      </section>

      <section className="dx-card" aria-labelledby="dx-cat">
        <div className="dx-head">
          <h2 id="dx-cat">Quotes by Category</h2>
          <Segmented
            label="Category period"
            value={catPeriod}
            onChange={setCatPeriod}
            options={[["week", "This week"], ["month", "This month"], ["year", yearLabel]]}
          />
        </div>
        {categories.length ? (
          <div className="dx-cat-grid">
            {categories.map((c) => (
              <div className="dx-cat" key={c.name}>
                <div className="dx-cat-top">
                  <span className="dx-cat-name">{c.name}</span>
                  <span className="dx-cat-val" title={moneyFull(c.value)}>{moneyShort(c.value)}</span>
                </div>
                <div className="dx-bar"><span style={{ width: `${catTotal ? Math.max(2, (c.value / catTotal) * 100) : 2}%` }} /></div>
                <div className="dx-rank-sub">{c.quotes} quote{c.quotes === 1 ? "" : "s"} · {c.count} line{c.count === 1 ? "" : "s"} · {catTotal ? Math.round((c.value / catTotal) * 100) : 0}%</div>
              </div>
            ))}
          </div>
        ) : <p className="dx-empty">No line items in this period.</p>}
      </section>

      <div className="dx-three">
        <section className="dx-card" aria-labelledby="dx-vendors">
          <div className="dx-head"><h2 id="dx-vendors">Top Vendors</h2><span className="dx-sub">{yearLabel}</span></div>
          <RankList rows={vendors} />
        </section>
        <section className="dx-card" aria-labelledby="dx-mfr">
          <div className="dx-head"><h2 id="dx-mfr">Top Manufacturers</h2><span className="dx-sub">{yearLabel}</span></div>
          <RankList rows={manufacturers} />
        </section>
        <section className="dx-card" aria-labelledby="dx-items">
          <div className="dx-head">
            <h2 id="dx-items">Top {itemDim === "series" ? "Series" : itemDim === "model" ? "Models" : "Part Numbers"}</h2>
            <Segmented label="Group by" value={itemDim} onChange={setItemDim}
              options={[["series", "Series"], ["model", "Model"], ["part_number", "Part #"]]} />
          </div>
          <RankList rows={items} />
        </section>
      </div>
    </div>
  );
}
