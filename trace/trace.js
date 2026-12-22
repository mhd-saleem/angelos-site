/* Angelos Trace checker: verifies a hash-chained agent action log in the browser. Nothing is sent anywhere. */
(function () {
  "use strict";
  const $ = s => document.querySelector(s), ZERO = "0".repeat(64);
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  // Canonical JSON: sorted keys, no spaces. Must match the Python reference exactly.
  function canon(v) {
    if (v === null || typeof v !== "object") return JSON.stringify(v);
    if (Array.isArray(v)) return "[" + v.map(canon).join(",") + "]";
    return "{" + Object.keys(v).sort().map(k => JSON.stringify(k) + ":" + canon(v[k])).join(",") + "}";
  }
  async function sha(s) { const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)); return [...new Uint8Array(h)].map(b => b.toString(16).padStart(2, "0")).join(""); }
  let recs = [];

  async function check(text, name) {
    window._lastText = text; window._lastName = name;
    const lines = text.split(/\r?\n/), F = [];
    recs = [];
    let prev = ZERO, seq = null, ts = "", contained = false; const approved = new Set();
    for (let i = 0; i < lines.length; i++) {
      if (!lines[i].trim()) continue;
      let r; try { r = JSON.parse(lines[i]); } catch (e) { F.push([i + 1, "red", "This line is not valid JSON."]); continue; }
      const { hash, ...rest } = r, ok = hash === await sha(canon(rest));
      const f = [];
      if (!ok) f.push(["red", "Record was altered: its fingerprint does not match its contents."]);
      if (r.prev !== prev) f.push(["red", "Chain broken: a record before this one was removed, inserted or changed."]);
      if (seq !== null && r.seq !== seq + 1) f.push(["red", `Sequence jumps from ${seq} to ${r.seq}.`]);
      if ((r.ts || "") < ts) f.push(["amber", "Time goes backwards."]);
      if (r.decision === "approved") approved.add(r.request);
      if (r.event === "containment") contained = true;
      if (r.event === "resume") contained = false;
      if (r.event === "action" && r.decision === "executed") {
        if (r.rule === "never" || r.rule === "unlisted") f.push(["red", "A forbidden action was executed."]);
        if (r.rule === "approval" && !approved.has(r.request)) f.push(["red", "Executed without a recorded approval."]);
        if (contained) f.push(["red", "Executed while the agent was contained."]);
      }
      f.forEach(x => F.push([i + 1, x[0], x[1]]));
      recs.push({ line: i + 1, r, f, ok });
      prev = r.hash; seq = r.seq; ts = r.ts || ts;
    }
    const cp = $("#cp").value.trim().toLowerCase();
    if (cp) {
      const k = recs.findIndex(x => x.r.hash === cp);
      if (k < 0) F.push([0, "red", "The checkpoint fingerprint you entered is not in this trace. Either the trace was rewritten, or the checkpoint belongs to another trace."]);
      else F.push([0, "ok", `Checkpoint found at record ${recs[k].r.seq}. Everything up to that point is exactly as it was when the checkpoint was taken.`]);
    }
    render(F, name, prev);
  }

  const DEC = { executed: ["ok", "Executed"], blocked: ["red", "Blocked"], awaiting_approval: ["amber", "Approval asked"], approved: ["ok", "Approved"], rejected: ["red", "Rejected"], contained: ["red", "Contained"], resumed: ["amber", "Resumed"], failed: ["amber", "Failed"] };
  function render(F, name, last) {
    const bad = F.filter(x => x[1] === "red").length;
    const c = k => recs.filter(x => x.r.decision === k).length;
    const ts = recs.map(x => x.r.ts).filter(Boolean);
    $("#res").hidden = false;
    $("#sum").className = "ov " + (bad ? "red" : "green");
    $("#sum").innerHTML = bad ? `<span class="pill red"><i>■</i>Not intact</span><p>${bad} problem${bad > 1 ? "s" : ""} found in ${esc(name)}. See the marked records.</p>` : `<span class="pill green"><i>●</i>Intact</span><p>Every record in ${esc(name)} is unaltered, the chain is complete, and the gate’s rules held.</p>`;
    $("#stats").innerHTML = [[recs.length, "records"], [c("executed"), "actions executed"], [c("blocked"), "blocked"], [c("approved") + c("rejected"), "approval decisions"], [c("contained"), "containments"]].map(x => `<div><b>${x[0]}</b>${x[1]}</div>`).join("");
    $("#meta").innerHTML = `${ts.length ? esc(ts[0]) + " to " + esc(ts[ts.length - 1]) + " · " : ""}agents: ${esc([...new Set(recs.map(x => x.r.agent))].join(", "))} · last fingerprint <code>${esc(last.slice(0, 20))}…</code> <button class="btn2 sm" id="cpy" type="button">Copy as checkpoint</button>`;
    $("#cpy").onclick = () => { navigator.clipboard && navigator.clipboard.writeText(last); $("#cpy").textContent = "Copied"; };
    $("#fl").innerHTML = F.length ? F.map(x => `<li class="${x[1]}">${x[0] ? `Record on line ${x[0]}: ` : ""}${esc(x[2])}</li>`).join("") : "";
    $("#tl").innerHTML = `<thead><tr><th>#</th><th>Time (UTC)</th><th>Event</th><th>Action</th><th>Rule</th><th>Decision</th><th></th></tr></thead><tbody>` + recs.map((x, k) => {
      const d = DEC[x.r.decision] || ["", x.r.decision || "–"];
      return `<tr class="${x.f.length ? "hasf" : ""}" data-k="${k}"><td>${esc(x.r.seq)}</td><td>${esc((x.r.ts || "").replace("T", " ").replace("Z", ""))}</td><td>${esc(x.r.event || "")}</td><td><code>${esc(x.r.action || "")}</code></td><td>${esc(x.r.rule || "")}</td><td><span class="pill ${d[0]}">${d[1]}</span></td><td>${x.f.length ? '<span class="pill red">■ problem</span>' : ""}</td></tr>`;
    }).join("") + "</tbody>";
    document.querySelectorAll("#tl tbody tr").forEach(tr => tr.onclick = () => show(+tr.dataset.k));
    show(recs.findIndex(x => x.f.length) >= 0 ? recs.findIndex(x => x.f.length) : recs.findIndex(x => x.r.decision === "blocked") >= 0 ? recs.findIndex(x => x.r.decision === "blocked") : 0);
    $("#res").scrollIntoView({ behavior: "smooth", block: "start" });
  }
  function show(k) {
    const x = recs[k]; if (!x) return; const r = x.r;
    document.querySelectorAll("#tl tbody tr").forEach(tr => tr.classList.toggle("on", +tr.dataset.k === k));
    const rel = r.request ? recs.filter(y => y.r.request === r.request && y !== x) : [];
    const args = r.args ? Object.entries(r.args).map(([a, v]) => `<li><code>${esc(a)}</code>: ${String(v).startsWith("hmac-sha256:") ? '<span class="mu">hidden, fingerprint kept</span>' : esc(v)}</li>`).join("") : "";
    $("#rc").innerHTML = `<h3>Record ${esc(r.seq)}: ${esc(r.action || r.event)}</h3>
      <dl><dt>What</dt><dd>${esc(r.event)}${r.action ? ` · <code>${esc(r.action)}</code>` : ""}${r.decision ? ` · ${esc((DEC[r.decision] || [, r.decision])[1])}` : ""}</dd>
      ${args ? `<dt>With</dt><dd><ul>${args}</ul></dd>` : ""}
      <dt>Why</dt><dd>${r.reason ? "“" + esc(r.reason) + "” (the agent’s stated reason)" : r.detail ? esc(r.detail) : '<span class="mu">not recorded</span>'}</dd>
      <dt>Policy</dt><dd>${esc(r.rule || "–")}</dd>
      <dt>Who decided</dt><dd>${r.approver ? esc(r.approver) + (r.approval_ref ? ` · ref ${esc(r.approval_ref)}` : "") : r.decision === "blocked" || r.decision === "contained" ? "The gate, by policy" : r.rule === "allowed" ? "Allowed by policy without approval" : '<span class="mu">–</span>'}</dd>
      ${rel.length ? `<dt>Same request</dt><dd>${rel.map(y => `record ${esc(y.r.seq)} (${esc((DEC[y.r.decision] || [, y.r.decision])[1])}${y.r.approver ? " by " + esc(y.r.approver) : ""})`).join(", ")}</dd>` : ""}
      ${r.context ? `<dt>Context</dt><dd><code>${esc(r.context.slice(0, 30))}…</code> <span class="mu">fingerprint of what the agent was reading; matches only the exact original</span></dd>` : ""}
      <dt>Fingerprint</dt><dd><code class="h">${esc(r.hash)}</code>${x.ok ? "" : ' <span class="pill red">■ does not match</span>'}</dd>
      <dt>Links to</dt><dd><code class="h">${esc(r.prev)}</code></dd></dl>
      ${x.f.length ? `<ul class="fl">${x.f.map(f => `<li class="${f[0]}">${esc(f[1])}</li>`).join("")}</ul>` : ""}`;
  }
  $("#tf").addEventListener("change", e => { const f = e.target.files[0]; if (!f) return; const r = new FileReader(); r.onload = () => check(r.result, f.name); r.readAsText(f); });
  $("#smp").addEventListener("click", () => { const go = () => check(window.ANGELOS_TRACE_SAMPLE, "sample-trace.jsonl"); if (window.ANGELOS_TRACE_SAMPLE) return go(); const s = document.createElement("script"); s.src = "sample-trace.js"; s.onload = go; document.head.appendChild(s); });
  $("#tamper").addEventListener("click", () => {
    const go = () => { const L = window.ANGELOS_TRACE_SAMPLE.trim().split("\n"); const r = JSON.parse(L[3]); r.decision = "executed"; r.event = "action"; L[3] = JSON.stringify(r); L.splice(6, 1); check(L.join("\n"), "sample-trace-tampered.jsonl"); };
    if (window.ANGELOS_TRACE_SAMPLE) return go(); const s = document.createElement("script"); s.src = "sample-trace.js"; s.onload = go; document.head.appendChild(s);
  });
  $("#cp").addEventListener("change", () => { if (recs.length && window._lastText) check(window._lastText, window._lastName); });
})();
