/* Angelos evidence verifier: confirms an evidence file matches a data file and re-runs the checks. Runs on this device only. */
(function () {
  "use strict";
  const E = window.AngelosEngine, $ = s => document.querySelector(s);
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  let ev = null, data = null, pv = null;
  const W = s => ({ green: "Pass", amber: "Watch", red: "Breach", na: "Not enough data" }[s] || s);
  async function sha256(buf) { const h = await crypto.subtle.digest("SHA-256", buf); return [...new Uint8Array(h)].map(b => b.toString(16).padStart(2, "0")).join(""); }
  const read = f => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = no; r.readAsArrayBuffer(f); });

  $("#evf").addEventListener("change", async e => {
    const f = e.target.files[0]; if (!f) return;
    try {
      ev = JSON.parse(new TextDecoder().decode(await read(f)));
      if (!ev.input || !ev.input.sha256 || !ev.configuration) throw new Error("This is not an Angelos evidence file.");
      $("#evm").innerHTML = `<b>${esc(f.name)}</b> · run ${esc(new Date(ev.ran_at).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" }))} · ${esc(ev.tool)} · for <b>${esc(ev.input.file_name)}</b> (${(+ev.input.rows).toLocaleString("en-IN")} rows)`;
    } catch (x) { ev = null; $("#evm").textContent = x.message.startsWith("Unexpected") ? "This file is not valid JSON." : x.message; }
    go();
  });
  $("#daf").addEventListener("change", async e => {
    const f = e.target.files[0]; if (!f) return;
    $("#dam").textContent = "Reading…";
    const buf = await read(f);
    data = { name: f.name, buf, hash: await sha256(buf) };
    $("#dam").innerHTML = `<b>${esc(f.name)}</b> · fingerprint <code>${data.hash.slice(0, 16)}…</code>`;
    go();
  });

  $("#pvf").addEventListener("change", async e => {
    const f = e.target.files[0]; if (!f) { pv = null; return; }
    const buf = await read(f);
    try { const j = JSON.parse(new TextDecoder().decode(buf)); pv = { name: f.name, hash: await sha256(buf), j }; $("#pvm").innerHTML = `<b>${esc(f.name)}</b> · run ${esc((j.chain && j.chain.sequence) || 1)}`; }
    catch (x) { pv = null; $("#pvm").textContent = "This file is not valid JSON."; }
    go();
  });
  const close = (a, b) => (a == null && b == null) || (a != null && b != null && Math.abs(a - b) < 1e-9);
  async function go() {
    if (!ev || !data) return;
    const out = [], row = (ok, what, detail) => out.push(`<tr><td>${ok === true ? '<span class="pill green"><i>●</i>Match</span>' : ok === false ? '<span class="pill red"><i>■</i>Differs</span>' : '<span class="pill na"><i>○</i>Note</span>'}</td><td>${what}</td><td>${detail}</td></tr>`);
    const hashOK = data.hash === ev.input.sha256;
    row(hashOK, "File fingerprint", hashOK ? `Both are <code>${data.hash.slice(0, 24)}…</code>` : `Evidence expects <code>${esc(ev.input.sha256.slice(0, 24))}…</code>, this file is <code>${data.hash.slice(0, 24)}…</code>. This is not the same file, or it has been changed since.`);
    const ch = ev.chain;
    if (ch && ch.sequence) row(null, "Place in the chain", ch.previous_evidence_sha256 ? `Run ${ch.sequence}, linked to an earlier run of ${esc(new Date(ch.previous_ran_at).toLocaleDateString("en-GB", { dateStyle: "medium" }))}.` : "Run 1: the first in its chain.");
    if (pv) {
      const ok = ch && ch.previous_evidence_sha256 === pv.hash;
      row(ok, "Link to the previous run", ok ? `The previous evidence file is exactly the one this run points to.` : `This run points to <code>${esc(String(ch && ch.previous_evidence_sha256).slice(0, 16))}…</code>, but the file given is <code>${pv.hash.slice(0, 16)}…</code>.`);
      if (pv.j.configuration && pv.j.configuration.baselineEnd !== ev.configuration.baselineEnd) row(null, "Baseline reset", `The baseline moved from ${esc(E.label(pv.j.configuration.baselineEnd))} to ${esc(E.label(ev.configuration.baselineEnd))}. ACM-1 G4 requires an approved change record for this.`);
    }
    let res = null;
    try {
      const isX = /\.xlsx$/i.test(data.name) || new Uint8Array(data.buf)[0] === 0x50;
      const parsed = isX ? await window.AngelosXLSX.readXLSX(data.buf) : E.parseCSV(new TextDecoder().decode(data.buf));
      res = E.run(parsed, ev.configuration);
    } catch (x) { row(false, "Re-run", esc(x.message)); }
    if (res) {
      if (res.version !== ev.tool) row(null, "Tool version", `Evidence made with ${esc(ev.tool)}; re-run with ${esc(res.version)}.`);
      row(res.overall === ev.overall, "Overall result", `Evidence: ${W(ev.overall)} · re-run: ${W(res.overall)}`);
      for (const c of ev.checks) {
        const n = res.checks.find(x => x.id === c.id);
        const ok = n && n.status === c.status && n.value === c.value;
        row(!!ok, `${esc(c.id)} ${esc(c.name)}`, ok ? `${W(c.status)} · ${esc(c.value)}` : `Evidence: ${W(c.status)}, ${esc(c.value)} · re-run: ${n ? W(n.status) + ", " + esc(n.value) : "missing"}`);
      }
      let bad = 0;
      for (const p of ev.periods) {
        const q = res.rows.find(x => x.period === p.period);
        if (!q || !close(q.psi, p.psi) || !close(q.gini, p.gini) || !close(q.badRate, p.bad_rate) || q.n !== p.rows) bad++;
      }
      row(bad === 0, "Every month’s figures", bad === 0 ? `All ${ev.periods.length} months agree to nine decimal places.` : `${bad} of ${ev.periods.length} months differ.`);
    }
    const allOK = hashOK && res && !out.some(r => r.includes("Differs"));
    $("#vres").hidden = false;
    $("#vsum").className = "ov " + (allOK ? "green" : "red");
    $("#vsum").innerHTML = allOK
      ? `<span class="pill green"><i>●</i>Verified</span><p>This evidence file describes exactly this data, and re-running the checks gives the same results.</p>`
      : `<span class="pill red"><i>■</i>Not verified</span><p>Something does not check out. See the lines marked “Differs”.</p>`;
    $("#vtab").innerHTML = `<thead><tr><th>Result</th><th>What was compared</th><th>Detail</th></tr></thead><tbody>${out.join("")}</tbody>`;
  }
})();
