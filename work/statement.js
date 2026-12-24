/* Angelos: checks a signed statement. Runs on this device only.
   What is signed: every line of the statement except the signature itself, as JSON with keys in order (UTF-8), with Ed25519. */
(function (root) {
  "use strict";
  const enc = new TextEncoder(), sub = (root.crypto || {}).subtle || (typeof require !== "undefined" && require("crypto").webcrypto.subtle);
  const canon = v => v === null || typeof v !== "object" ? JSON.stringify(v) : Array.isArray(v) ? "[" + v.map(canon).join(",") + "]" : "{" + Object.keys(v).sort().filter(k => v[k] !== undefined).map(k => JSON.stringify(k) + ":" + canon(v[k])).join(",") + "}";
  const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, "0")).join("");
  const sha = async b => hex(await sub.digest("SHA-256", typeof b === "string" ? enc.encode(b) : b));
  const b64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0)), to64 = b => btoa(String.fromCharCode(...new Uint8Array(b)));
  const fingerprint = async der => (await sha(der.slice(-32))).slice(0, 32).replace(/(.{4})(?=.)/g, "$1 ");
  const body = s => { const c = Object.assign({}, s); delete c.signature; return canon(c); };
  /* keys: the published list. files: [{name, sha256}] the reader holds.  result.state: genuine | sample | withdrawn | bad | unknown | cannot */
  async function check(s, keys, files) {
    if (!s || s.format !== "angelos-statement/0.1" || !s.public_key || !s.signature) return { state: "bad", why: ["This is not a signed Angelos statement."] };
    const why = []; let fp = "", good = false;
    try { const der = b64(s.public_key); fp = await fingerprint(der);
      let key; try { key = await sub.importKey("spki", der, { name: "Ed25519" }, false, ["verify"]); } catch (e) { return { state: "cannot", why: ["This browser cannot check this kind of signature. Use a current version of Chrome, Edge, Safari or Firefox."], fingerprint: fp }; }
      good = await sub.verify({ name: "Ed25519" }, key, b64(s.signature), enc.encode(body(s))); } catch (e) { return { state: "bad", why: ["The file is damaged or incomplete."] }; }
    if (!good) return { state: "bad", why: ["The signature does not match. Something in the statement was changed after it was signed."], fingerprint: fp };
    const k = (keys.keys || []).find(x => x.public_key === s.public_key); if (!k) return { state: "unknown", why: ["It was signed with a key that Angelos has not published. Anyone can make such a file."], fingerprint: fp };
    const named = (s.files || []), seen = (files || []).map(f => { const m = named.find(n => n.sha256 === f.sha256); return { name: f.name, ok: !!m, as: m ? m.name : null }; });
    if (seen.some(f => !f.ok)) why.push("A file you added is not the one this statement was signed for: " + seen.filter(f => !f.ok).map(f => f.name).join(", ") + ".");
    if (k.until && String(s.made_at) > k.until) why.push("It is dated after this key was retired.");
    const w = (keys.withdrawn || []).find(x => x.id === s.id); if (w) return { state: "withdrawn", why: ["Angelos withdrew this statement on " + w.date + ". Reason: " + w.reason], fingerprint: fp, files: seen, key: k };
    return { state: why.length ? "bad" : k.use === "sample" ? "sample" : "genuine", why, fingerprint: fp, files: seen, key: k };
  }
  const api = { check, canon, body, sha, fingerprint, to64, b64 }; if (typeof module !== "undefined" && module.exports) { module.exports = api; return; } root.AngelosStatement = api;
  const $ = s => document.querySelector(s); if (!$("#stf")) return;
  const esc = s => String(s == null ? "" : s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])), K = JSON.parse($("#keys").textContent); let cur = null, held = [], name = "";
  const HEAD = { genuine: ["green", "●", "Signed by Angelos", "It has not been changed since it was signed."], sample: ["amber", "◆", "Sample only", "The signature is sound, but it was made with our sample key. It shows how this works and says nothing about a real company."], withdrawn: ["red", "■", "Withdrawn", ""], bad: ["red", "■", "Do not rely on this", ""], unknown: ["red", "■", "Not from Angelos", ""], cannot: ["amber", "◆", "Could not be checked", ""] };
  const pc = x => typeof x === "number" ? (x * 100 < 9.95 ? (x * 100).toFixed(1) : Math.round(x * 100)) + "%" : "–";
  async function show() {
    const r = await check(cur, K, held), h = HEAD[r.state], q = cur && cur.result || {}; $("#res").hidden = false; $("#sum").className = "ov " + h[0];
    $("#sum").innerHTML = `<span class="pill ${h[0]}"><i>${h[1]}</i>${h[2]}</span><p>${[h[3], ...r.why.map(esc)].filter(Boolean).join(" ")}</p>`;
    $("#det").innerHTML = ["genuine", "sample", "withdrawn"].includes(r.state) || (r.state === "bad" && r.key) ? `<dl class="shd"><dt>Statement</dt><dd>${esc(cur.id)}: ${esc(cur.title)}</dd><dt>Prepared for</dt><dd>${esc(cur.prepared_for)}</dd><dt>Signed on</dt><dd>${esc(String(cur.made_at).slice(0, 10))}</dd><dt>Rule</dt><dd>${esc(cur.rule)}</dd>${q.jobs ? `<dt>Result</dt><dd>About ${pc(q.share_wrong)} of ${esc(q.jobs)} jobs wrong, range ${pc(q.low95)} to ${pc(q.high95)}</dd>` : ""}<dt>Covers these files</dt><dd>${(cur.files || []).map(f => `${esc(f.name)}${(r.files || []).some(x => x.as === f.name) ? " <b>(yours matches)</b>" : ""}<br><span class="fp">${esc(f.sha256)}</span>`).join("<br>")}</dd><dt>Signing key</dt><dd class="fp">${esc(r.fingerprint)}</dd>${cur.note ? `<dt>Note</dt><dd>${esc(cur.note)}</dd>` : ""}</dl>` : r.fingerprint ? `<p class="fmt">Key in the file: <span class="fp">${esc(r.fingerprint)}</span></p>` : "";
  }
  $("#stf").onchange = async e => { const f = e.target.files[0]; if (!f) return; name = f.name; try { cur = JSON.parse(await f.text()); } catch (x) { cur = null; } $("#try").hidden = true; show(); };
  $("#paf").onchange = async e => { held = []; for (const f of e.target.files) held.push({ name: f.name, sha256: await sha(await f.arrayBuffer()) }); if (cur) show(); };
  $("#smp").onclick = () => { cur = JSON.parse($("#sample").textContent); $("#try").hidden = false; show(); };
  $("#try").onclick = () => { cur = JSON.parse($("#sample").textContent); cur.result.share_wrong = 0.02; show(); };
})(typeof window !== "undefined" ? window : globalThis);
