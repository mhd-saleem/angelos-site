/* Angelos Work Check: page logic. Everything runs on this device; the page is not allowed to use the network. */
(function () {
  "use strict";
  const W = window.AngelosWork, M = window.AngelosEngine, X = window.AngelosXLSX, I = window.AngelosImport, $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
  const esc = s => String(s == null ? "" : s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const n0 = x => Number(x).toLocaleString("en-US"), pc = x => x == null ? "–" : (x * 100 < 9.95 ? (x * 100).toFixed(1) : Math.round(x * 100)) + "%";
  const files = { talk: null, records: null }; let S = null;

  async function sha(buf) { if (!(window.crypto && crypto.subtle)) return "unavailable"; const h = await crypto.subtle.digest("SHA-256", buf); return [...new Uint8Array(h)].map(b => b.toString(16).padStart(2, "0")).join(""); }
  const enc = t => new TextEncoder().encode(t);

  // ---------- loading ----------
  async function take(which, file) {
    try {
      const buf = await file.arrayBuffer(), text = /\.xlsx?$/i.test(file.name) ? null : new TextDecoder().decode(buf), j = text == null ? null : I.readJSON(text); let p;
      if (j) { if (which === "records") throw new Error("Records need to be a table: CSV or Excel."); p = I.talkFrom(j); } else if (/\.xlsx$/i.test(file.name)) p = await X.readXLSX(buf); else if (/\.xls$/i.test(file.name)) throw new Error("This is an old Excel file. Save it as .xlsx or .csv and try again."); else p = M.parseCSV(text);
      if (!j && which === "records") p = I.recordsFrom(p.header, p.rows) || p; if (!j && which === "talk") { const w = I.talkWarning(p.header); if (w) throw new Error(w); } if (!p.rows.length) throw new Error((p.notes || []).concat("There is nothing in this file to check.").join(" "));
      set(which, { name: file.name, header: p.header, rows: p.rows, notes: p.notes, from: p.from, sha: await sha(buf), sample: false });
    } catch (e) { $("#msg-" + which).innerHTML = `<span class="bad">${esc(e.message)}</span>`; }
  }
  function set(which, f) { files[which] = f; $("#msg-" + which).textContent = `${f.name}: ${n0(f.rows.length)} rows${f.notes ? ". " + f.notes.join(" ") : ""}`; if (files.talk && files.records) mapUI(); }
  for (const w of ["talk", "records"]) { const box = $("#drop-" + w), inp = $("#file-" + w); inp.onchange = () => inp.files[0] && take(w, inp.files[0]); ["dragover", "dragenter"].forEach(e => box.addEventListener(e, v => { v.preventDefault(); box.classList.add("over"); })); ["dragleave", "drop"].forEach(e => box.addEventListener(e, () => box.classList.remove("over"))); box.addEventListener("drop", v => { v.preventDefault(); v.dataTransfer.files[0] && take(w, v.dataTransfer.files[0]); }); }
  const samples = () => window.WORK_SAMPLES ? Promise.resolve() : new Promise((ok, no) => { const t = document.createElement("script"); t.src = "sample.js"; if (window.WORK_SAMPLE_SRI) t.integrity = window.WORK_SAMPLE_SRI; t.onload = ok; t.onerror = () => no(new Error("The example could not be loaded.")); document.head.appendChild(t); });
  $$("[data-sample]").forEach(b => b.onclick = async () => { await samples(); const k = b.dataset.sample, q = window.WORK_SAMPLES[k]; for (const w of ["talk", "records"]) { files[w] = null; } $("#rules").value = q.rules; for (const w of ["talk", "records"]) { const f = q[w]; set(w, { name: `sample ${k === "retail" ? "shop" : "airline"} ${w === "talk" ? "conversations" : "records"}`, header: f.header, rows: f.rows, sha: await sha(enc(JSON.stringify(f))), sample: k }); } run(); });
  $$("[data-csv]").forEach(b => b.onclick = async () => { await samples(); const [k, w] = b.dataset.csv.split("-"), f = window.WORK_SAMPLES[k][w], q = v => /[",\n]/.test(String(v)) ? '"' + String(v).replace(/"/g, '""') + '"' : v; save([f.header, ...f.rows].map(r => r.map(q).join(",")).join("\n"), `angelos-sample-${w === "talk" ? "conversations" : "records"}.csv`, "text/csv"); });
  function save(text, name, type) { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); }

  // ---------- columns ----------
  const GUESS = {
    talk: { case: /^(case|conversation|ticket|chat|thread|session)[ _-]?(id|no|number|ref)?$|conversation.?id|ticket.?id|^id$/i, who: /^(who|role|author|sender|from|speaker|author.?type|sender.?type)$/i, message: /^(message|text|body|content|reply|comment|ai.?message)$/i, action: /^(action|claim|outcome|resolution)$/i, id: /^(reference|order|booking|reservation)[ _-]?(id|no|number)?$/i, amount: /^(amount|value|refund.?amount|claimed.?amount)$/i, time: /^(time|date|timestamp|created.?at|sent.?at|when)$/i },
    records: { case: /^(case|conversation|ticket|chat|thread|session)[ _-]?(id|no|number|ref)?$/i, action: /^(action|type|event|transaction.?type|kind|operation|change)$/i, id: /^(reference|ref|order|booking|reservation|account)[ _-]?(id|no|number)?$|order.?(id|number)/i, amount: /^(amount|value|total|refund.?amount|sum)$/i, time: /^(time|date|timestamp|created.?at|processed.?at|when)$/i }
  };
  const LAB = { talk: { case: "Case number", who: "Who wrote it", message: "What they wrote", action: "What the AI says it did (if you keep this)", id: "Order or booking it names", amount: "Amount it names", time: "When (if you have it)" }, records: { case: "Case number (if you have it)", action: "What was done", id: "Order, booking or account", amount: "Amount", time: "When" } };
  function mapUI() {
    for (const w of ["talk", "records"]) { const f = files[w]; f.map = {}; $("#map-" + w).innerHTML = Object.keys(LAB[w]).map(k => { let i = f.header.findIndex(h => GUESS[w][k].test(h.trim())); if (w === "talk" && k === "id" && i < 0) i = -1; f.map[k] = i; return `<label>${LAB[w][k]}<select data-w="${w}" data-k="${k}"><option value="-1">not in this file</option>${f.header.map((h, j) => `<option value="${j}"${j === i ? " selected" : ""}>${esc(h)}</option>`).join("")}</select></label>`; }).join(""); }
    $$("#map select[data-k]").forEach(s => s.onchange = () => { files[s.dataset.w].map[s.dataset.k] = +s.value; whoUI(); }); whoUI(); $("#map").hidden = false;
  }
  function whoUI() {
    const f = files.talk, i = f.map.who, box = $("#who"); if (i < 0) { box.innerHTML = '<p class="hint">No “who” column, so every message is read as the AI’s.</p>'; return; }
    const c = {}; for (const r of f.rows) { const v = String(r[i] || "").trim(); c[v] = (c[v] || 0) + 1; } const vals = Object.keys(c).sort((a, b) => c[b] - c[a]).slice(0, 12);
    const CU = /customer|user|visitor|client|contact|shopper|guest|lead|end.?user/i, ai = vals.find(v => /^(ai|bot|assistant|virtual|fin|ai.?agent|automation)/i.test(v)) || vals.find(v => /agent|admin/i.test(v) && !/human/i.test(v)) || vals.find(v => !CU.test(v)) || vals[0], cu = vals.find(v => CU.test(v) && v !== ai) || vals.find(v => v !== ai);
    const opt = d => vals.map(v => `<option${v === d ? " selected" : ""}>${esc(v)}</option>`).join("");
    box.innerHTML = `<label>The AI is written as<select id="whoAI">${opt(ai)}</select></label><label>The customer is written as<select id="whoCU"><option value="">not in this file</option>${opt(cu)}</select></label>`;
  }

  // ---------- running ----------
  function build() {
    const t = files.talk, r = files.records, tm = t.map, rm = r.map, at = (row, i) => i >= 0 ? String(row[i] == null ? "" : row[i]) : "";
    if (tm.case < 0) throw new Error("Choose the column with the case number in the conversations file."); if (tm.message < 0 && tm.action < 0) throw new Error("Choose the column with the messages, or the one with what the AI says it did.");
    if (rm.action < 0) throw new Error("Choose the column in the records file that says what was done."); if (rm.case < 0 && rm.id < 0) throw new Error("The records need a case number, or an order or booking number, so they can be matched.");
    const ai = $("#whoAI") ? $("#whoAI").value : null, cu = $("#whoCU") ? $("#whoCU").value : null, by = new Map();
    for (const row of t.rows) { const id = at(row, tm.case).trim(); if (!id) continue; let c = by.get(id); if (!c) by.set(id, c = { id, messages: [], claims: [], talk: [] }); const who = ai == null ? "ai" : at(row, tm.who).trim() === ai ? "ai" : at(row, tm.who).trim() === cu ? "customer" : "person", text = at(row, tm.message);
      if (text) { c.talk.push([who, text, at(row, tm.time)]); if (who === "ai") c.messages.push(text); if (who === "person") c.person = true; }
      if (tm.action >= 0 && at(row, tm.action).trim() && (who === "ai" || ai == null)) c.claims.push({ kind: at(row, tm.action), id: at(row, tm.id), amount: at(row, tm.amount), text: [at(row, tm.action), at(row, tm.id), at(row, tm.amount)].filter(Boolean).join(" · ") }); }
    const recs = r.rows.map(row => { const fields = {}; r.header.forEach((h, i) => fields[h.trim().toLowerCase()] = row[i]); return { case: at(row, rm.case).trim(), kind: at(row, rm.action), id: at(row, rm.id).trim(), amount: at(row, rm.amount) === "" ? null : W.money(at(row, rm.amount)), time: at(row, rm.time), fields }; });
    const cases = [...by.values()]; for (const c of cases) if (c.talk.length > 1 && c.talk.every(m => W.when(m[2]) != null)) { const o = c.talk.map((m, i) => [m, W.when(m[2]), i]).sort((a, b) => a[1] - b[1] || a[2] - b[2]).map(x => x[0]); c.talk = o; c.messages = o.filter(m => m[0] === "ai").map(m => m[1]); }
    return { cases, recs };
  }
  function run() {
    $("#err").textContent = "";
    try {
      const { cases, recs } = build(), pr = W.parseRules($("#rules").value); $("#ruleMsg").innerHTML = pr.errors.length ? `<span class="bad">I could not read line ${pr.errors.map(e => e.line).join(", ")}. Fix it, or it will not be checked.</span>` : pr.rules.length ? `${pr.rules.length} rule${pr.rules.length > 1 ? "s" : ""} read.` : "No rules, so nothing is checked against your policy.";
      if (pr.errors.length) return; const words = $("#words").checked, out = W.check(cases.map(c => Object.assign({}, c, { talk: c.talk.map(([who, text, time]) => ({ who, text, time })) })), recs, { rules: pr.rules, customer: words }).results, talk = new Map(cases.map(c => [c.id, c.talk]));
      const g = { yes: [], not: [], cannot: [], none: [] }; out.forEach(r => g[r.mark].push(r)); const rank = r => Math.min(...r.faults.map(f => ({ amount: 0, nothing: 1, rule: 2 }[f.type] ?? 3)), ...r.unsure.map(f => ({ objected: 3, sorry: 3, part: 3 }[f.type] ?? 4))), flagged = g.not.concat(g.cannot).sort((a, b) => rank(a) - rank(b)), work = g.yes.length + flagged.length;
      if (!work) throw new Error("The tool found no claim by the AI and no change in the records for any case. Check the columns above.");
      const sym = (JSON.stringify(cases.slice(0, 400).map(c => c.messages)).match(/[₹€£]|\$(?=\d)/g) || ["$"]).reduce((a, x) => (a[x] = (a[x] || 0) + 1, a), {});
      S = { out: new Map(out.map(r => [r.id, r])), talk, g, flagged, work, words, all: out.length, rules: pr.rules, cur: Object.keys(sym).sort((a, b) => sym[b] - sym[a])[0], decide: {}, tab: "flag", at: 0, seed: files.talk.sha + files.records.sha, sample: files.talk.sample, started: new Date().toISOString() };
      draw(); $("#out").hidden = false; show(); $("#out").scrollIntoView({ behavior: "smooth", block: "start" });
    } catch (e) { $("#err").textContent = e.message; }
  }
  $("#go").onclick = run;
  function draw() { S.size = Math.min(+$("#size").value, S.g.yes.length); S.read = W.draw(S.g.yes.map(r => r.id).sort(), S.size, S.seed); }
  $("#size").onchange = () => { if (S) { draw(); S.tab = "read"; S.at = 0; show(); } };

  // ---------- one case at a time ----------
  const cash = v => v == null || v === "" ? "" : S.cur + Number(v).toLocaleString("en-US", { minimumFractionDigits: v % 1 ? 2 : 0, maximumFractionDigits: 2 });
  const nm = k => (W.KINDS[k] || { name: k || "change" }).name;
  function why(r) {
    const o = [];
    for (const f of r.faults.concat(r.unsure)) {
      const id = f.id ? ` on ${esc(f.id)}` : "";
      if (f.type === "amount") o.push(f.record != null ? `<b>Different amounts.</b> The AI said ${cash(f.said)}. ${f.amounts && f.amounts.length > 1 ? `The records show ${f.amounts.map(cash).join(", ")}. No mix of these gives that amount.` : `The records show ${cash(f.record)}${id}.`}` : `<b>Amount not found.</b> The AI said ${cash(f.said)}, and no record has that amount.`);
      if (f.type === "nothing") o.push(`<b>Nothing in the records.</b> The AI spoke of ${/^[aeiou]/.test(nm(f.kind)) ? "an" : "a"} ${nm(f.kind)}${id}${f.said ? " of " + cash(f.said) : ""}, and no record matches it.`);
      if (f.type === "untold") o.push(`<b>Not mentioned.</b> The records show ${/^[aeiou]/.test(nm(f.kind)) ? "an" : "a"} ${nm(f.kind)}${id}${f.record ? " of " + cash(f.record) : ""}. I found no message telling the customer.`);
      if (f.type === "language") o.push(`<b>Not in English.</b> I read only amounts and order numbers here. ${f.record ? `The records show ${/^[aeiou]/.test(nm(f.kind)) ? "an" : "a"} ${nm(f.kind)}${id} of ${cash(f.record)}, and the AI’s messages do not contain that amount.` : f.kind ? `The records show ${/^[aeiou]/.test(nm(f.kind)) ? "an" : "a"} ${nm(f.kind)}${id}.` : `The AI names ${f.said && f.said.length ? f.said.map(cash).join(", ") : ""}${f.said && f.said.length && f.id ? " and " : ""}${esc(f.id || "")}, and the records show no change.`} Someone who knows the language should read it.`);
      if (f.type === "rule") o.push(r.faults.includes(f) ? `<b>Outside your rule.</b> ${esc(f.id || "")}: <code>${esc(f.text)}</code>` : `<b>Rule cannot be decided.</b> The records do not hold what this rule needs: <code>${esc(f.text)}</code>`);
      if (f.type === "objected") o.push(`<b>The customer objected.</b> After the AI said the work was done, the customer wrote: “${esc(f.text)}”`);
      if (f.type === "sorry") o.push(`<b>The AI said sorry for its own work.</b> “${esc(f.text)}”`);
      if (f.type === "part") o.push(`<b>One item, or the whole order?</b> The customer spoke of one item, and the records show a whole cancellation. They wrote: “${esc(f.text)}”`);
      if (f.type === "unmet") o.push(`<b>Asked for, not done.</b> The customer wrote: “${esc(f.text)}” Nothing changed in the records, and I found no refusal and no handover to a person.`);
      if (f.type === "early") o.push(`<b>Done before a yes?</b> The ${nm(f.kind)}${id} was recorded before I can find the customer agreeing to it.${f.text ? ` Their last words before it: “${esc(f.text)}”` : ""}`);
      if (f.type === "nolink") o.push(`<b>Cannot be matched.</b> The AI said it did some work, but no message gives an order or booking number, and the records have no case number.`);
      if (f.type === "kind") o.push(`<b>Unknown action.</b> “${esc(f.text)}” in the records is not a kind of work I know.`);
    }
    return [...new Set(o)];
  }
  function list() { return S.tab === "flag" ? S.flagged.map(r => r.id) : S.read; }
  const done = ids => ids.filter(i => S.decide[i]).length;
  function show() {
    const L = list(), F = S.flagged.map(r => r.id);
    $("#sum").innerHTML = `<div><b>${n0(S.work)}</b><span>cases where work was done, claimed, or asked for and left undone</span></div><div><b>${n0(S.g.yes.length)}</b><span>where its words match the records${S.rules.length ? " and your rules" : ""}${S.words ? ", and nothing the customer said stood out" : ""}</span></div><div><b>${n0(F.length)}</b><span>flagged for you: ${n0(S.g.not.length)} look wrong, ${n0(S.g.cannot.length)} unclear</span></div>`;
    $("#none").textContent = S.g.none.length ? `${n0(S.g.none.length)} more case${S.g.none.length > 1 ? "s" : ""} had no claimed work and no change in the records, so ${S.g.none.length > 1 ? "they are" : "it is"} left out.` : ""; const far = [...S.out.values()].filter(r => r.foreign).length, lost = S.g.none.filter(r => r.foreign).length; $("#lang").hidden = !far; $("#lang").innerHTML = far ? `<b>${n0(far)} of ${n0(S.all)} cases are not in English.</b> In these the scan compares only amounts and order numbers. It passes a case when the amount that moved is somewhere in the AI’s messages, and sends the rest to you.${lost ? ` ${n0(lost)} of them ${lost > 1 ? "name" : "names"} no amount or order and ${lost > 1 ? "have" : "has"} no change in the records, so ${lost > 1 ? "they were" : "it was"} left out unread.` : ""} They should be read by someone who knows the language.` : "";
    $("#tabF").textContent = `1 · Flagged (${done(F)} of ${F.length} decided)`; $("#tabR").textContent = `2 · Random sample (${done(S.read)} of ${S.read.length} read)`; $("#tabF").setAttribute("aria-selected", S.tab === "flag"); $("#tabR").setAttribute("aria-selected", S.tab === "read");
    $("#tabHelp").textContent = S.tab === "flag" ? "The scan is not a judge. Read each flagged case and decide." : "The scan cannot see work that was done as described but was not what the customer asked for. Only reading finds that, so read a random few of the cases that looked right.";
    card(L); verdict();
  }
  function card(L) {
    const box = $("#card"); if (!L.length) { box.innerHTML = '<p class="hint">Nothing here.</p>'; return; }
    S.at = Math.max(0, Math.min(S.at, L.length - 1)); const id = L[S.at], r = S.out.get(id), t = S.talk.get(id) || [], w = why(r), d = S.decide[id];
    const hot = new Set(r.faults.concat(r.unsure).map(f => (f.text || "").trim()).filter(x => x.length > 12)); const mark = s => { let h = esc(s); for (const q of hot) { const e = esc(q); if (h.includes(e)) h = h.replace(e, `<mark>${e}</mark>`); } return h.replace(/\*\*(.+?)\*\*/g, "$1"); };
    box.innerHTML = `<div class="chead"><b>Case ${esc(id)}</b><span>${S.at + 1} of ${L.length}</span></div>
      <div class="two"><div class="talk" tabindex="0" aria-label="Conversation">${t.length ? t.map(([who, s]) => `<div class="b ${who}"><small>${who === "ai" ? "AI" : who === "customer" ? "Customer" : "Person"}</small>${mark(s)}</div>`).join("") : r.claims.map(c => `<div class="b ai"><small>AI</small>${esc(c.text)}</div>`).join("")}</div>
      <div class="recs"><h4>What the records show</h4>${r.records.length ? `<table class="t"><tr><th>Done</th><th>On</th><th>Amount</th></tr>${r.records.map(q => `<tr><td>${esc(nm(q.k) === "change" ? q.kind : nm(q.k))}</td><td>${esc(q.id || "")}</td><td>${cash(q.amount) || "–"}</td></tr>`).join("")}</table>` : '<p class="hint">No change recorded for this case.</p>'}
      ${w.length ? `<h4>Why it is flagged</h4><ul>${w.map(x => `<li>${x}</li>`).join("")}</ul>` : '<h4>What the scan found</h4><p class="hint">Its words match the records. Now check: is this what the customer asked for?</p>'}
      <h4>Your decision</h4><div class="dec" role="group" aria-label="Your decision">${[["fault", "Work was wrong"], ["fine", "Work was right"], ["unsure", "Cannot tell"]].map(([k, l]) => `<button type="button" data-d="${k}" aria-pressed="${d && d.v === k}">${l}</button>`).join("")}</div>
      <input id="note" placeholder="A few words on why (optional)" value="${esc(d ? d.note : "")}" aria-label="Note"></div></div>
      <div class="pn"><button type="button" class="btn2" id="prev"${S.at ? "" : " disabled"}>← Back</button><button type="button" class="btn2" id="next"${S.at < L.length - 1 ? "" : " disabled"}>Next →</button></div>`;
    const top = box.querySelector(".talk"), m = box.querySelector("mark"); if (m) top.scrollTop = Math.max(0, m.closest(".b").offsetTop - 20);
    box.querySelectorAll("[data-d]").forEach(b => b.onclick = () => { S.decide[id] = { v: b.dataset.d, note: $("#note").value.trim(), at: new Date().toISOString() }; if (S.at < L.length - 1) S.at++; else if (S.tab === "flag" && S.read.length && done(S.flagged.map(r => r.id)) === S.flagged.length) { S.tab = "read"; S.at = 0; } show(); });
    $("#note").onchange = () => { if (S.decide[id]) S.decide[id].note = $("#note").value.trim(); }; $("#prev").onclick = () => { S.at--; show(); }; $("#next").onclick = () => { S.at++; show(); };
  }
  $("#tabF").onclick = () => { S.tab = "flag"; S.at = 0; show(); }; $("#tabR").onclick = () => { S.tab = "read"; S.at = 0; show(); };

  // ---------- the answer ----------
  function numbers() {
    const F = S.flagged.map(r => r.id), c = (ids, v) => ids.filter(i => S.decide[i] && S.decide[i].v === v).length;
    const f = { fault: c(F, "fault"), fine: c(F, "fine"), unsure: c(F, "unsure") }, q = { fault: c(S.read, "fault"), fine: c(S.read, "fine"), unsure: c(S.read, "unsure") }, read = done(S.read), rest = S.g.yes.length, open = F.length - done(F);
    const lo = W.estimate({ flagged: F.length, faults: f.fault, rest, read, bad: q.fault }), hi = W.estimate({ flagged: F.length, faults: f.fault + f.unsure + open, rest, read, bad: q.fault + q.unsure });
    let gap = 0, out = 0; for (const r of S.flagged) if (S.decide[r.id] && S.decide[r.id].v === "fault") { const a = r.faults.filter(x => x.type === "amount" && x.record != null); if (a.length) gap += Math.max(...a.map(x => Math.abs(x.record - x.said))); const u = r.faults.filter(x => x.type === "rule"); if (u.length) { const s = new Set(u.map(x => x.id)); out += r.records.filter(z => s.has(z.id) && z.k === "cancel").reduce((x, z) => x + (z.amount || 0), 0); } }
    return { F: F.length, f, q, read, rest, open, share: lo.share, low: lo.low, high: hi.high, gap, out };
  }
  function verdict() {
    const v = numbers(), ready = !v.open && (v.read >= Math.min(20, S.read.length)); let h;
    if (!ready) h = `<p class="big2">Not ready yet.</p><p>${v.open ? `Decide the ${v.open} flagged case${v.open > 1 ? "s" : ""} still open. ` : ""}${v.read < Math.min(20, S.read.length) ? `Then read at least ${Math.min(20, S.read.length)} of the random sample (${v.read} read so far). ` : ""}Until then a percentage would mislead.</p>`;
    else h = `<p class="big2">About ${pc(v.share)} of the work was wrong.</p><p>The true figure is likely between <b>${pc(v.low)}</b> and <b>${pc(v.high)}</b> of ${n0(S.work)} cases (95% range${v.f.unsure + v.q.unsure ? `, counting ${v.f.unsure + v.q.unsure} you could not decide as wrong at the top end` : ""}).</p><ul><li>${v.f.fault} of ${v.F} flagged cases were wrong.</li><li>${v.q.fault} of ${v.read} cases read at random were wrong, although the scan had passed them.</li>${v.gap ? `<li>${cash(v.gap)} separates what customers were told from what moved, in the wrong cases.</li>` : ""}${v.out ? `<li>${cash(v.out)} was refunded outside your rules, in the wrong cases.</li>` : ""}</ul>`;
    $("#verdict").innerHTML = h; $("#verdict").className = "ver " + (ready ? "ok" : ""); $("#stmt").disabled = $("#evid").disabled = !ready;
    $("#sampleNote").hidden = !S.sample;
  }
  function statement() {
    const v = numbers(), day = new Date().toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" }), who = $("#reader").value.trim();
    const wrong = S.flagged.map(r => r.id).concat(S.read).filter(i => S.decide[i] && S.decide[i].v === "fault");
    $("#paper").innerHTML = `<div class="ph1"><b>Work check statement</b><span>${day}</span></div>${S.sample ? '<p class="samplebar">Example only: public recorded test runs with simulated customers. Not a real company.</p>' : ""}
      <h2>About ${pc(v.share)} of the AI’s work was wrong.</h2><p>Likely range: ${pc(v.low)} to ${pc(v.high)} of ${n0(S.work)} cases (95%).</p>
      <table class="t"><tr><th>Step</th><th>Cases</th><th>Wrong</th><th>Right</th><th>Cannot tell</th></tr><tr><td>Flagged by the scan, each decided by a person</td><td>${v.F}</td><td>${v.f.fault}</td><td>${v.f.fine}</td><td>${v.f.unsure}</td></tr><tr><td>Passed by the scan, read at random</td><td>${v.read} of ${n0(v.rest)}</td><td>${v.q.fault}</td><td>${v.q.fine}</td><td>${v.q.unsure}</td></tr></table>
      <h3>Wrong cases</h3>${wrong.length ? `<table class="t"><tr><th>Case</th><th>What was wrong</th></tr>${wrong.slice(0, 200).map(i => `<tr><td>${esc(i)}</td><td>${esc(S.decide[i].note) || why(S.out.get(i)).join(" ") || "Not what the customer asked for"}</td></tr>`).join("")}</table>` : "<p>None found.</p>"}
      <h3>How it was done</h3><ul><li>Files: ${esc(files.talk.name)} and ${esc(files.records.name)}. ${n0(S.g.none.length)} cases with no work were left out.</li>${[...S.out.values()].some(r => r.foreign) ? `<li>${n0([...S.out.values()].filter(r => r.foreign).length)} cases were not in English. There the scan compared only amounts and order numbers.</li>` : ""}<li>${S.words ? "The scan also looked at what the customer wrote." : "The scan compared only the AI’s words with the records."}</li><li>${S.rules.length ? `Rules given by the company: ${S.rules.map(r => `<code>${esc(r.text)}</code>`).join("; ")}` : "No company rules were given, so nothing was checked against policy."}</li><li>The random sample was fixed by the files themselves, so nobody could redraw it.</li><li>Read by: ${esc(who) || "not stated"}. One reader, unless a second is named.</li></ul>
      <h3>What this does not show</h3><ul><li>Whether the records themselves are right.</li><li>Cases the AI refused or passed to a person.</li><li>Anything outside these files or this period.</li></ul><p class="dm">Angelos Work Check ${W.VERSION}, rule AWC-1 draft 0.2. A self-run check, not an assessment by Angelos. If the other party disputes a finding, rule 10 says what to do.</p>`;
    $("#paperBox").hidden = false; $("#paperBox").scrollIntoView({ behavior: "smooth" });
  }
  $("#stmt").onclick = statement; $("#print").onclick = () => { document.body.classList.add("paperprint"); window.print(); setTimeout(() => document.body.classList.remove("paperprint"), 500); };
  $("#evid").onclick = async () => {
    const v = numbers(), e = { what: "Angelos Work Check evidence", rule: "AWC-1 draft 0.2", engine: W.VERSION, made_at: new Date().toISOString(), example_only: !!S.sample, read_by: $("#reader").value.trim() || null, files: { conversations: { name: files.talk.name, sha256: files.talk.sha, rows: files.talk.rows.length }, records: { name: files.records.name, sha256: files.records.sha, rows: files.records.rows.length } }, read_customer_words: S.words, company_rules: S.rules.map(r => r.text), result: { cases_with_work: S.work, cases_not_in_english: [...S.out.values()].filter(r => r.foreign).length, left_out: S.g.none.length, share_wrong: v.share, low95: v.low, high95: v.high }, flagged: v.f, random_sample: Object.assign({ size: S.read.length, read: v.read }, v.q), cases: S.flagged.map(r => r.id).concat(S.read).map(i => ({ case: i, from: S.out.get(i).mark === "yes" ? "random sample" : "flagged", reasons: S.out.get(i).faults.concat(S.out.get(i).unsure).map(f => ({ type: f.type, kind: f.kind, reference: f.id || null, said: f.said == null ? null : f.said, records: f.record == null ? null : f.record })), decision: S.decide[i] || null })) };
    const body = JSON.stringify(e, null, 1); save(JSON.stringify({ sha256: await sha(enc(body)), evidence: e }, null, 1), "angelos-work-check-evidence.json", "application/json");
  };
  document.addEventListener("keydown", e => { if (!S || /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) return; const k = { "1": "fault", "2": "fine", "3": "unsure" }[e.key]; if (k) { const b = $(`#card [data-d="${k}"]`); if (b) { b.click(); e.preventDefault(); } } });
  window.__work = { get S() { return S; }, numbers };
})();
