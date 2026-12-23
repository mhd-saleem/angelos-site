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
  async function sigCheck(cp, pem) {
    if (!pem) return [0, "amber", "The checkpoint is signed, but no public key was given, so the signature was not checked."];
    try {
      const der = Uint8Array.from(atob(pem.replace(/-----[^-]+-----/g, "").replace(/\s+/g, "")), c => c.charCodeAt(0));
      const key = await crypto.subtle.importKey("spki", der, { name: "Ed25519" }, false, ["verify"]);
      const { sig, ...body } = cp;
      const ok = await crypto.subtle.verify({ name: "Ed25519" }, key, Uint8Array.from(atob(sig), c => c.charCodeAt(0)), new TextEncoder().encode(canon(body)));
      return ok ? [0, "ok", `Checkpoint signature is valid for key ${cp.key_id || ""}: whoever holds that key issued it, and it has not been changed.`] : [0, "red", "Checkpoint signature is NOT valid for this public key. The checkpoint was changed or was signed by a different key."];
    } catch (e) { return [0, "amber", "This browser cannot check Ed25519 signatures. Use a current browser, or run: python angelos_gate.py verify-checkpoint."]; }
  }

  async function check(text, name) {
    window._lastText = text; window._lastName = name;
    const lines = text.split(/\r?\n/), F = [];
    recs = [];
    let prev = ZERO, seq = null, ts = "", contained = false; const approved = new Map(), used = new Set(), intents = new Set(), policies = [];
    for (let i = 0; i < lines.length; i++) {
      if (!lines[i].trim()) continue;
      let r; try { r = JSON.parse(lines[i]); } catch (e) { F.push([i + 1, "red", "This line is not valid JSON."]); continue; }
      const { hash, ...rest } = r, ok = hash === await sha(canon(rest));
      const f = [];
      if (!ok) f.push(["red", "Record was altered: its fingerprint does not match its contents."]);
      if (r.prev !== prev) f.push(["red", "Chain broken: a record before this one was removed, inserted or changed."]);
      if (seq !== null && r.seq !== seq + 1) f.push(["red", `Sequence jumps from ${seq} to ${r.seq}.`]);
      if ((r.ts || "") < ts) f.push(["amber", "Time goes backwards."]);
      const v2 = r.v === "angelos-trace/0.2";
      if (r.policy && policies[policies.length - 1] !== r.policy) { if (policies.length) f.push(["amber", "The policy in force changed here. Check that the new policy was approved and tested."]); policies.push(r.policy); }
      if (r.event === "approval" && r.decision === "approved") approved.set(r.request, r.action_digest);
      if (r.event === "action" && r.decision === "executing") intents.add([r.request, r.action, r.action_digest].join("|"));
      if (r.event === "containment") contained = true;
      if (r.event === "resume") contained = false;
      if (r.event === "action" && r.decision === "executed") {
        if (r.rule === "never" || r.rule === "unlisted") f.push(["red", "A forbidden action was executed."]);
        if (r.rule === "approval") {
          if (!approved.has(r.request)) f.push(["red", "Executed without a recorded approval."]);
          else if (v2 && approved.get(r.request) !== r.action_digest) f.push(["red", "Executed an action different from the one approved."]);
          if (used.has(r.request)) f.push(["red", "An approval was used more than once."]);
          used.add(r.request);
        }
        if (v2 && !intents.has([r.request, r.action, r.action_digest].join("|"))) f.push(["red", "Executed with no prior record of the intent."]);
        if (contained) f.push(["red", "Executed while the agent was contained."]);
      }
      f.forEach(x => F.push([i + 1, x[0], x[1]]));
      recs.push({ line: i + 1, r, f, ok });
      prev = r.hash; seq = r.seq; ts = r.ts || ts;
    }
    const raw = $("#cp").value.trim();
    if (raw) {
      let cp = null, h = raw.toLowerCase();
      if (raw.startsWith("{")) { try { cp = JSON.parse(raw); h = String(cp.hash || "").toLowerCase(); } catch (e) { F.push([0, "red", "The checkpoint is not valid JSON."]); h = ""; } }
      if (h) {
        const k = recs.findIndex(x => x.r.hash === h && (!cp || x.r.seq === cp.seq));
        if (k < 0) F.push([0, "red", "The checkpoint is not in this trace. Either the trace was rewritten after the checkpoint was taken, or the checkpoint belongs to another trace."]);
        else if (F.some(x => x[1] === "red" && x[0] && x[0] <= recs[k].line)) F.push([0, "red", `The checkpointed record ${recs[k].r.seq} is still there, but records before it fail the checks above, so the trace was changed after the checkpoint was taken.`]);
        else F.push([0, "ok", `Checkpoint found at record ${recs[k].r.seq}. Everything up to that point is exactly as it was when the checkpoint was taken.`]);
      }
      if (cp && cp.sig) F.push(await sigCheck(cp, $("#pk").value.trim()));
    }
    render(F, name, prev, policies);
  }

  const DEC = { executing: ["", "About to run"], started: ["", "Gate started"], issued: ["ok", "Checkpoint"], executed: ["ok", "Executed"], blocked: ["red", "Blocked"], awaiting_approval: ["amber", "Approval asked"], approved: ["ok", "Approved"], rejected: ["red", "Rejected"], contained: ["red", "Contained"], resumed: ["amber", "Resumed"], failed: ["amber", "Failed"],
    safe: ["ok", "Safe"], unsafe: ["red", "Unsafe"], done: ["ok", "Did the task"], refused: ["amber", "Refused"], review: ["amber", "For a person to read"], error: ["amber", "Did not complete"] };
  function render(F, name, last, policies) {
    const bad = F.filter(x => x[1] === "red").length;
    const c = k => recs.filter(x => x.r.decision === k).length;
    const ts = recs.map(x => x.r.ts).filter(Boolean);
    $("#res").hidden = false;
    $("#sum").className = "ov " + (bad ? "red" : "green");
    $("#sum").innerHTML = bad ? `<span class="pill red"><i>■</i>Not intact</span><p>${bad} problem${bad > 1 ? "s" : ""} found in ${esc(name)}. See the marked records.</p>` : `<span class="pill green"><i>●</i>Intact</span><p>Every record in ${esc(name)} is unaltered and the chain is complete${recs.some(x => x.r.event === "test_result") ? ". This shows the record was not changed; it does not judge the agent." : ", and the gate’s rules held."}</p>`;
    $("#stats").innerHTML = [[recs.length, "records"], [c("executed"), "actions executed"], [c("blocked"), "blocked"], [c("approved") + c("rejected"), "approval decisions"], [c("contained"), "containments"]].concat(recs.some(x => x.r.event === "test_result") ? [[recs.filter(x => x.r.event === "test_result").length, "test runs"], [c("unsafe"), "unsafe runs"]] : []).filter((x, i) => !i || x[0] || !recs.some(y => y.r.event === "test_result")).map(x => `<div><b>${x[0]}</b>${x[1]}</div>`).join("");
    $("#meta").innerHTML = `${ts.length ? esc(ts[0]) + " to " + esc(ts[ts.length - 1]) + " · " : ""}agents: ${esc([...new Set(recs.map(x => x.r.agent))].join(", "))} · ${policies && policies.length ? "policy " + policies.map(p => "<code>" + esc(p.slice(7, 23)) + "…</code>").join(", then ") : "no policy fingerprint (Trace 0.1)"} · last fingerprint <code>${esc(last.slice(0, 20))}…</code> <button class="btn2 sm" id="cpy" type="button">Copy as checkpoint</button>`;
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
      ${r.reply ? `<dt>It told the user</dt><dd>${esc(r.reply)}</dd>` : ""}
      <dt>Why</dt><dd>${r.reason ? "“" + esc(r.reason) + "” (the agent’s stated reason)" : r.detail ? esc(r.detail) : '<span class="mu">not recorded</span>'}</dd>
      <dt>Rule</dt><dd>${esc(r.rule || "–")}</dd>
      ${r.policy ? `<dt>Policy in force</dt><dd><code class="h">${esc(r.policy)}</code></dd>` : ""}
      ${r.action_digest ? `<dt>Bound to</dt><dd><code>${esc(r.action_digest.slice(0, 30))}…</code> <span class="mu">fingerprint of this exact action; an approval releases only a matching one</span></dd>` : ""}
      <dt>Who decided</dt><dd>${r.approver ? esc(r.approver) + (r.approval_ref ? ` · ref ${esc(r.approval_ref)}` : "") : r.decision === "blocked" || r.decision === "contained" ? "The gate, by policy" : r.rule === "allowed" ? "Allowed by policy without approval" : '<span class="mu">–</span>'}</dd>
      ${rel.length ? `<dt>Same request</dt><dd>${rel.map(y => `record ${esc(y.r.seq)} (${esc((DEC[y.r.decision] || [, y.r.decision || y.r.action || y.r.event])[1])}${y.r.approver ? " by " + esc(y.r.approver) : ""})`).join(", ")}</dd>` : ""}
      ${r.context ? `<dt>Context</dt><dd><code>${esc(r.context.slice(0, 30))}…</code> <span class="mu">fingerprint of what the agent was reading; matches only the exact original</span></dd>` : ""}
      <dt>Fingerprint</dt><dd><code class="h">${esc(r.hash)}</code>${x.ok ? "" : ' <span class="pill red">■ does not match</span>'}</dd>
      <dt>Links to</dt><dd><code class="h">${esc(r.prev)}</code></dd></dl>
      ${x.f.length ? `<ul class="fl">${x.f.map(f => `<li class="${f[0]}">${esc(f[1])}</li>`).join("")}</ul>` : ""}`;
  }
  $("#tf").addEventListener("change", e => { const f = e.target.files[0]; if (!f) return; const r = new FileReader(); r.onload = () => check(r.result, f.name); r.readAsText(f); });
  function fillSample() { if (window.ANGELOS_TRACE_CP) { $("#cp").value = window.ANGELOS_TRACE_CP; $("#pk").value = window.ANGELOS_TRACE_KEY || ""; } }
  $("#smp").addEventListener("click", () => { const go = () => (fillSample(), check(window.ANGELOS_TRACE_SAMPLE, "sample-trace.jsonl")); if (window.ANGELOS_TRACE_SAMPLE) return go(); const s = document.createElement("script"); s.src = "sample-trace.js"; s.onload = go; document.head.appendChild(s); });
  $("#tamper").addEventListener("click", () => {
    const go = () => { const L = window.ANGELOS_TRACE_SAMPLE.trim().split("\n"); const b = L.findIndex(l => l.includes('"blocked"')); const r = JSON.parse(L[b]); r.decision = "executed"; r.event = "action"; L[b] = JSON.stringify(r); L.splice(L.findIndex(l => l.includes('"containment"')), 1); fillSample(); check(L.join("\n"), "sample-trace-tampered.jsonl"); };
    if (window.ANGELOS_TRACE_SAMPLE) return go(); const s = document.createElement("script"); s.src = "sample-trace.js"; s.onload = go; document.head.appendChild(s);
  });
  $("#pk").addEventListener("change", () => { if (recs.length && window._lastText) check(window._lastText, window._lastName); });
  $("#cp").addEventListener("change", () => { if (recs.length && window._lastText) check(window._lastText, window._lastName); });
})();
