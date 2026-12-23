/* Angelos Monitor engine, ACM-1 draft 0.1.
   Runs entirely in the browser (or Node for tests). No network access. */
(function (root) {
  "use strict";
  const VERSION = "monitor 0.5 · ACM-1 draft 0.1";

  // ---------- CSV ----------
  function parseCSV(text) {
    if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
    const first = text.slice(0, text.indexOf("\n") > 0 ? text.indexOf("\n") : text.length);
    const cands = [",", ";", "\t", "|"];
    let delim = ",", best = -1;
    for (const c of cands) { const n = first.split(c).length; if (n > best) { best = n; delim = c; } }
    const rows = []; let row = [], f = "", q = false, i = 0; const L = text.length;
    while (i < L) {
      const ch = text[i];
      if (q) {
        if (ch === '"') { if (text[i + 1] === '"') { f += '"'; i += 2; continue; } q = false; i++; continue; }
        f += ch; i++; continue;
      }
      if (ch === '"') { q = true; i++; continue; }
      if (ch === delim) { row.push(f); f = ""; i++; continue; }
      if (ch === "\r") { i++; continue; }
      if (ch === "\n") { row.push(f); rows.push(row); row = []; f = ""; i++; continue; }
      f += ch; i++;
    }
    if (f !== "" || row.length) { row.push(f); rows.push(row); }
    while (rows.length && rows[rows.length - 1].every(v => v.trim() === "")) rows.pop();
    if (!rows.length) throw new Error("The file is empty.");
    const header = rows[0].map(h => h.trim());
    return { header, rows: rows.slice(1), delim };
  }

  // ---------- periods ----------
  const MON = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
  const SHORT_DATE = /^(\d{1,2})([\/.-])(\d{1,2})[\/.-](\d{4}|\d{2})(?:[ T].*)?$/;
  const yy = y => y.length === 2 ? String(+y + (+y < 70 ? 2000 : 1900)) : y;
  const ym = (y, m) => +m >= 1 && +m <= 12 ? yy(String(y)) + "-" + String(+m).padStart(2, "0") : null;
  /* order: "dmy" (15/03/2024) or "mdy" (03/15/2024); only matters for dates written with the year last */
  function toPeriod(v, order) {
    v = (v || "").trim();
    if (!v) return null;
    let m;
    if ((m = v.match(/^(\d{4})[-\/.](\d{1,2})(?:[-\/.]\d{1,2})?(?:[ T].*)?$/))) return ym(m[1], m[2]);
    if ((m = v.match(SHORT_DATE))) return ym(m[4], order === "mdy" ? m[1] : m[3]);
    if ((m = v.match(/^(\d{1,2})[\/.-](\d{4})$/))) return ym(m[2], m[1]);
    if ((m = v.match(/^(?:\d{1,2}[ -])?([A-Za-z]{3,9})\.?[ -](?:\d{1,2}, ?)?(\d{4}|\d{2})$/)) && MON[m[1].slice(0, 3).toLowerCase()]) return ym(m[2], MON[m[1].slice(0, 3).toLowerCase()]);
    if ((m = v.match(/^(\d{4})(\d{2})(\d{2})?$/))) return ym(m[1], m[2]);
    if (/^\d{5}(\.\d+)?$/.test(v) && +v > 20000 && +v < 80000) { const d = new Date(Math.round((+v - 25569) * 86400000)); return d.toISOString().slice(0, 7); } // Excel date serial
    return v; // already a period label such as 2024Q1
  }
  /* Work out whether a column writes day or month first. Never guesses silently: returns "ask" when the file cannot settle it. */
  function dateOrder(values) {
    const A = new Set(), B = new Set(); let dot = false;
    for (const v of values) { const m = String(v == null ? "" : v).trim().match(SHORT_DATE); if (m) { A.add(+m[1]); B.add(+m[3]); if (m[2] === ".") dot = true; } }
    if (!A.size) return "none";
    const a = Math.max(...A) > 12, b = Math.max(...B) > 12;
    if (a && b) return "mixed";
    if (a) return "dmy";
    if (b) return "mdy";
    if (dot) return "dmy";                               // 01.03.2024 is always day first
    if (A.size === 1 && B.size > 1) return "dmy";        // 01/01, 01/02, 01/03: the first of each month
    if (B.size === 1 && A.size > 1) return "mdy";
    return "ask";
  }
  // ---------- numbers ----------
  const clean = v => String(v == null ? "" : v).trim().replace(/[\s\u00a0\u202f'’]/g, "");
  /* "." or "," as the decimal mark, or "mixed" when the column contradicts itself. A semicolon file with commas is decimal comma. */
  function decimalMark(values, delim) {
    let dot = 0, com = 0, unsure = 0;
    for (const raw of values) {
      const v = clean(raw); if (!/^-?[\d.,]+$/.test(v)) continue;
      const c = v.split(",").length - 1, d = v.split(".").length - 1;
      if (c && d) { v.lastIndexOf(",") > v.lastIndexOf(".") ? com++ : dot++; }
      else if (c > 1) dot++;
      else if (d > 1) com++;
      else if (c) { const t = v.split(","); (/^-?0?$/.test(t[0]) || t[1].length !== 3) ? com++ : unsure++; }
      else if (d) { const t = v.split("."); if (/^-?0?$/.test(t[0]) || t[1].length !== 3) dot++; }
    }
    if (dot && com) return "mixed";
    if (com) return ",";
    return !dot && unsure && delim === ";" ? "," : ".";
  }
  function toNumber(v, dec) {
    v = clean(v); if (v === "") return NaN;
    return Number(dec === "," ? v.replace(/\./g, "").replace(",", ".") : v.replace(/,/g, ""));
  }
  const MONTHS = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
  function label(p) { const m = /^(\d{4})-(\d{2})$/.exec(p); return m ? MONTHS[+m[2] - 1] + " " + m[1] : p; }

  // ---------- statistics ----------
  function quantileCuts(sorted, k) {
    const cuts = [];
    for (let j = 1; j < k; j++) {
      const pos = (sorted.length - 1) * j / k, lo = Math.floor(pos), hi = Math.ceil(pos);
      cuts.push(sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo));
    }
    return [...new Set(cuts)];
  }
  function bin(x, cuts) { let lo = 0, hi = cuts.length; while (lo < hi) { const m = (lo + hi) >> 1; if (x <= cuts[m]) hi = m; else lo = m + 1; } return lo; }
  function shares(xs, cuts) { const c = new Array(cuts.length + 1).fill(0); for (const x of xs) c[bin(x, cuts)]++; return c.map(v => v / xs.length); }
  // 95th percentile of chi-square with df degrees of freedom (Wilson–Hilferty); same formula in the Platform's Python engine
  function chi2q95(df) { const a = 2 / (9 * df); return df * Math.pow(1 - a + 1.6448536269514722 * Math.sqrt(a), 3); }
  // PSI a month can reach by chance alone, with no real shift: about chi2(k-1) x (1/n_baseline + 1/n_month)
  function psiChance(k, nBase, n) { return chi2q95(k - 1) * (1 / nBase + 1 / n); }
  function psi(base, cur) { let s = 0; for (let i = 0; i < base.length; i++) { const b = Math.max(base[i], 1e-4), c = Math.max(cur[i], 1e-4); s += (c - b) * Math.log(c / b); } return s; }

  // AUC where "good" should receive the higher risk-adjusted value. s = orientated score (higher = safer).
  function aucKs(s, y) {
    const idx = s.map((v, i) => i).sort((a, b) => s[a] - s[b]);
    let nB = 0, nG = 0; for (const v of y) v ? nB++ : nG++;
    if (!nB || !nG) return null;
    // rank sum of goods (average ranks for ties)
    let r = 0, i = 0, rankSumG = 0, cb = 0, cg = 0, ks = 0;
    while (i < idx.length) {
      let j = i; while (j + 1 < idx.length && s[idx[j + 1]] === s[idx[i]]) j++;
      const avg = (i + j + 2) / 2;
      for (let k = i; k <= j; k++) { if (y[idx[k]]) cb++; else { cg++; rankSumG += avg; } }
      ks = Math.max(ks, Math.abs(cb / nB - cg / nG));
      i = j + 1;
    }
    const auc = (rankSumG - nG * (nG + 1) / 2) / (nG * nB);
    const q1 = auc / (2 - auc), q2 = 2 * auc * auc / (1 + auc);
    const se = Math.sqrt((auc * (1 - auc) + (nG - 1) * (q1 - auc * auc) + (nB - 1) * (q2 - auc * auc)) / (nG * nB));
    return { auc, gini: 2 * auc - 1, giniSE: 2 * se, ks, nBad: nB, nGood: nG };
  }

  // ---------- thresholds (ACM-1 draft 0.1) ----------
  const T = {
    dq: { amber: 0.01, red: 0.05 },
    psi: { amber: 0.10, red: 0.25 },
    gini: { amber: 0.05, red: 0.10 },           // absolute drop from baseline, in Gini units
    cal: { amber: [0.90, 1.11], red: [0.80, 1.25] }, // actual / expected, only when significant
    air: { amber: 0.80, red: 0.70 },            // lowest / highest approval rate across segments
    minRows: 100, minClass: 30
  };
  const RANK = { green: 0, amber: 1, red: 2, na: -1 };
  const worst = a => a.reduce((w, s) => RANK[s] > RANK[w] ? s : w, "na");

  // ---------- main ----------
  /* cfg: {score, outcome, period, segment?, scoreType:'points'|'pd', higherIsSafer:bool, baselineEnd, threshold?, dateOrder?:'dmy'|'mdy'} */
  function run(parsed, cfg) {
    const H = parsed.header, col = n => H.indexOf(n);
    const ci = col(cfg.score), oi = col(cfg.outcome), pi = col(cfg.period), si = cfg.segment ? col(cfg.segment) : -1;
    const inCols = (cfg.inputs || []).map(n => ({ name: n, i: col(n) })).filter(x => x.i >= 0 && x.name !== cfg.score && x.name !== cfg.outcome && x.name !== cfg.period);
    if (ci < 0 || pi < 0) throw new Error("Choose the score and date columns.");
    const pd = cfg.scoreType === "pd";
    const safer = pd ? false : !!cfg.higherIsSafer;
    const issues = { badScore: 0, badOutcome: 0, badPeriod: 0, pdRange: 0 };
    let order = dateOrder(parsed.rows.map(r => r[pi]));
    if (order === "mixed") throw new Error(`The dates in “${cfg.period}” mix day-first and month-first. Write them as YYYY-MM-DD and try again.`);
    if (order !== "none" && (cfg.dateOrder === "dmy" || cfg.dateOrder === "mdy")) order = cfg.dateOrder;
    if (order === "ask") throw new Error(`Dates such as ${String(parsed.rows.map(r => r[pi]).find(v => v && SHORT_DATE.test(String(v).trim()))).trim()} could be day first or month first. Choose which.`);
    const dec = decimalMark(parsed.rows.map(r => r[ci]), parsed.delim);
    if (dec === "mixed") throw new Error(`The numbers in “${cfg.score}” use both a comma and a point as the decimal mark. Use one and try again.`);
    const thr = cfg.threshold == null || String(cfg.threshold).trim() === "" ? NaN : toNumber(cfg.threshold, /^-?\d*,\d+$/.test(clean(cfg.threshold)) && !/^-?[1-9]\d{0,2},\d{3}$/.test(clean(cfg.threshold)) ? "," : /\./.test(clean(cfg.threshold)) ? "." : dec);
    const inDec = inCols.map(c => { const d = decimalMark(parsed.rows.map(r => r[c.i]), parsed.delim); return d === "mixed" ? null : d; });
    const canon = (v, d) => { v = (v == null ? "" : String(v)).trim(); if (d == null || !/[,\s'’]/.test(v) || !/^-?[\d.,\s'’]+$/.test(v)) return v; const n = toNumber(v, d); return isFinite(n) ? String(n) : v; };
    const recs = [];
    for (const r of parsed.rows) {
      const p = toPeriod(r[pi], order); if (!p) { issues.badPeriod++; continue; }
      const x = toNumber(r[ci], dec);
      let y = null;
      if (oi >= 0) {
        const o = (r[oi] || "").trim().toLowerCase();
        if (o === "1" || o === "1.0" || o === "true" || o === "yes" || o === "bad") y = 1;
        else if (o === "0" || o === "0.0" || o === "false" || o === "no" || o === "good") y = 0;
        else if (o !== "" && o !== "na" && o !== "nan" && o !== "null") issues.badOutcome++;
      }
      const iv = inCols.map((c, k) => canon(r[c.i], inDec[k]));
      if (!isFinite(x)) { issues.badScore++; recs.push({ p, x: NaN, y, iv, g: si >= 0 ? (r[si] || "").trim() || "(blank)" : null }); continue; }
      if (pd && (x < 0 || x > 1)) issues.pdRange++;
      recs.push({ p, x, y, iv, g: si >= 0 ? (r[si] || "").trim() || "(blank)" : null });
    }
    const periods = [...new Set(recs.map(r => r.p))].sort();
    if (periods.length < 2) throw new Error("Need at least two months of data to compare.");
    const bEnd = cfg.baselineEnd || periods[Math.max(0, Math.floor(periods.length / 3) - 1)];
    const isBase = p => p <= bEnd;
    const good = recs.filter(r => isFinite(r.x));
    const o = r => safer ? r.x : -r.x;  // orientated: higher = safer
    const base = good.filter(r => isBase(r.p));
    if (base.length < T.minRows) throw new Error(`The baseline (up to ${label(bEnd)}) has only ${base.length} usable rows; choose a later baseline end.`);
    const bs = base.map(r => r.x).sort((a, b) => a - b);
    const cuts = quantileCuts(bs, 10);
    const bShare = shares(base.map(r => r.x), cuts);
    // baseline bad rate per band (for expected bad rate on points scores)
    const bandN = new Array(cuts.length + 1).fill(0), bandB = new Array(cuts.length + 1).fill(0);
    for (const r of base) if (r.y !== null) { const k = bin(r.x, cuts); bandN[k]++; bandB[k] += r.y; }
    const bandRate = bandN.map((n, k) => n ? bandB[k] / n : null);
    const baseKnown = base.filter(r => r.y !== null);
    const baseBadRate = baseKnown.length ? baseKnown.reduce((s, r) => s + r.y, 0) / baseKnown.length : null;
    const bPerf = baseKnown.length ? aucKs(baseKnown.map(o), baseKnown.map(r => r.y)) : null;
    const approve = r => cfg.threshold == null || cfg.threshold === "" ? null : (safer ? r.x >= thr : r.x <= thr);

    const out = [];
    for (const p of periods) {
      const all = recs.filter(r => r.p === p), rs = all.filter(r => isFinite(r.x));
      const row = { period: p, label: label(p), baseline: isBase(p), n: all.length, nScored: rs.length };
      row.dq = all.length ? (all.length - rs.length) / all.length : 0;
      row.dqStatus = row.dq >= T.dq.red ? "red" : row.dq >= T.dq.amber ? "amber" : "green";
      row.meanScore = rs.length ? rs.reduce((s, r) => s + r.x, 0) / rs.length : null;
      if (rs.length >= T.minRows) {
        row.shares = shares(rs.map(r => r.x), cuts);
        row.psi = psi(bShare, row.shares);
        row.psiStatus = row.baseline ? "na" : row.psi >= T.psi.red ? "red" : row.psi >= T.psi.amber ? "amber" : "green";
        row.psiChance = psiChance(bShare.length, base.length, rs.length);
        row.psiNoise = (row.psiStatus === "amber" || row.psiStatus === "red") && row.psi < row.psiChance;
      } else { row.psi = null; row.psiStatus = "na"; }
      const known = rs.filter(r => r.y !== null);
      row.nKnown = known.length;
      row.badRate = known.length ? known.reduce((s, r) => s + r.y, 0) / known.length : null;
      const perf = known.length ? aucKs(known.map(o), known.map(r => r.y)) : null;
      if (perf && perf.nBad >= T.minClass && perf.nGood >= T.minClass) {
        row.gini = perf.gini; row.giniSE = perf.giniSE; row.ks = perf.ks;
        const drop = bPerf ? bPerf.gini - perf.gini : null;
        row.giniDrop = drop;
        const sig = drop != null && drop > 1.96 * Math.sqrt(perf.giniSE ** 2 + bPerf.giniSE ** 2);
        row.giniSig = sig;
        row.giniStatus = row.baseline || drop == null ? "na" : sig && drop >= T.gini.red ? "red" : sig && drop >= T.gini.amber ? "amber" : "green";
      } else { row.gini = null; row.giniStatus = "na"; }
      // expected bad rate
      if (known.length >= T.minRows) {
        let E;
        if (pd) E = known.reduce((s, r) => s + r.x, 0) / known.length;
        else { let s = 0, n = 0; for (const r of known) { const br = bandRate[bin(r.x, cuts)]; if (br !== null) { s += br; n++; } } E = n ? s / n : null; }
        if (E && E > 0 && E < 1) {
          row.expected = E; row.ae = row.badRate / E;
          const z = (row.badRate - E) / Math.sqrt(E * (1 - E) / known.length); row.z = z;
          const sig = Math.abs(z) >= 1.96, out_ = (b) => row.ae < b[0] || row.ae > b[1];
          row.calStatus = (row.baseline && !pd) ? "na" : sig && out_(T.cal.red) ? "red" : sig && out_(T.cal.amber) ? "amber" : "green";
        } else row.calStatus = "na";
      } else row.calStatus = "na";
      // segments
      if (si >= 0) {
        const segs = {};
        for (const r of rs) { (segs[r.g] = segs[r.g] || { n: 0, appr: 0, bad: 0, known: 0 }); const s = segs[r.g]; s.n++; const a = approve(r); if (a) s.appr++; if (r.y !== null) { s.known++; s.bad += r.y; } }
        row.segments = segs;
        if (cfg.threshold !== "" && cfg.threshold != null) {
          const big = Object.values(segs).filter(s => s.n >= 50), rates = big.map(s => s.appr / s.n);
          if (rates.length >= 2 && Math.max(...rates) > 0) {
            row.air = Math.min(...rates) / Math.max(...rates);
            row.airStatus = row.air < T.air.red ? "red" : row.air < T.air.amber ? "amber" : "green";
            // do approval rates really differ across ALL segments, or could the gap be chance? Pearson chi-square test of
            // homogeneity, df = segments - 1. Testing all segments at once avoids the false alarms of comparing only the extremes.
            const N = big.reduce((s, x) => s + x.n, 0), A = big.reduce((s, x) => s + x.appr, 0), pp = A / N;
            let chi = 0;
            if (pp > 0 && pp < 1) for (const x of big) { const ea = x.n * pp, er = x.n * (1 - pp); chi += (x.appr - ea) ** 2 / ea + (x.n - x.appr - er) ** 2 / er; }
            row.airChi = chi; row.airChiCrit = chi2q95(big.length - 1);
            row.airNoise = (row.airStatus === "amber" || row.airStatus === "red") && chi < row.airChiCrit;
          } else row.airStatus = "na";
        } else row.airStatus = "na";
      } else row.airStatus = "na";
      if (cfg.threshold !== "" && cfg.threshold != null && rs.length) row.approval = rs.filter(approve).length / rs.length;
      out.push(row);
    }

    // ---- input stability (diagnostic: which inputs moved) ----
    const inputs = inCols.map((c, k) => {
      const bv = recs.filter(r => isBase(r.p)).map(r => r.iv[k]);
      const nonEmpty = bv.filter(v => v !== ""), nums = nonEmpty.map(Number).filter(isFinite);
      const numeric = nonEmpty.length > 0 && nums.length / nonEmpty.length >= 0.95 && new Set(nums).size > 10;
      if (!numeric && new Set(nonEmpty).size > Math.max(50, 0.5 * nonEmpty.length)) return null; // an identifier, not an input
      let key;
      if (numeric) {
        const icuts = quantileCuts(nums.sort((a, b) => a - b), 10);
        key = v => v === "" || !isFinite(+v) ? "missing" : "b" + bin(+v, icuts);
      } else {
        const cnt = {}; for (const v of bv) cnt[v] = (cnt[v] || 0) + 1;
        const top = new Set(Object.entries(cnt).sort((a, b) => b[1] - a[1]).slice(0, 12).map(e => e[0]));
        key = v => top.has(v) ? "c" + v : "other";
      }
      const dist = vals => { const d = {}; for (const v of vals) { const kk = key(v); d[kk] = (d[kk] || 0) + 1; } for (const kk in d) d[kk] /= vals.length; return d; };
      const bd = dist(bv);
      const rows = periods.map(p => {
        const vals = recs.filter(r => r.p === p).map(r => r.iv[k]);
        if (vals.length < T.minRows) return { period: p, csi: null, status: "na" };
        const cd = dist(vals), keys = new Set([...Object.keys(bd), ...Object.keys(cd)]);
        let v = 0; for (const kk of keys) { const b = Math.max(bd[kk] || 0, 1e-4), c = Math.max(cd[kk] || 0, 1e-4); v += (c - b) * Math.log(c / b); }
        return { period: p, csi: v, status: isBase(p) ? "na" : v >= T.psi.red ? "red" : v >= T.psi.amber ? "amber" : "green" };
      });
      const last = [...rows].reverse().find(x => x.csi != null && !isBase(x.period));
      return { name: c.name, type: numeric ? "numeric" : "category", rows, latest: last ? last.csi : null, latestStatus: last ? last.status : "na" };
    }).filter(Boolean).sort((a, b) => (b.latest || 0) - (a.latest || 0));

    // ---- calibration by score band, latest month with enough outcomes ----
    let bands = null;
    const calRow = [...out].reverse().find(r => !r.baseline && r.expected != null) || [...out].reverse().find(r => r.expected != null);
    if (calRow) {
      const known = recs.filter(r => r.p === calRow.period && isFinite(r.x) && r.y !== null);
      const br = cuts.map((c, i) => i).concat([cuts.length]).map(k => ({ k, n: 0, bad: 0, exp: 0 }));
      for (const r of known) { const k = bin(r.x, cuts), b = br[k]; b.n++; b.bad += r.y; b.exp += pd ? r.x : (bandRate[k] ?? 0); }
      bands = { period: calRow.period, label: label(calRow.period), rows: br.map(b => ({ band: b.k, from: b.k === 0 ? null : cuts[b.k - 1], to: b.k === cuts.length ? null : cuts[b.k], n: b.n, actual: b.n ? b.bad / b.n : null, expected: b.n ? b.exp / b.n : null })) };
    }

    const after = out.filter(r => !r.baseline);
    const lastWith = k => [...after].reverse().find(r => r[k] !== "na" && r[k] !== undefined);
    const checks = [
      { id: "ACM-1 M1", name: "Data quality", key: "dqStatus", row: after[after.length - 1], value: r => r.dq === 0 ? "Every row has a usable score" : pct(r.dq) + " of rows unscored" },
      { id: "ACM-1 M2", name: "Population stability", key: "psiStatus", row: lastWith("psiStatus"), value: r => "PSI " + r.psi.toFixed(3) },
      { id: "ACM-1 M3", name: "Rank-ordering", key: "giniStatus", row: lastWith("giniStatus"), value: r => `Gini ${(r.gini * 100).toFixed(1)} vs ${(bPerf.gini * 100).toFixed(1)} at baseline` },
      { id: "ACM-1 M4", name: "Calibration", key: "calStatus", row: lastWith("calStatus"), value: r => `actual ${pct(r.badRate)} vs expected ${pct(r.expected)} (×${r.ae.toFixed(2)})` },
      { id: "ACM-1 M5", name: "Fair access", key: "airStatus", row: lastWith("airStatus"), value: r => `lowest approval rate is ${(r.air * 100).toFixed(0)}% of highest` }
    ].map(c => ({ ...c, status: c.row ? c.row[c.key] : "na", value: c.row ? c.value(c.row) : "not enough data", period: c.row ? c.row.label : "", note: c.row ? chanceNote(c.id, c.row) : "" }));
    // first month each check went red/amber
    for (const c of checks) {
      const f = after.find(r => r[c.key] === "amber" || r[c.key] === "red");
      c.firstFlag = f ? f.label : null;
    }
    const overall = worst(checks.map(c => c.status));
    return {
      version: VERSION, cfg: { ...cfg, baselineEnd: bEnd }, thresholds: T, issues, readAs: { dates: order === "none" ? "year first or labels" : order === "mdy" ? "month/day/year" : "day/month/year", decimalMark: dec },
      rows: out, cuts, baseShare: bShare, baseBadRate, baseGini: bPerf ? bPerf.gini : null, baseGiniSE: bPerf ? bPerf.giniSE : null,
      nRows: recs.length, nBaseline: base.length, firstPeriod: periods[0], lastPeriod: periods[periods.length - 1],
      checks, overall, inputs, bands
    };
  }
  function chanceNote(id, r) {
    if (id === "ACM-1 M2" && r.psiNoise) return `May be chance: with ${r.nScored.toLocaleString("en-US")} rows this month, a PSI up to ${r.psiChance.toFixed(3)} can arise with no real shift.`;
    if (id === "ACM-1 M5" && r.airNoise) return "May be chance: approval rates across segments do not differ significantly at this sample size (chi-square test, 5%).";
    return "";
  }
  function pct(x) { return x == null ? "–" : (x * 100).toFixed(x < 0.1 ? 2 : 1) + "%"; }

  const api = { parseCSV, toPeriod, dateOrder, decimalMark, toNumber, label, run, psi, psiChance, chi2q95, aucKs, quantileCuts, VERSION, T, pct };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.AngelosEngine = api;
})(typeof self !== "undefined" ? self : this);
