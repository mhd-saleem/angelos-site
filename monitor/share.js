/* Angelos: checks a shared evidence passport. Runs on this device only. Same rules as the Platform's share.py. */
(function (root) {
  "use strict";
  const enc = new TextEncoder(), sub = (root.crypto || require("crypto").webcrypto).subtle;
  const canon = v => v === null || typeof v !== "object" ? JSON.stringify(v) : Array.isArray(v) ? "[" + v.map(canon).join(",") + "]" : "{" + Object.keys(v).sort().map(k => JSON.stringify(k) + ":" + canon(v[k])).join(",") + "}";
  const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, "0")).join("");
  const sha = async s => hex(await sub.digest("SHA-256", typeof s === "string" ? enc.encode(s) : s));
  const b64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  const RES = { green: "Pass", amber: "Watch", red: "Breach", na: "Not enough data", breach: "Breach", watch: "Watch" };
  const BAD = o => o === "Breach" || o === "Not intact";
  function outcome(e, d) {
    if (e === "monitor_run") return RES[d.overall] || String(d.overall);
    if (e === "finding_opened" || e === "finding_still_open") return RES[d.severity] || "Still open";
    if (e === "trace_checked") return d.intact === "yes" ? "Intact" : "Not intact";
    if (e === "finding_decided") return String(d.decision || "Decided");
    return "";
  }
  async function check(b) {
    const bad = []; let fp = "", signed = true;
    try {
      if (b.format !== "angelos-share/0.1") return { ok: false, findings: ["This is not an Angelos shared passport."] };
      const head = {}; for (const k of ["share_id", "made_at", "recipient", "purpose", "format", "system", "records", "last_record_hash", "root"]) { if (b[k] === undefined) throw new Error(k); head[k] = b[k]; }
      const der = b64(b.public_key.replace(/-----[^-]+-----|\s/g, "")); fp = (await sha(der.slice(-32))).slice(0, 32).replace(/(.{4})(?=.)/g, "$1 ");
      try {
        const key = await sub.importKey("spki", der, { name: "Ed25519" }, false, ["verify"]);
        if (!await sub.verify({ name: "Ed25519" }, key, b64(b.signature), enc.encode(canon(head)))) bad.push("The signature does not match: the outline, recipient, purpose or date was changed.");
      } catch (x) { signed = false; bad.push("This browser cannot check the signature. Use a current browser."); }
      if (await sha(canon(b.entries.map(e => [e.seq, e.ts, e.event, e.outcome, e.fields.map(f => [f.name, f.commit])]))) !== b.root) bad.push("The list of records was changed.");
      if (b.entries.length !== b.records || b.entries.some((e, i) => e.seq !== i + 1)) bad.push("Records are missing or out of order.");
      for (const e of b.entries) {
        const d = {};
        for (const f of e.fields) if ("value" in f) { d[f.name] = f.value; if (await sha(canon([f.salt, f.name, f.value])) !== f.commit) bad.push(`Record ${e.seq}: ${f.name} was changed.`); }
        if (["overall", "severity", "intact", "decision"].some(k => k in d) && outcome(e.event, d) !== e.outcome) bad.push(`Record ${e.seq}: the result shown does not match its detail.`);
      }
      const all = b.entries.flatMap(e => e.fields), shown = all.filter(f => "value" in f).length;
      return { ok: !bad.length, signed, findings: bad, key_fingerprint: fp, records: b.entries.length, fields_shown: shown, fields_hidden: all.length - shown, breaches: b.entries.filter(e => BAD(e.outcome)).length,
        breaches_with_hidden_detail: b.entries.filter(e => BAD(e.outcome) && e.fields.some(f => !("value" in f))).length };
    } catch (x) { return { ok: false, findings: ["The file is damaged or incomplete."] }; }
  }
  if (typeof module !== "undefined" && module.exports) { module.exports = { check }; return; }

  const $ = s => document.querySelector(s), esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const EV = { registered: "Registered", version: "New version", monitor_configured: "Monitoring set up", monitor_run: "Monitoring run", finding_opened: "Finding opened", finding_still_open: "Finding seen again", finding_explained: "Finding explained", finding_decided: "Finding decided", independent_review: "Independent review", policy_set: "Agent policy set", trace_checked: "Agent log checked", evidence_shared: "Evidence shared", evidence_opened: "More detail shared", baseline_change: "Baseline moved" };
  const say = v => v && typeof v === "object" ? Object.entries(v).map(([k, x]) => k + ": " + (x && typeof x === "object" ? (RES[x.status] || x.status || "") + (x.value ? ", " + x.value : "") : x)).join("; ") : String(v);
  let cur = null;
  async function show(b, name) {
    const r = await check(b); $("#shr").hidden = false; $("#shs").className = "ov " + (r.ok ? "green" : "red");
    $("#shs").innerHTML = r.ok ? `<span class="pill green"><i>●</i>Genuine</span><p>${esc(name)} has not been changed since it was signed. It lists ${r.records} records, ${r.breaches} of them showing a Breach${r.breaches_with_hidden_detail ? `, ${r.breaches_with_hidden_detail} with some detail withheld` : ""}.</p>` : `<span class="pill red"><i>■</i>Do not rely on this</span><p>${r.findings.slice(0, 4).map(esc).join(" ")}</p>`;
    if (!r.records && !r.key_fingerprint) { $("#shm").innerHTML = ""; $("#sht").innerHTML = ""; return; }
    $("#shm").innerHTML = `<dl class="shd"><dt>System</dt><dd>${esc(b.system.name)}, ${esc(b.system.tier)} risk</dd><dt>Made for</dt><dd>${esc(b.recipient)}: ${esc(b.purpose)}</dd><dt>Made on</dt><dd>${esc(b.made_at.slice(0, 10))}</dd><dt>Last record</dt><dd>${esc((b.entries[b.entries.length - 1] || {}).ts ? b.entries[b.entries.length - 1].ts.slice(0, 10) : "–")}<br><span class="mu">If this is well before the date it was made, ask what happened in between.</span></dd><dt>Signed with key</dt><dd><code>${esc(r.key_fingerprint)}</code><br><span class="mu">Ask the institution to read you its fingerprint by phone. If they differ, someone else made this file.</span></dd></dl>`;
    $("#sht").innerHTML = "<thead><tr><th>No.</th><th>Date</th><th>What happened</th><th>Result</th><th>Detail shown</th></tr></thead><tbody>" + b.entries.map(e => {
      const s = e.fields.filter(f => "value" in f && !["record_hash", "overall", "severity"].includes(f.name)), h = e.fields.length - e.fields.filter(f => "value" in f).length;
      const p = BAD(e.outcome) ? "red" : e.outcome === "Watch" ? "amber" : e.outcome === "Pass" || e.outcome === "Intact" ? "green" : "";
      return `<tr><td>${esc(e.seq)}</td><td class="nw">${esc(e.ts.slice(0, 10))}</td><td>${esc(EV[e.event] || e.event.replace(/_/g, " "))}</td><td>${p ? `<span class="pill ${p}">${esc(e.outcome)}</span>` : esc(e.outcome || "–")}</td><td>${s.map(f => `<div><b>${esc(f.name.replace(/_/g, " "))}:</b> ${esc(say(f.value))}</div>`).join("")}${h ? `<span class="mu">${h} withheld</span>` : ""}</td></tr>`; }).join("") + "</tbody>";
  }
  $("#shf").addEventListener("change", async e => { const f = e.target.files[0]; if (!f) return; try { cur = JSON.parse(await f.text()); } catch (x) { cur = {}; } $("#shx").hidden = true; show(cur, f.name); });
  $("#shb").addEventListener("click", () => { cur = JSON.parse(root.ANGELOS_SHARE_SAMPLE); $("#shx").hidden = false; show(cur, "The sample file"); });
  $("#shx").addEventListener("click", () => { const b = JSON.parse(root.ANGELOS_SHARE_SAMPLE); b.entries.find(e => BAD(e.outcome)).outcome = "Pass"; show(b, "The changed file"); });
})(typeof window !== "undefined" ? window : globalThis);
