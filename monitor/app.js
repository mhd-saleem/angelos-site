/* Angelos Monitor interface. Everything happens on this device. */
(function () {
  "use strict";
  const E = window.AngelosEngine, $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
  let parsed = null, fileInfo = null, result = null;
  const WORD = { green: "Pass", amber: "Watch", red: "Breach", na: "Not enough data" };
  const ICON = { green: "●", amber: "▲", red: "■", na: "○" };
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const pct = E.pct;

  // ---------- loading ----------
  async function sha256(buf) {
    if (!crypto.subtle) return "unavailable";
    const h = await crypto.subtle.digest("SHA-256", buf);
    return [...new Uint8Array(h)].map(b => b.toString(16).padStart(2, "0")).join("");
  }
  async function loadText(text, name, size, buf, sample) {
    try {
      $("#lmsg").textContent = "Reading…";
      await new Promise(r => setTimeout(r, 20));
      parsed = E.parseCSV(text);
      fileInfo = { name, size, rows: parsed.rows.length, sha256: await sha256(buf || new TextEncoder().encode(text)), sample: !!sample };
      $("#lmsg").innerHTML = `<b>${esc(name)}</b> · ${parsed.rows.length.toLocaleString("en-US")} rows · ${parsed.header.length} columns`;
      mapping(sample);
    } catch (e) { $("#lmsg").textContent = e.message; }
  }
  async function loadXLSX(buf, name, size) {
    try {
      $("#lmsg").textContent = "Opening the workbook…";
      await new Promise(r => setTimeout(r, 20));
      parsed = await window.AngelosXLSX.readXLSX(buf);
      fileInfo = { name, size, rows: parsed.rows.length, sha256: await sha256(buf), sample: false, sheet: parsed.sheet };
      $("#lmsg").innerHTML = `<b>${esc(name)}</b> · sheet “${esc(parsed.sheet)}” · ${parsed.rows.length.toLocaleString("en-US")} rows · ${parsed.header.length} columns`;
      mapping(false);
    } catch (e) { $("#lmsg").textContent = e.message; }
  }
  function readFile(f) {
    if (!f) return;
    if (f.size > 200 * 1024 * 1024) { $("#lmsg").textContent = "This file is over 200 MB. Use a sample of up to a few hundred thousand rows."; return; }
    if (/\.xls$/i.test(f.name)) { $("#lmsg").textContent = "This is the old .xls format. Open it in Excel and save it as .xlsx or CSV."; return; }
    const r = new FileReader();
    r.onload = () => { const buf = r.result; if (/\.xlsx$/i.test(f.name) || (new Uint8Array(buf)[0] === 0x50 && new Uint8Array(buf)[1] === 0x4b)) loadXLSX(buf, f.name, f.size); else loadText(new TextDecoder().decode(buf), f.name, f.size, buf, false); };
    r.readAsArrayBuffer(f);
  }
  $("#file").addEventListener("change", e => readFile(e.target.files[0]));
  const dz = $("#drop");
  ["dragenter", "dragover"].forEach(t => dz.addEventListener(t, e => { e.preventDefault(); dz.classList.add("over"); }));
  ["dragleave", "drop"].forEach(t => dz.addEventListener(t, e => { e.preventDefault(); dz.classList.remove("over"); }));
  dz.addEventListener("drop", e => readFile(e.dataTransfer.files[0]));
  const SAMPLES = {
    nw: { src: "sample.js", v: "ANGELOS_SAMPLE", name: "northwind-personal-loans-simulated.csv", score: "bureau_score", type: "hi", out: "dpd30_3m", seg: "gender", cut: "600", base: "2026-06" },
    mf: { src: "sample-mfi.js", v: "ANGELOS_SAMPLE_MFI", name: "sahyadri-microfinance-simulated.csv", score: "pd_model", type: "pd", out: "dpd30_3m", seg: "state", cut: "0.06", base: "2026-03" }
  };
  let SAMPLE = null;
  document.querySelectorAll("[data-sample]").forEach(b => b.addEventListener("click", () => {
    const S = SAMPLES[b.dataset.sample]; SAMPLE = S;
    const go = () => loadText(window[S.v], S.name, window[S.v].length, null, true);
    if (window[S.v]) return go();
    $("#lmsg").textContent = "Loading the sample…";
    const sc = document.createElement("script"); sc.src = S.src; sc.onload = go; document.head.appendChild(sc);
  }));

  // ---------- mapping ----------
  function guess(re) { return parsed.header.find(h => re.test(h)) || ""; }
  function opts(sel, list, val, blank) {
    sel.innerHTML = (blank ? `<option value="">${blank}</option>` : "") + list.map(h => `<option${h === val ? " selected" : ""}>${esc(h)}</option>`).join("");
  }
  function mapping(sample) {
    const H = parsed.header;
    opts($("#mDate"), H, guess(/date|month|period|disburs|applic|originat|vintage|booked|opened|time/i));
    opts($("#mScore"), H, guess(/score|fico|vantage|pd|prob|rating|grade/i));
    opts($("#mOut"), H, guess(/default|bad|dpd|delinq|arrear|charge.?off|charged|write.?off|target|outcome|label|npa|npl/i), "No outcomes yet");
    opts($("#mSeg"), H, sample ? SAMPLE.seg : "", "No segment check");
    if (sample) { $("#mScore").value = SAMPLE.score; $("#mType").value = SAMPLE.type; $("#mOut").value = SAMPLE.out; $("#mCut").value = SAMPLE.cut; }
    else { $("#mCut").value = ""; autoType(); }
    order();
    inputsList(sample);
    if (sample) $("#mBase").value = SAMPLE.base;
    $("#map").hidden = false; $("#map").scrollIntoView({ behavior: "smooth", block: "start" });
  }
  function autoType() {
    const i = parsed.header.indexOf($("#mScore").value); let lo = Infinity, hi = -Infinity;
    const dec = E.decimalMark(parsed.rows.map(r => r[i]), parsed.delim);
    for (const r of parsed.rows.slice(0, 2000)) { const x = E.toNumber(r[i], dec); if (isFinite(x)) { lo = Math.min(lo, x); hi = Math.max(hi, x); } }
    if (lo >= 0 && hi <= 1) $("#mType").value = "pd";
  }
  // Day first or month first: worked out from the file when it can be, asked when it cannot.
  function order() {
    const i = parsed.header.indexOf($("#mDate").value), o = E.dateOrder(parsed.rows.map(r => r[i]));
    $("#mOrdW").hidden = o === "none" || o === "mixed";
    $("#mOrd").value = o === "dmy" || o === "mdy" ? o : "";
    $("#mOrdH").textContent = o === "ask" ? "This file does not show which. Please choose." : "Worked out from your file. Change it if it is wrong.";
    months();
  }
  function months() {
    const i = parsed.header.indexOf($("#mDate").value);
    if (!$("#mOrdW").hidden && !$("#mOrd").value) { $("#mBase").innerHTML = ""; $("#mInfo").textContent = "Choose how the dates are written"; return; }
    const ps = [...new Set(parsed.rows.map(r => E.toPeriod(r[i], $("#mOrd").value)).filter(Boolean))].sort();
    $("#mBase").innerHTML = ps.slice(0, -1).map(p => `<option value="${esc(p)}">${esc(E.label(p))}</option>`).join("");
    if (ps.length > 1) $("#mBase").value = ps[Math.max(0, Math.floor(ps.length / 3) - 1)];
    $("#mInfo").textContent = ps.length ? `${ps.length} periods found, ${E.label(ps[0])} to ${E.label(ps[ps.length - 1])}` : "No dates recognised in this column";
  }
  function inputsList() {
    const skip = new Set([$("#mDate").value, $("#mScore").value, $("#mOut").value]);
    const cand = parsed.header.filter(h => !skip.has(h) && !/^(id|loan_?id|app(lication)?_?id|customer_?id|account|acct|pan|aadhaar|ssn|social_security(_number)?|sin|nino|national_id|id_number|nric|emirates_id|cpf|curp|bvn|iban|tax_id|passport|dob|date_of_birth|name|first_name|last_name|full_name|address|mobile|phone|email)$/i.test(h.replace(/\s+/g, "_")));
    $("#mIn").innerHTML = cand.length ? cand.map(h => `<label class="chk"><input type="checkbox" value="${esc(h)}" checked> ${esc(h)}</label>`).join("") : '<span class="hint">No other columns in this file.</span>';
  }
  ["#mDate", "#mScore", "#mOut"].forEach(id => $(id).addEventListener("change", inputsList));
  $("#mDate").addEventListener("change", order);
  $("#mOrd").addEventListener("change", months);
  $("#mScore").addEventListener("change", autoType);

  $("#runb").addEventListener("click", () => {
    const t = $("#mType").value;
    const cfg = { period: $("#mDate").value, score: $("#mScore").value, outcome: $("#mOut").value, segment: $("#mSeg").value,
      scoreType: t === "pd" ? "pd" : "points", higherIsSafer: t === "hi", baselineEnd: $("#mBase").value, threshold: $("#mCut").value.trim(), dateOrder: $("#mOrdW").hidden ? undefined : $("#mOrd").value || undefined, inputs: [...document.querySelectorAll("#mIn input:checked")].map(x => x.value) };
    try { $("#rerr").textContent = ""; result = E.run(parsed, cfg); result.file = fileInfo; result.ranAt = new Date().toISOString(); render(); }
    catch (e) { $("#rerr").textContent = e.message; }
  });

  // ---------- charts ----------
  const tip = $("#tip");
  function bindTips(root) {
    root.querySelectorAll("[data-tip]").forEach(el => {
      el.addEventListener("pointerenter", () => { tip.innerHTML = el.getAttribute("data-tip"); tip.hidden = false; });
      el.addEventListener("pointermove", e => { const w = tip.offsetWidth; tip.style.left = Math.min(e.clientX + 14, innerWidth - w - 8) + "px"; tip.style.top = (e.clientY + 14) + "px"; });
      el.addEventListener("pointerleave", () => tip.hidden = true);
    });
  }
  const W = 640, Hh = 230, L = 46, R = 14, Tp = 16, B = 34;
  function frame(rows, ymax, fmt, ticks) {
    const n = rows.length, bw = (W - L - R) / n, Y = v => Tp + (Hh - Tp - B) * (1 - v / ymax);
    let g = "";
    for (const t of ticks) g += `<line x1="${L}" x2="${W - R}" y1="${Y(t)}" y2="${Y(t)}" class="gr"/><text x="${L - 8}" y="${Y(t) + 4}" text-anchor="end" class="ax">${fmt(t)}</text>`;
    const step = Math.ceil(n / 8);
    rows.forEach((r, i) => { if (i % step === 0 || i === n - 1) g += `<text x="${L + bw * i + bw / 2}" y="${Hh - 12}" text-anchor="middle" class="ax">${esc(r.label.replace(" 20", " ’"))}</text>`; });
    const bEnd = rows.findIndex(r => !r.baseline);
    if (bEnd > 0) g += `<rect x="${L}" y="${Tp}" width="${bw * bEnd}" height="${Hh - Tp - B}" class="bz"/><text x="${L + 6}" y="${Tp + 14}" class="ax">baseline</text>`;
    return { g, bw, Y, X: i => L + bw * i + bw / 2 };
  }
  const svg = (inner, label) => `<svg viewBox="0 0 ${W} ${Hh}" role="img" aria-label="${esc(label)}">${inner}</svg>`;
  function chartPSI(rows) {
    const max = Math.max(0.3, ...rows.map(r => r.psi || 0)) * 1.1;
    const f = frame(rows, max, v => v.toFixed(2), [0, 0.1, 0.25].filter(t => t < max));
    let s = f.g + `<line x1="${L}" x2="${W - R}" y1="${f.Y(0.1)}" y2="${f.Y(0.1)}" class="th a"/><line x1="${L}" x2="${W - R}" y1="${f.Y(0.25)}" y2="${f.Y(0.25)}" class="th r"/>`;
    rows.forEach((r, i) => { if (r.psi == null) return; const h = Math.max(1, f.Y(0) - f.Y(r.psi)); const w = Math.min(28, f.bw - 4);
      s += `<rect x="${f.X(i) - w / 2}" y="${f.Y(r.psi)}" width="${w}" height="${h}" rx="3" class="m ${r.baseline ? "mb" : r.psiStatus}" data-tip="<b>${esc(r.label)}</b><br>PSI ${r.psi.toFixed(3)} · ${WORD[r.psiStatus]}<br>${r.nScored.toLocaleString("en-US")} scored"/>`; });
    return svg(s, "Population stability index by month");
  }
  function chartGini(res) {
    const rows = res.rows, pts = rows.map((r, i) => [i, r.gini]).filter(p => p[1] != null);
    if (!pts.length) return "<p class=note>Add an outcome column to see rank-ordering.</p>";
    const max = Math.min(1, Math.max(...pts.map(p => p[1] + 0.1), res.baseGini + 0.15)), min = Math.max(0, Math.min(...pts.map(p => p[1] - 0.1)));
    const f = frame(rows, max - min, v => ((v + min) * 100).toFixed(0), [0, 0.1, 0.2, 0.3, 0.4, 0.5].filter(t => t <= max - min));
    const Y = v => f.Y(v - min);
    let s = f.g + `<line x1="${L}" x2="${W - R}" y1="${Y(res.baseGini)}" y2="${Y(res.baseGini)}" class="th n"/><text x="${W - R}" y="${Y(res.baseGini) - 6}" text-anchor="end" class="ax">baseline ${(res.baseGini * 100).toFixed(1)}</text>`;
    s += `<path d="${pts.map((p, k) => (k ? "L" : "M") + f.X(p[0]) + " " + Y(p[1])).join("")}" class="ln"/>`;
    pts.forEach(p => { const r = rows[p[0]]; s += `<circle cx="${f.X(p[0])}" cy="${Y(p[1])}" r="5" class="dt ${r.baseline ? "mb" : r.giniStatus}" data-tip="<b>${esc(r.label)}</b><br>Gini ${(r.gini * 100).toFixed(1)} ± ${(1.96 * r.giniSE * 100).toFixed(1)}<br>${r.baseline ? "baseline month" : WORD[r.giniStatus]} · ${r.nKnown.toLocaleString("en-US")} with outcomes"/><circle cx="${f.X(p[0])}" cy="${Y(p[1])}" r="14" class="hit" data-tip="<b>${esc(r.label)}</b><br>Gini ${(r.gini * 100).toFixed(1)} ± ${(1.96 * r.giniSE * 100).toFixed(1)}<br>${r.baseline ? "baseline month" : WORD[r.giniStatus]}"/>`; });
    return svg(s, "Gini coefficient by month against baseline");
  }
  function chartCal(rows) {
    const pts = rows.map((r, i) => [i, r.badRate, r.expected]).filter(p => p[1] != null && p[2] != null);
    if (!pts.length) return "<p class=note>Add an outcome column to compare actual and expected bad rates.</p>";
    const max = Math.max(...pts.map(p => Math.max(p[1], p[2]))) * 1.25;
    const tk = [0, 0.05, 0.1, 0.15, 0.2, 0.3, 0.4, 0.5].filter(t => t < max);
    const f = frame(rows, max, v => (v * 100).toFixed(0) + "%", tk);
    let s = f.g;
    s += `<path d="${pts.map((p, k) => (k ? "L" : "M") + f.X(p[0]) + " " + f.Y(p[2])).join("")}" class="ln ex"/>`;
    s += `<path d="${pts.map((p, k) => (k ? "L" : "M") + f.X(p[0]) + " " + f.Y(p[1])).join("")}" class="ln"/>`;
    pts.forEach(p => { const r = rows[p[0]]; const t = `<b>${esc(r.label)}</b><br>actual ${pct(r.badRate)} · expected ${pct(r.expected)}<br>${r.baseline ? "baseline month" : WORD[r.calStatus]}`;
      s += `<circle cx="${f.X(p[0])}" cy="${f.Y(p[1])}" r="5" class="dt ${r.baseline ? "mb" : r.calStatus}"/><circle cx="${f.X(p[0])}" cy="${f.Y(p[1])}" r="14" class="hit" data-tip="${t}"/>`; });
    const last = pts[pts.length - 1];
    let ya = f.Y(last[1]) + 4, ye = f.Y(last[2]) + 4;
    if (Math.abs(ya - ye) < 14) { const mid = (ya + ye) / 2, up = last[1] >= last[2]; ya = mid + (up ? -7 : 7); ye = mid + (up ? 7 : -7); }
    const lx = Math.min(f.X(last[0]) + 10, W - 60);
    s += `<text x="${lx}" y="${ya}" class="lb">actual</text><text x="${lx}" y="${ye}" class="lb mu">expected</text>`;
    return svg(s, "Actual against expected bad rate by month");
  }
  function chartDist(res) {
    const last = [...res.rows].reverse().find(r => r.shares), b = res.baseShare, n = b.length;
    const max = Math.max(...b, ...last.shares) * 1.2, bw = (W - L - R) / n, Y = v => Tp + (Hh - Tp - B) * (1 - v / max);
    let s = "";
    [0, 0.1, 0.2, 0.3].filter(t => t < max).forEach(t => s += `<line x1="${L}" x2="${W - R}" y1="${Y(t)}" y2="${Y(t)}" class="gr"/><text x="${L - 8}" y="${Y(t) + 4}" text-anchor="end" class="ax">${(t * 100).toFixed(0)}%</text>`);
    const safer = res.cfg.scoreType !== "pd" && res.cfg.higherIsSafer;
    for (let i = 0; i < n; i++) {
      const x = L + bw * i, w = (bw - 8) / 2;
      const rng = i === 0 ? `up to ${fmtN(res.cuts[0])}` : i === n - 1 ? `above ${fmtN(res.cuts[n - 2])}` : `${fmtN(res.cuts[i - 1])}–${fmtN(res.cuts[i])}`;
      s += `<rect x="${x + 3}" y="${Y(b[i])}" width="${w}" height="${Y(0) - Y(b[i])}" rx="3" class="m mb"/><rect x="${x + 5 + w}" y="${Y(last.shares[i])}" width="${w}" height="${Y(0) - Y(last.shares[i])}" rx="3" class="m cur"/>`;
      s += `<rect x="${x}" y="${Tp}" width="${bw}" height="${Hh - Tp - B}" class="hit" data-tip="<b>Score ${rng}</b><br>baseline ${pct(b[i])} · ${esc(last.label)} ${pct(last.shares[i])}"/>`;
    }
    s += `<text x="${L}" y="${Hh - 12}" class="ax">${safer ? "riskiest" : "lowest score"}</text><text x="${W - R}" y="${Hh - 12}" text-anchor="end" class="ax">${safer ? "safest" : "highest score"}</text>`;
    return { svg: svg(s, "Score distribution, baseline against latest month"), last };
  }
  const fmtN = v => Math.abs(v) < 1 ? v.toFixed(3) : Math.abs(v) < 100 ? v.toFixed(1) : Math.round(v).toLocaleString("en-US");

  // ---------- render ----------
  function pill(s) { return `<span class="pill ${s}"><i aria-hidden="true">${ICON[s]}</i>${WORD[s]}</span>`; }
  function verdict(res) {
    const red = res.checks.filter(c => c.status === "red"), amb = res.checks.filter(c => c.status === "amber");
    const cap = t => t.charAt(0).toUpperCase() + t.slice(1);
    if (red.length) return cap(`${red.map(c => c.name.toLowerCase()).join(" and ")} ${red.length > 1 ? "are" : "is"} outside ACM-1 limits. The model needs a review before it is relied on further.`);
    if (amb.length) return cap(`${amb.map(c => c.name.toLowerCase()).join(" and ")} ${amb.length > 1 ? "need" : "needs"} watching. No limit is breached yet.`);
    return "Every check with enough data is within ACM-1 limits.";
  }
  function render() {
    const res = result, after = res.rows.filter(r => !r.baseline);
    $("#out").hidden = false;
    $("#rFile").textContent = `${res.file.name}${res.file.sample ? " (simulated lender)" : ""} · ${res.nRows.toLocaleString("en-US")} rows · ${E.label(res.firstPeriod)} to ${E.label(res.lastPeriod)} · baseline to ${E.label(res.cfg.baselineEnd)}`;
    $("#rWhen").textContent = new Date(res.ranAt).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" });
    $("#rHash").textContent = res.file.sha256.slice(0, 16) + "…";
    $("#rHash").title = res.file.sha256;
    $("#ov").className = "ov " + res.overall;
    $("#ov").innerHTML = `${pill(res.overall)}<p>${esc(verdict(res))}</p>`;
    $("#checks").innerHTML = res.checks.map(c => `<div class="ck ${c.status}"><div class="ckh"><span class="cid">${c.id}</span>${pill(c.status)}</div><h3>${c.name}</h3><p class="cv">${esc(c.value)}</p>${c.note ? `<p class="cn">${esc(c.note)}</p>` : ""}<p class="cp">${c.period ? "Latest: " + esc(c.period) : ""}${c.firstFlag ? ` · first flagged ${esc(c.firstFlag)}` : ""}</p></div>`).join("");
    $("#cPSI").innerHTML = chartPSI(res.rows);
    $("#cGini").innerHTML = chartGini(res);
    $("#cCal").innerHTML = chartCal(res.rows);
    const d = chartDist(res); $("#cDist").innerHTML = d.svg; $("#dLab").textContent = d.last.label;
    // segments
    const segRow = [...after].reverse().find(r => r.segments) || [...res.rows].reverse().find(r => r.segments);
    if (segRow) {
      $("#segw").hidden = false; $("#segT").textContent = `${res.cfg.segment}, ${segRow.label}`;
      const ss = Object.entries(segRow.segments).sort((a, b) => b[1].n - a[1].n).slice(0, 12);
      $("#seg").innerHTML = `<thead><tr><th>${esc(res.cfg.segment)}</th><th>Applications</th>${res.cfg.threshold ? "<th>Approval rate</th>" : ""}<th>Bad rate (known)</th></tr></thead><tbody>` + ss.map(([k, s]) => `<tr><td>${esc(k)}</td><td>${s.n.toLocaleString("en-US")}</td>${res.cfg.threshold ? `<td>${pct(s.appr / s.n)}</td>` : ""}<td>${s.known ? pct(s.bad / s.known) + ` <span class=mu>(${s.known})</span>` : "not yet known"}</td></tr>`).join("") + "</tbody>";
    } else $("#segw").hidden = true;
    // inputs
    if (res.inputs && res.inputs.length) {
      $("#inw").hidden = false;
      $("#inT").innerHTML = `<thead><tr><th>Input</th><th>Stability now</th><th>Trend since the baseline</th></tr></thead><tbody>` + res.inputs.map(x => {
        const pts = x.rows.filter(r => r.csi != null), mx = Math.max(0.3, ...pts.map(r => r.csi));
        const bars = pts.map(r => `<i class="${r.status}" style="height:${Math.max(2, 26 * r.csi / mx)}px" title="${esc(E.label(r.period))}: ${r.csi.toFixed(3)}"></i>`).join("");
        return `<tr><td>${esc(x.name)} <span class="mu">${x.type === "numeric" ? "number" : "category"}</span></td><td>${x.latest == null ? "–" : x.latest.toFixed(3) + " " + pill(x.latestStatus)}</td><td><span class="spk">${bars}</span></td></tr>`; }).join("") + "</tbody>";
    } else $("#inw").hidden = true;
    // calibration by band
    if (res.bands) {
      $("#bdw").hidden = false; $("#bdT").textContent = res.bands.label;
      const f = v => v == null ? "" : fmtN(v);
      const safer = res.cfg.scoreType !== "pd" && res.cfg.higherIsSafer;
      $("#bd").innerHTML = `<thead><tr><th>Score band</th><th>Loans with outcomes</th><th>Actual bad rate</th><th>Expected</th><th>Actual ÷ expected</th></tr></thead><tbody>` + res.bands.rows.filter(b => b.n).map((b, i, arr) => {
        const rng = b.from == null ? `up to ${f(b.to)}` : b.to == null ? `above ${f(b.from)}` : `${f(b.from)}–${f(b.to)}`;
        const ratio = b.expected ? b.actual / b.expected : null, z = b.expected > 0 && b.expected < 1 ? (b.actual - b.expected) / Math.sqrt(b.expected * (1 - b.expected) / b.n) : 0, hot = ratio != null && b.n >= 30 && (ratio > 1.25 || ratio < 0.8) && Math.abs(z) >= 1.96;
        return `<tr><td>${rng}${i === 0 ? ` <span class="mu">${safer ? "riskiest" : "lowest"}</span>` : ""}</td><td>${b.n.toLocaleString("en-US")}</td><td>${pct(b.actual)}</td><td>${pct(b.expected)}</td><td>${ratio == null ? "–" : (hot ? "<b>" : "") + "×" + ratio.toFixed(2) + (hot ? "</b>" : "")}${b.n < 30 ? ' <span class="mu">few loans</span>' : ""}</td></tr>`; }).join("") + "</tbody>";
    } else $("#bdw").hidden = true;
    // full table
    $("#tbl").innerHTML = `<thead><tr><th>Month</th><th>Rows</th><th>PSI</th><th>Gini</th><th>Bad rate</th><th>Expected</th>${res.cfg.threshold ? "<th>Approval</th>" : ""}${res.cfg.segment && res.cfg.threshold ? "<th>Approval ratio</th>" : ""}</tr></thead><tbody>` +
      res.rows.map(r => `<tr class="${r.baseline ? "b" : ""}"><td>${esc(r.label)}${r.baseline ? ' <span class="mu">baseline</span>' : ""}</td><td>${r.n.toLocaleString("en-US")}</td><td>${r.psi == null ? "–" : r.psi.toFixed(3) + (r.baseline ? "" : " " + ICON[r.psiStatus])}</td><td>${r.gini == null ? "–" : (r.gini * 100).toFixed(1) + (r.baseline ? "" : " " + ICON[r.giniStatus])}</td><td>${r.badRate == null ? "–" : pct(r.badRate)}</td><td>${r.expected == null ? "–" : pct(r.expected)}</td>${res.cfg.threshold ? `<td>${r.approval == null ? "–" : pct(r.approval)}</td>` : ""}${res.cfg.segment && res.cfg.threshold ? `<td>${r.air == null ? "–" : (r.air * 100).toFixed(0) + "%" + (r.baseline ? "" : " " + ICON[r.airStatus])}</td>` : ""}</tr>`).join("") + "</tbody>";
    const iss = res.issues, notes = [`Dates read as ${res.readAs.dates}; decimal mark read as ${res.readAs.decimalMark === "," ? "a comma" : "a point"}.`];
    if (iss.badPeriod) notes.push(`${iss.badPeriod.toLocaleString("en-US")} rows had no date and were left out.`);
    if (iss.badScore) notes.push(`${iss.badScore.toLocaleString("en-US")} rows had no usable score.`);
    if (iss.badOutcome) notes.push(`${iss.badOutcome.toLocaleString("en-US")} outcome values were not 0/1 and were treated as unknown.`);
    if (iss.pdRange) notes.push(`${iss.pdRange.toLocaleString("en-US")} probabilities were outside 0–1.`);
    if (!res.cfg.outcome) notes.push("No outcome column was chosen, so rank-ordering and calibration were not checked.");
    $("#dqn").textContent = notes.join(" ");
    bindTips($("#out"));
    $("#out").scrollIntoView({ behavior: "smooth", block: "start" });
  }

  // ---------- exports ----------
  function download(name, obj) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([JSON.stringify(obj, null, 2)], { type: "application/json" }));
    a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }
  $("#pdf").addEventListener("click", () => window.print());
  let prev = null;
  $("#prevEv").addEventListener("change", async e => {
    const f = e.target.files[0]; prev = null; if (!f) { $("#prevMsg").textContent = ""; return; }
    try {
      const buf = await f.arrayBuffer(), j = JSON.parse(new TextDecoder().decode(buf));
      if (!j.input || !j.input.sha256 || !j.configuration) throw new Error("not an Angelos evidence file");
      prev = { sha256: await sha256(buf), ran_at: j.ran_at, sequence: (j.chain && j.chain.sequence) || 1, baseline_end: j.configuration.baselineEnd, score: j.configuration.score, file: f.name };
      const reset = result && prev.baseline_end !== result.cfg.baselineEnd;
      $("#prevMsg").innerHTML = `Linked to run ${prev.sequence} of ${esc(new Date(prev.ran_at).toLocaleDateString("en-GB", { dateStyle: "medium" }))}. This run will be number ${prev.sequence + 1}.` + (reset ? ` <b class="warnt">The baseline has changed (was ${esc(E.label(prev.baseline_end))}). ACM-1 G4 needs an approved change record for that.</b>` : "");
    } catch (x) { $("#prevMsg").textContent = "That file is not an Angelos evidence file: " + x.message; }
  });
  $("#ev").addEventListener("click", () => {
    const r = result;
    const chain = prev ? { sequence: prev.sequence + 1, previous_evidence_sha256: prev.sha256, previous_ran_at: prev.ran_at, baseline_changed: prev.baseline_end !== r.cfg.baselineEnd } : { sequence: 1, previous_evidence_sha256: null };
    download(`angelos-evidence-${r.lastPeriod}-run${chain.sequence}.json`, {
      chain,
      tool: r.version, standard: "ACM-1 draft 0.1, https://getangelos.com/standard.html", ran_at: r.ranAt,
      input: { file_name: r.file.name, bytes: r.file.size, rows: r.nRows, sha256: r.file.sha256 },
      configuration: r.cfg, read_as: { dates: r.readAs.dates, decimal_mark: r.readAs.decimalMark }, thresholds: r.thresholds, overall: r.overall,
      checks: r.checks.map(c => ({ id: c.id, name: c.name, status: c.status, value: c.value, latest_period: c.period, first_flagged: c.firstFlag, chance_note: c.note || undefined })),
      baseline: { gini: r.baseGini, gini_se: r.baseGiniSE, bad_rate: r.baseBadRate, score_band_cuts: r.cuts, score_band_shares: r.baseShare },
      periods: r.rows.map(x => ({ period: x.period, baseline: x.baseline, rows: x.n, psi: x.psi, gini: x.gini, gini_se: x.giniSE, bad_rate: x.badRate, expected_bad_rate: x.expected, approval_rate: x.approval, approval_ratio: x.air })),
      input_stability: (r.inputs || []).map(x => ({ input: x.name, type: x.type, latest: x.latest, status: x.latestStatus })),
      calibration_by_band: r.bands,
      framework_mapping: window.ANGELOS_FRAMEWORKS ? { note: window.ANGELOS_FRAMEWORKS.note, by_check: Object.fromEntries(r.checks.map(c => [c.id, window.ANGELOS_FRAMEWORKS.map[c.id]]).concat(["ACM-1 G1", "ACM-1 G2", "ACM-1 G3", "ACM-1 G4", "ACM-1 G5"].map(k => [k, window.ANGELOS_FRAMEWORKS.map[k]]))) } : undefined,
      note: "Recompute the SHA-256 of your input file to confirm this evidence refers to it. The file itself was never uploaded."
    });
  });
  $("#bm").addEventListener("click", () => {
    const r = result;
    const ind = $("#bmInd").value, prod = $("#bmProd").value;
    const obj = { contribution: "Angelos benchmark, aggregate metrics only", tool: r.version, lender_type: ind, product: prod,
      months_observed: r.rows.length, baseline_gini: r.baseGini && +r.baseGini.toFixed(3),
      periods: r.rows.filter(x => !x.baseline).map((x, i) => ({ month_after_baseline: i + 1, psi: x.psi && +x.psi.toFixed(3), gini_change: x.gini != null && r.baseGini != null ? +(x.gini - r.baseGini).toFixed(3) : null, actual_over_expected: x.ae && +x.ae.toFixed(3) })),
      excludes: "No rows, no scores, no dates, no file name, no lender name." };
    download("angelos-benchmark-contribution.json", obj);
    $("#bmMsg").innerHTML = `Saved. If you choose to share it, attach the file to an email to <a href="mailto:hello@getangelos.com?subject=Benchmark%20contribution">hello@getangelos.com</a>. Nothing has been sent.`;
  });
  // ---------- committee pack (ACM-1 G2) ----------
  const DEC = ["Choose a decision", "Accept, with the reason recorded", "Investigate further", "Recalibrate", "Redevelop", "Restrict use", "Retire"];
  function addBiz(d, n) { const x = new Date(d); while (n > 0) { x.setDate(x.getDate() + 1); const w = x.getDay(); if (w && w !== 6) n--; } return x; }
  const iso = d => d.toISOString().slice(0, 10);
  function nextRun(tier) { const d = new Date(); d.setMonth(d.getMonth() + ({ High: 1, Medium: 3, Low: 12 }[tier] || 1)); return d.toLocaleDateString("en-GB", { month: "long", year: "numeric" }); }
  function buildPack() {
    const r = result, today = new Date(), flagged = r.checks.filter(c => c.status === "amber" || c.status === "red");
    const ed = (id, ph, cls = "") => `<span class="ed ${cls}" id="${id}" contenteditable="true" data-ph="${esc(ph)}"></span>`;
    const decisions = flagged.length ? flagged.map((c, i) => `<div class="dcard ${c.status}">
      <div class="dh"><span class="cid">${c.id}</span>${pill(c.status)}</div>
      <h4>${c.name}: ${esc(c.value)}</h4>
      <p class="dm">Latest ${esc(c.period)}${c.firstFlag ? ` · first flagged ${esc(c.firstFlag)}` : ""} · ${c.status === "red" ? "Breach: committee decision required within 30 days" : "Watch: owner’s explanation required within 10 business days"}</p>
      <label>Owner’s explanation</label><div class="ed box" contenteditable="true" data-ph="What changed, and why"></div>
      <div class="drow"><div><label>Decision</label><select>${DEC.map(d => `<option>${d}</option>`).join("")}</select></div>
      <div><label>Action owner</label>${ed("ao" + i, "Name")}</div>
      <div><label>Due by</label><input type="date" value="${iso(c.status === "red" ? new Date(today.getTime() + 30 * 864e5) : addBiz(today, 10))}"></div></div></div>`).join("")
      : `<p class="dm">No measure is at Watch or Breach. The committee notes the results; no decision is required.</p>`;
    $("#pack").innerHTML = `<div class="pnav noprint"><button class="btn" id="pprint" type="button">Print or save the pack</button><button class="btn2" id="pback" type="button">Back to results</button><span class="meta">Click any grey field to type in it. Nothing is saved or sent.</span></div>
    <div class="pg">
      <div class="ph1"><span class="kick">Model risk committee pack</span><span class="meta">ACM-1 draft 0.1 · prepared with Angelos Monitor</span></div>
      <h2>${ed("pModel", "Model name", "big")}</h2>
      <div class="pmeta"><div><label>Model owner</label>${ed("pOwner", "Name, role")}</div><div><label>Risk tier</label><select id="pTier"><option>High</option><option>Medium</option><option>Low</option></select></div><div><label>Committee date</label><input type="date" value="${iso(today)}"></div><div><label>Prepared by</label>${ed("pBy", "Name")}</div></div>
      <div class="ov ${r.overall}">${pill(r.overall)}<p>${esc(verdict(r))}</p></div>
      <table class="t"><thead><tr><th>Measure</th><th>Status</th><th>Result</th><th>Latest</th><th>First flagged</th></tr></thead><tbody>${r.checks.map(c => `<tr><td>${c.id} ${c.name}</td><td>${pill(c.status)}</td><td>${esc(c.value)}${c.note ? `<br><small>${esc(c.note)}</small>` : ""}</td><td>${esc(c.period)}</td><td>${c.firstFlag ? esc(c.firstFlag) : "–"}</td></tr>`).join("")}</tbody></table>
      <div class="pch"><div><h4>Population stability</h4>${$("#cPSI").innerHTML}</div><div><h4>Rank-ordering (Gini)</h4>${$("#cGini").innerHTML}</div></div>
      <p class="dm">Data: ${esc(r.file.name)} · ${r.nRows.toLocaleString("en-US")} rows · ${esc(E.label(r.firstPeriod))} to ${esc(E.label(r.lastPeriod))} · baseline to ${esc(E.label(r.cfg.baselineEnd))} · run ${esc(new Date(r.ranAt).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" }))}<br>File fingerprint (SHA-256): <code>${r.file.sha256}</code></p>
    </div>
    <div class="pg pg2">
      <div class="ph1"><span class="kick">Decisions required</span><span class="meta">ACM-1 G2: Watch to the owner within 10 business days; Breach to the committee within 30 days</span></div>
      ${decisions}
      <div class="sign"><div><label>Committee chair</label><span class="line"></span><span class="meta">Name, signature, date</span></div><div><label>Independent reviewer (ACM-1 G5)</label><span class="line"></span><span class="meta">Not the model’s builder or owner</span></div></div>
      <div class="dm"><b>How to read this pack</b><ul style="margin:4px 0 8px 18px;padding:0"><li><b>Moved scores are not a worse model.</b> Population stability (M2) shows your applicants changed. Whether the model still works is shown by rank-ordering (M3) and calibration (M4).</li><li><b>A worse result is not proof the model is at fault.</b> Defaults also move with the economy, lending policy, pricing, collections and operations. Look for what else changed in the same months.</li><li><b>“May be chance”</b> means the result is within the variation expected at this sample size. Watch the next months before acting on it alone.</li><li><b>Fair access (M5) is a prompt to look, not a finding of discrimination.</b> It compares approval rates across the segment you chose. Which characteristics you may use, and what gap matters, depend on the law that applies to you; small segments give noisy rates.</li><li><b>Without the model’s inputs, Monitor can show that scores moved but not why.</b> Add the main inputs as columns to see which ones shifted.</li></ul></div>
      <p class="dm">Next monitoring run due: <b id="pNext">${nextRun("High")}</b> (by risk tier, ACM-1 G1). Keep this pack with the evidence file for the same run (ACM-1 G3).</p>
      <p class="dm">These are statistical checks, not a validation opinion. A breach means a person should look, not that the model is wrong.</p>
      <p class="dm">You may share this pack and its evidence file, at your choice, as evidence for an RBI RAAI or model risk review, a customer’s AI questionnaire, or an AI insurer’s underwriting. The evidence file lists the framework references for each check (RBI, EU AI Act, ISO/IEC 42001, DORA, US OCC). A reference means the evidence is relevant, not that a requirement is met.</p>
    </div>`;
    $("#pTier").addEventListener("change", e => $("#pNext").textContent = nextRun(e.target.value));
    $("#pprint").addEventListener("click", () => { document.body.classList.add("packprint"); window.print(); });
    $("#pback").addEventListener("click", () => { $("#pack").hidden = true; $("#out").hidden = false; $("#out").scrollIntoView({ block: "start" }); });
    $("#out").hidden = true; $("#pack").hidden = false; $("#pack").scrollIntoView({ block: "start" });
  }
  addEventListener("afterprint", () => document.body.classList.remove("packprint"));
  $("#cpack").addEventListener("click", buildPack);
  $("#pdf").addEventListener("click", () => document.body.classList.remove("packprint"), true);
})();
