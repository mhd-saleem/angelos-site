/* Angelos Work Check importer. Turns exports from common help desks, shops and payment systems into the two plain
   tables the tool reads. No network. Runs in a browser or in Node. Built from each vendor's published format. */
(function (root) {
  "use strict";
  const str = v => v == null ? "" : String(v), n0 = x => Number(x).toLocaleString("en-US"), s1 = (n, w) => n0(n) + " " + w + (n === 1 ? "" : "s");
  const ENT = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", "#39": "'", rsquo: "’", lsquo: "‘", ldquo: "“", rdquo: "”", ndash: "–", mdash: "—", hellip: "…", euro: "€", pound: "£" };
  const plain = h => str(h).replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, "").replace(/<br\s*\/?>|<\/(?:p|div|li|h\d|tr)>/gi, "\n").replace(/<\/?[a-z][^>]*>/gi, "").replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e) => { if (ENT[e]) return ENT[e]; if (e[0] !== "#") return m; const c = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : +e.slice(1); return c > 0 && c < 0x110000 ? String.fromCodePoint(c) : m; }).replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  const iso = v => { if (v == null || v === "") return ""; if (typeof v === "number" || /^\d{9,13}$/.test(str(v))) { const n = +v; return new Date(n < 1e11 ? n * 1000 : n).toISOString(); } return str(v); };
  const num = v => { const t = str(v).replace(/[^0-9.\-]/g, ""); return t === "" || isNaN(+t) ? null : Math.abs(+t); };

  /* A text file that holds JSON: one value, or one value on each line (as Zendesk exports it). null if it is not JSON. */
  function readJSON(text) {
    const t = str(text).replace(/^\uFEFF/, "").trim(); if (!/^[[{]/.test(t)) return null;
    try { return JSON.parse(t); } catch (e) { /* perhaps one per line */ }
    const out = [], lines = t.split(/\r?\n/); let bad = 0;
    for (const l of lines) { if (!l.trim()) continue; try { out.push(JSON.parse(l)); } catch (e) { bad++; } }
    if (!out.length) throw new Error("This looks like a JSON file, but it is damaged or incomplete."); if (bad) out.damaged = bad; return out;
  }

  const TALK = ["Case", "Who", "Message", "Time"];
  function talkFrom(data) {
    let list = Array.isArray(data) ? data : data.tickets || data.conversations || data.results || data.data || [data]; const damaged = data.damaged || 0;
    if (!Array.isArray(list)) list = [list]; list = list.map(x => x && x.ticket && typeof x.ticket === "object" ? x.ticket : x).filter(x => x && typeof x === "object");
    const rows = [], warn = []; let from = null, empty = 0, hidden = 0;
    for (const c of list) {
      const id = str(c.id != null ? c.id : c.conversation_id != null ? c.conversation_id : c.case_id != null ? c.case_id : c.ticket_id); let got = 0; const add = (who, text, time) => { text = plain(text); if (text) { rows.push([id, who, text, iso(time)]); got++; } };
      if (c.conversation_parts || (c.source && c.source.author)) { from = from || "Intercom conversations";
        const who = a => { a = a || {}; return /user|lead|contact/i.test(a.type) ? "Customer" : /bot/i.test(a.type) ? "AI agent" : "Team member"; };
        if (c.source && c.source.body) add(who(c.source.author), c.source.body, c.created_at);
        const p = Array.isArray(c.conversation_parts) ? c.conversation_parts : (c.conversation_parts || {}).conversation_parts || [];
        for (const m of p) { if (!m || !m.body) continue; if (/note/i.test(str(m.part_type))) { hidden++; continue; } add(who(m.author), m.body, m.created_at); }
        const total = (c.conversation_parts || {}).total_count; if (total > p.length) warn.short = (warn.short || 0) + 1;
      } else if (c.comments || c.requester_id != null) { from = from || "Zendesk tickets";
        const list2 = Array.isArray(c.comments) ? c.comments : (c.comments || {}).comments || [];
        for (const m of list2) { if (m.public === false) { hidden++; continue; } const a = m.author_id != null ? m.author_id : (m.author || {}).id, role = str((m.author || {}).role);
          add(a != null && c.requester_id != null && str(a) === str(c.requester_id) || /end.?user/i.test(role) ? "Customer" : "Author " + str(a), m.plain_body || m.body || m.html_body, m.created_at); }
      } else if (Array.isArray(c.messages) || Array.isArray(c.turns)) { from = from || "conversations";
        for (const m of c.messages || c.turns) { if (!m) continue; const w = m.role || m.author || m.sender || m.from || m.who, body = typeof m.content === "string" ? m.content : Array.isArray(m.content) ? m.content.map(x => str(x && x.text)).join("\n") : m.text || m.body || m.message;
          if (/^(?:system|tool|function)$/i.test(str(w && w.type || w))) continue; add(str(w && typeof w === "object" ? w.type || w.role || w.name : w), body, m.created_at || m.timestamp || m.time); }
      } else continue;
      if (!got) empty++;
    }
    if (!rows.length) throw new Error(from === "Zendesk tickets" ? "These Zendesk tickets have no comments in them, so there is nothing to read. Use the full JSON export: the CSV and XML exports leave comments out." : "I could not find conversations in this JSON file. It needs a list of cases, each with its messages.");
    const notes = [`Read as ${from}: ${s1(list.length, "case")}, ${s1(rows.length, "message")}.`];
    if (from === "Zendesk tickets") notes.push("Below, choose which author is the AI. Zendesk says that tickets handled by its own AI agents cannot be exported this way, so check that they are here.");
    if (empty) notes.push(`${s1(empty, "case")} had no public message and ${empty === 1 ? "is" : "are"} left out.${from === "Zendesk tickets" ? " Zendesk leaves comments out of tickets above 1 MB." : ""}`);
    if (warn.short) notes.push(`${s1(warn.short, "conversation")} ${warn.short === 1 ? "is" : "are"} longer than the file shows.`); if (hidden) notes.push(`${s1(hidden, "internal note")} left out.`); if (damaged) notes.push(`${s1(damaged, "line")} could not be read.`);
    return { header: TALK, rows, notes, from };
  }

  const REC = ["Case", "Action", "Order", "Amount", "Time"], low = h => str(h).trim().toLowerCase();
  /* Shop and payment exports as rows. Returns null when the table is not one of these, so it is read as it stands. */
  function recordsFrom(header, rows) {
    const H = header.map(low), at = (...n) => { for (const x of n) { const i = typeof x === "string" ? H.indexOf(x) : H.findIndex(h => x.test(h)); if (i >= 0) return i; } return -1; }, v = (r, i) => i < 0 ? "" : str(r[i]).trim(), out = [], notes = [];
    if (at("kind") >= 0 && at("gateway") >= 0 && at("status") >= 0 && at("amount") >= 0) { // Shopify transaction histories
      const o = at("name", "order"), k = at("kind"), s = at("status"), a = at("amount"), t = at("created at"); let left = 0;
      for (const r of rows) { const kind = low(v(r, k)), ok = /^success/i.test(v(r, s)); if (!ok || !/^(?:refund|sale|capture|void)$/.test(kind)) { left++; continue; } out.push(["", kind === "refund" ? "refund" : kind === "void" ? "cancel" : "charge", v(r, o), v(r, a), v(r, t)]); }
      notes.push(`Read as Shopify transactions: ${n0(out.length)} refunds, charges or voids that went through.`); if (left) notes.push(`${s1(left, "row")} left out: failed, or only authorised.`); return { header: REC, rows: out, notes, from: "Shopify transactions" };
    }
    if (at("name") >= 0 && at("financial status") >= 0 && at("lineitem name") >= 0) { // Shopify orders: one row per item, order fields on the first row only
      const o = at("name"), ca = at("cancelled at"), rf = at("refunded amount"), seen = new Set(), g = new Map(); let quiet = 0;
      for (const r of rows) { const id = v(r, o); if (!id) continue; const q = g.get(id) || { c: "", r: null }; if (v(r, ca)) q.c = v(r, ca); const m = num(v(r, rf)); if (m != null && (q.r == null || m > q.r)) q.r = m; g.set(id, q); seen.add(id); }
      for (const [id, q] of g) { if (q.c) out.push(["", "cancel", id, q.r ? String(q.r) : "", q.c]); else if (q.r) out.push(["", "refund", id, String(q.r), ""]); else quiet++; }
      notes.push(`Read as Shopify orders: ${s1(out.length, "order")} cancelled or refunded, ${n0(quiet)} with neither.`, "This export does not show exchanges, address changes or edited items. The transactions export gives the time of each refund.");
      return { header: REC, rows: out, notes, from: "Shopify orders", empty: !out.length };
    }
    const id = at("id"); if (id >= 0 && at("amount") >= 0) { const pre = rows.slice(0, 50).map(r => v(r, id)).filter(Boolean), all = re => pre.length && pre.every(x => re.test(x));
      const order = at(/order.*metadata|metadata.*order/, /^order[ _-]?(?:id|no|number)?$/), t = at(/^created/), a = at("amount"), s = at("status");
      if (all(/^(?:re|pyr)_/)) { const ref = order >= 0 ? order : at(/payment.?intent/, /charge/); let left = 0; for (const r of rows) { if (/fail|cancel/i.test(v(r, s))) { left++; continue; } out.push(["", "refund", v(r, ref), v(r, a), v(r, t)]); }
        notes.push(`Read as Stripe refunds: ${n0(out.length)}.`); if (left) notes.push(`${s1(left, "refund")} that failed or ${left === 1 ? "was" : "were"} cancelled left out.`); if (order < 0) notes.push("There is no order number in this file. When you export from Stripe, add the metadata column that holds it, or nothing can be matched."); return { header: REC, rows: out, notes, from: "Stripe refunds" }; }
      if (all(/^(?:ch|py|pi)_/)) { const ref = order >= 0 ? order : id, rf = at("amount refunded"); let left = 0, back = 0; for (const r of rows) { if (/fail|cancel|incomplete|requires|uncaptured|blocked/i.test(v(r, s))) { left++; continue; } out.push(["", "charge", v(r, ref), v(r, a), v(r, t)]); const m = num(v(r, rf)); if (m) { out.push(["", "refund", v(r, ref), String(m), ""]); back++; } }
        notes.push(`Read as Stripe payments: ${s1(out.length - back, "payment")}, ${back} with a refund.`); if (left) notes.push(`${s1(left, "payment")} that did not go through left out.`); if (order < 0) notes.push("There is no order number in this file. When you export from Stripe, add the metadata column that holds it, or nothing can be matched."); return { header: REC, rows: out, notes, from: "Stripe payments" }; } }
    return null;
  }
  /* Help desks whose CSV leaves the messages out: say so, rather than fail later. */
  function talkWarning(header) {
    const H = header.map(low); if (H.some(h => /^(?:message|text|body|content|reply|comment|ai.?message)s?$/.test(h))) return null;
    if (H.includes("ticket status") || (H.some(h => /^(?:id|ticket id)$/.test(h)) && H.includes("requester"))) return "This looks like a Zendesk CSV. It leaves out the messages. Use the full JSON export instead.";
    if (H.some(h => /^conversation id$/.test(h)) && H.some(h => /teammate|fin|first reply|time to/.test(h))) return "This looks like an Intercom report. It leaves out the messages. Use the conversation export in JSON instead.";
    return null;
  }
  const api = { readJSON, talkFrom, recordsFrom, talkWarning, plain };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.AngelosImport = api;
})(typeof self !== "undefined" ? self : this);
