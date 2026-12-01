import { useMemo, useState } from "react";
import { stripMarkers } from "./richText";
import { periodStart, quoteDate, moneyShort, moneyFull, isSubmittedStatus, isPendingStatus } from "./dashboardMath";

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
    g.value += Number(li.total_price || 0);
    g.count += 1;
    g.quoteIds.add(q.id);
  });
  return [...map.values()]
    .map((g) => ({ name: g.name, value: g.value, count: g.count, quotes: g.quoteIds.size }))
    .sort((a, b) => b.value - a.value || b.count - a.count)
    .slice(0, limit);
}

export default function DashboardInsights({ quotes = [], products = [] }) {
  const [catPeriod, setCatPeriod] = useState("month");
  const [itemDim, setItemDim] = useState("series");
  const now = useMemo(() => new Date(), []);

  const overview = useMemo(() => {
    const sum = (list) => list.reduce((s, q) => s + Number(q.total || 0), 0);
    const nonDraft = quotes.filter((q) => q.status !== "Draft");
    const submitted = nonDraft.filter((q) => isSubmittedStatus(q.status));
    const won = quotes.filter((q) => q.status === "Won");
    const lost = quotes.filter((q) => q.status === "Lost");
    const pending = quotes.filter((q) => isPendingStatus(q.status));
    const drafts = quotes.filter((q) => q.status === "Draft");
    const pct = (n) => (submitted.length ? Math.round((n / submitted.length) * 100) : 0);
    return {
      submitted: { count: submitted.length, value: sum(submitted) },
      won: { count: won.length, value: sum(won), pct: pct(won.length) },
      lost: { count: lost.length, value: sum(lost), pct: pct(lost.length) },
      pending: { count: pending.length, value: sum(pending), pct: pct(pending.length) },
      drafts: drafts.length,
    };
  }, [quotes]);

  // product lookup to resolve a manufacturer for line items (line items have no manufacturer column)
  const productIndex = useMemo(() => {
    const byPart = new Map();
    const byModel = new Map();
    products.forEach((p) => {
      if (!p.manufacturer) return;
      if (p.part_number) byPart.set(String(p.part_number).trim().toLowerCase(), p.manufacturer);
      if (p.model) byModel.set(String(p.model).trim().toLowerCase(), p.manufacturer);
    });
    return { byPart, byModel };
  }, [products]);

  const manufacturerOf = (li) => {
    const pn = String(li.part_number || "").trim().toLowerCase();
    const md = String(li.model || "").trim().toLowerCase();
    if (pn && productIndex.byPart.has(pn)) return productIndex.byPart.get(pn);
    if (md && productIndex.byModel.has(md)) return productIndex.byModel.get(md);
    const m = stripMarkers(li.description || "").match(/manufactured by\s+([^,;\n]+)/i);
    if (!m) return "";
    // "A.O. Smith" keeps its initials; "Raypak. Model X" stops at the sentence end
    return m[1].split(/(?<!\b[A-Z])\.\s+(?=[A-Z][a-z])/)[0].replace(/\.\s*$/, "").trim();
  };

  const linesSince = (start) => {
    const out = [];
    quotes.forEach((q) => {
      if (q.status === "Draft") return;
      const d = quoteDate(q);
      if (!d || d < start || d > now) return;
      (q.line_items || []).forEach((li) => out.push({ q, li }));
    });
    return out;
  };

  const yearLines = useMemo(() => linesSince(periodStart("year", now)), [quotes, now]); // eslint-disable-line react-hooks/exhaustive-deps
  const catLines = useMemo(() => linesSince(periodStart(catPeriod, now)), [quotes, now, catPeriod]); // eslint-disable-line react-hooks/exhaustive-deps

  const categories = groupLines(catLines, (li) => li.item || li.type, 8);
  const vendors = groupLines(yearLines, (li) => li.vendor);
  const manufacturers = groupLines(yearLines, manufacturerOf);
  const items = groupLines(yearLines, (li) => li[itemDim]);
  const year = now.getFullYear();
  const catTotal = categories.reduce((s, c) => s + c.value, 0);

  return (
    <div className="dx-wrap">
      <section className="dx-card" aria-labelledby="dx-overview">
        <div className="dx-head">
          <h2 id="dx-overview">Quote Performance Overview</h2>
          <span className="dx-sub">{quotes.length} quotes in view{overview.drafts ? ` · ${overview.drafts} draft${overview.drafts === 1 ? "" : "s"} not counted` : ""}</span>
        </div>
        <div className="dx-stats">
          <Stat tone="neutral" label="Submitted" count={overview.submitted.count} value={overview.submitted.value} hint="All non-draft quotes" />
          <Stat tone="won" label="Won" count={overview.won.count} value={overview.won.value} pct={overview.won.pct} />
          <Stat tone="lost" label="Lost" count={overview.lost.count} value={overview.lost.value} pct={overview.lost.pct} />
          <Stat tone="pending" label="Pending / Follow-up" count={overview.pending.count} value={overview.pending.value} pct={overview.pending.pct} />
        </div>
      </section>

      <section className="dx-card" aria-labelledby="dx-cat">
        <div className="dx-head">
          <h2 id="dx-cat">Quotes by Category</h2>
          <Segmented label="Category period" value={catPeriod} onChange={setCatPeriod}
            options={[["week", "This week"], ["month", "This month"], ["year", `${year}`]]} />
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
          <div className="dx-head"><h2 id="dx-vendors">Top Vendors</h2><span className="dx-sub">{year} YTD</span></div>
          <RankList rows={vendors} />
        </section>
        <section className="dx-card" aria-labelledby="dx-mfr">
          <div className="dx-head"><h2 id="dx-mfr">Top Manufacturers</h2><span className="dx-sub">{year} YTD</span></div>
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
