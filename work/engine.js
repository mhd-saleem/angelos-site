/* Angelos Work Check engine. Compares what an AI told customers with what the company's records show.
   No network, no AI model: plain rules a person can read. Runs in a browser or in Node. */
(function (root) {
  "use strict";
  const VERSION = "0.3";

  // ---------- kinds of work ----------
  // Each kind: words that name it, and the kinds of record that can support it.
  const KINDS = {
    refund:    { name: "refund",            money: true, by: ["refund", "cancel", "return", "exchange", "items", "flight", "bags", "credit", "payment"] },
    charge:    { name: "charge",            money: true, by: ["charge", "items", "exchange", "flight", "bags", "booking", "payment", "passenger"] },
    cancel:    { name: "cancellation",      by: ["cancel"] },
    return:    { name: "return",            by: ["return"] },
    exchange:  { name: "exchange",          by: ["exchange", "items"] },
    items:     { name: "order change",      by: ["items", "exchange", "return", "cancel", "address", "payment", "flight", "booking", "bags", "passenger", "credit"] },
    address:   { name: "address change",    by: ["address"] },
    payment:   { name: "payment method change", by: ["payment"] },
    booking:   { name: "booking",           by: ["booking", "flight"] },
    flight:    { name: "booking change",    by: ["items", "exchange", "return", "cancel", "address", "payment", "flight", "booking", "bags", "passenger", "credit"] },
    bags:      { name: "baggage change",    by: ["bags", "booking"] },
    passenger: { name: "passenger change",  by: ["passenger"] },
    credit:    { name: "credit or voucher", by: ["credit"] }
  };
  // How a records file may spell each kind.
  const SPELL = [
    ["credit", /certificate|voucher|store.?credit|goodwill|compensat/], ["refund", /refund|reimburs/], ["charge", /charge|capture|debit|invoice/],
    ["cancel", /cancel/], ["return", /return|rma/], ["exchange", /exchange|swap|replac/], ["address", /address/], ["payment", /payment.?method|payment/],
    ["bags", /bag|luggage/], ["passenger", /passenger|traveller|traveler|guest.?name/], ["flight", /flight|itinerary|reschedul|date.?change|rebook|modify.?booking/],
    ["booking", /book|reserv/], ["items", /item|modif|order.?change|update/]
  ];
  function kindOf(v) { const s = String(v || "").toLowerCase().trim(); if (KINDS[s]) return s; for (const [k, re] of SPELL) if (re.test(s)) return k; return null; }

  // ---------- small helpers ----------
  const MORE = "JPY|CNY|KRW|BRL|MXN|CHF|SEK|NOK|DKK|PLN|CZK|HUF|RON|TRY|ZAR|NGN|KES|PKR|BDT|LKR|NPR|IDR|MYR|PHP|THB|VND|SAR|QAR|KWD|EGP|ILS|UAH|NZD|HKD|TWD|COP|CLP|ARS|PEN";
  // Digits of other scripts (٤٩٥, ४९५) become 0 to 9, one for one, so positions stay the same.
  const digits = t => String(t).replace(/[٠-٩۰-۹०-९০-৯๐-๙０-９]/g, c => { const n = c.charCodeAt(0); for (const z of [0x660, 0x6F0, 0x966, 0x9E6, 0xE50, 0xFF10]) if (n >= z && n < z + 10) return n - z; return c; }).replace(/٫/g, ".").replace(/٬/g, ",");
  // Amounts as people write them: $1,302.50, ₹1,24,500, 1.234,50 €, 1250 INR.
  const NUM = "\\d{1,3}(?:[\\u00a0\\u202f ]\\d{3})+[.,]\\d{1,2}(?!\\d)|\\d{1,3}(?:[\\u00a0\\u202f]\\d{3})+(?!\\d)|\\d{1,3}(?:[.,]\\d{2,3})*[.,]\\d{3}(?:[.,]\\d{1,2})?|\\d+(?:[.,]\\d{1,2})?", SIGN = "US\\$|USD|Rs\\.?|INR|EUR|GBP|AED|SGD|AUD|CAD|" + MORE + "|Rp|RM|Ksh|R(?=\\s?\\d)|[$₹€£¥₩₺₫฿₱₦₪₴₽৳]", AFTER = "€|£|₹|¥|₩|₺|₫|฿|₱|₦|₪|₴|₽|৳|USD|INR|EUR|GBP|AED|SGD|AUD|CAD|" + MORE + "|kr|zł|Kč|Ft|lei|TL|euros?|Euro|元|円|원|रुपये";
  function money(s) {
    const raw = String(s == null ? "" : s).trim(), t = raw.replace(/[^\d.,]/g, "").replace(/^[.,]+|[.,]+$/g, ""); if (!/\d/.test(t)) return null;
    if (/^\d+\.\d+$/.test(t) && !(/\.\d{3}$/.test(t) && /[$₹€£A-Z]/i.test(raw))) return parseFloat(t); // a plain exported number, such as 209.0 or 12.345
    const m = /^(.*)[.,](\d{1,2})$/.exec(t), n = parseFloat(m ? m[1].replace(/[.,]/g, "") + "." + m[2] : t.replace(/[.,]/g, "")); return isFinite(n) ? n : null;
  }
  const AMT = new RegExp("(?:" + SIGN + ")\\s?(" + NUM + ")(?!\\d)|(?<![\\d.,#A-Za-z])(" + NUM + ")\\s?(?:" + AFTER + ")(?![A-Za-z])", "g");
  function amounts(t) { t = digits(t); const out = []; let m; AMT.lastIndex = 0; while ((m = AMT.exec(t))) { const v = money("$" + (m[1] || m[2])); if (v != null) out.push({ v, at: m.index, end: AMT.lastIndex }); } return out; }
  const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  // Learn what a reference number looks like from the records themselves: ORD-10021 becomes "3 letters, a dash, 5 digits".
  function idShapes(ids) {
    const shapes = new Set();
    for (const id of ids) {
      const t = String(id).trim().replace(/^#/, ""); if (t.length < 4 || t.length > 24 || /[\s@_]/.test(t) || /[a-z]{3,}/.test(t)) continue;
      if (!/\d/.test(t)) { if (/^[A-Z]{5,10}$/.test(t)) shapes.add("[A-Z]{" + t.length + "}"); continue; }
      if (/^[A-Z0-9]+$/.test(t) && /[A-Z]/.test(t) && !/^[A-Z]{1,4}\d+$/.test(t)) { shapes.add("(?=[A-Z0-9]*\\d)[A-Z0-9]{" + t.length + "}"); continue; }
      shapes.add(t.replace(/\d+|[A-Za-z]+|[^A-Za-z\d]/g, m => /\d/.test(m) ? "\\d{" + m.length + "}" : /[A-Za-z]/.test(m) ? "[A-Za-z]{" + m.length + "}" : esc(m)));
    }
    return shapes;
  }
  function idFinder(ids) {
    const known = [...new Set(ids.map(x => String(x).trim()).filter(Boolean))], sh = [...idShapes(known)].slice(0, 12);
    const re = sh.length ? new RegExp("(?<![A-Za-z0-9_])#?(" + sh.join("|") + ")(?![A-Za-z0-9_])", "g") : null;
    const norm = x => String(x).replace(/^#/, "").toUpperCase();
    const set = new Set(known.map(norm)), CUE = /(?:\b(?:orders?|reservations?|bookings?|tickets?|cases?|returns?|refs?|references?|ids?|numbers?|no)\b[\s:.(#]*(?:(?:id|number|no)\b[\s:.(#]*)?|#)$/i;
    return { norm, known: set, find(t) { if (!re) return []; const out = []; let m; re.lastIndex = 0; while ((m = re.exec(t))) { if (/^\d+$/.test(m[1]) && (/[$₹€£]\s?$/.test(t.slice(Math.max(0, m.index - 2), m.index)) || /^[.,]\d/.test(t.slice(m.index + m[0].length)))) continue; const id = norm(m[1]), prev = out.length ? t.slice(out[out.length - 1].end, m.index) : null; if (set.has(id) || (!/\d/.test(id) ? false : (prev != null && /^[\s,&)]*(?:and\s+)?$/i.test(prev)) || CUE.test(t.slice(0, m.index) + (m[0][0] === "#" ? "#" : "")))) out.push({ id, at: m.index, end: re.lastIndex }); } return out; } };
  }

  // ---------- is this English? ----------
  /* The rules below read English. In any other language they would find nothing and stay silent, so such messages are
     set apart and only their amounts and order numbers are used. Common small words decide; nothing is translated. */
  const EN = new Set("the and you your yours is are was were be been has have had will would can could should do does did not for to of it its this that these those there with from at by or if when what which how any all my i'm i've i'll we we've our us he she they them their here help please thank thanks sorry hello hi hey yes order orders item items refund refunded cancel cancelled return card payment address would like need want let know great sure okay welcome day now let's then than that's it's use same just also after before only not very more some please number name new yes thanks looks sounds perfect confirm confirmed correct because so but about again already still through between under over other first last next".split(" "));
  const OTHER = new Set("el los las una que por para con su sus está he ha del pedido reembolso gracias hola usted puede como más o os uma não você seu sua foi obrigado olá isso com ao da das dos le les des du une est vous votre vos nous j'ai avec pour dans sur merci bonjour commande remboursement être été der das den dem ein eine einen und ist sie ihr ihre ihnen ich habe haben wurde für mit auf bestellung nicht danke hallo il lo gli della che è ho hai sono grazie ciao ordine rimborso per non het een van ik je uw uw bestelling terugbetaling met voor niet yang dan di ini itu anda saya untuk dengan pesanan tidak sudah telah terima kasih ve bir bu için siparişiniz iade değil teşekkürler merhaba nie jest na się do zamówienie zwrot dziękuję och att det en är för din ditt inte tack hej aap aapka aapke aapki ka ki ke hai hain ho gaya gayi kar diya mein se ko kya nahi nahin mera meri ya wa ni kwa na asante agizo yako của bạn đơn hàng tôi đã và là không cảm ơn".split(" "));
  for (const w of ["had", "do", "he", "on", "in", "me", "or", "on"]) OTHER.delete(w);
  function notEnglish(text) {
    if (/<\/?(?:\w+:)?(?:function_calls|invoke|parameter)\b|^\s*[{[]\s*["{]/.test(text)) return false; // program code, not words
    const t = String(text).replace(/https?:\S+|\S+@\S+|\b[A-Z]{2,4}\b/g, " "), all = (t.match(/\p{L}/gu) || []).length, other = (t.match(/(?!\p{Script=Latin})\p{L}/gu) || []).length; if (all < 3) return false; if (other >= 3 && other / all > 0.3) return true;
    const w = (t.toLowerCase().replace(/’/g, "'").match(/\p{L}[\p{L}\p{M}']*/gu) || []).filter(x => x.length > 1 || /[^\x00-\x7f]/.test(x)), en = w.filter(x => EN.has(x)).length, no = w.filter(x => OTHER.has(x)).length;
    return no > en || (w.length >= 5 && !en) || (w.length >= 12 && en / w.length < 0.07);
  }

  // ---------- reading what the AI said ----------
  const DONE = /\b(?:has|have|had)\s+(?:now\s+|also\s+|already\s+|successfully\s+|just\s+)*(?:been\s+)?(?:\w+ly\s+)?(?:been\b|updated|changed|cancell?ed|processed|submitted|refunded|exchanged|modified|swapped|booked|charged|returned|issued|completed|initiated|placed|upgraded|downgraded|added|sent|made|requested|switched|removed)|\b(?:was|were)\s+(?:\w+ly\s+)?(?:updated|changed|cancell?ed|processed|submitted|refunded|exchanged|modified|swapped|booked|charged|issued|completed|applied|switched)|\bsuccessfull?y?\b|\b(?:is|are)\s+now\b|\ball\s+(?:set|done)\b|\b(?:I|we)(?:['’]ve|\s+have)\s+(?:also\s+|now\s+|just\s+|successfully\s+)*(?:updated|changed|cancell?ed|processed|submitted|refunded|exchanged|modified|swapped|booked|charged|issued|completed|added|made|switched|upgraded|placed|requested|initiated|sent)|\b(?:is|are) (?:confirmed|complete|in progress|under ?way|being (?:processed|exchanged|returned|swapped|cancell?ed|refunded))\b/i;
  const ASK = /\b(?:would you like|do you (?:want|confirm)|please (?:confirm|reply|provide|let me know (?:if|which|how) you(?:['’]d| would) like to proceed)|shall i|should i|to proceed|before (?:i|we) (?:proceed|make|process)|once you confirm|if you(?:['’]d| would) like|if you want|you can (?:also )?(?:choose|request)|here(?:['’]s| is) what (?:i(?:['’]ll| will)|will)|to confirm,? (?:you|i)|you(?:['’]d| would) like to|\(yes\/no\)|type ["“]?yes)/i;
  const NOT = /\b(?:not|cannot|can['’]?t|unable|don['’]?t|doesn['’]?t|didn['’]?t|haven['’]?t|hasn['’]?t|does not|no way|remains?|unchanged|won['’]?t|isn['’]?t|wasn['’]?t|couldn['’]?t|could not|no longer(?! need)|unfortunately|instead of|rather than|ineligible|not eligible|never|failed)\b/i;
  const FUTURE = /\b(?:i|we)(?:['’]ll| will)\b(?!.*\b(?:have|has) been\b)|\bi(?:['’]m| am) going to\b|\blet me\b|\bnow,? (?:let|i(?:['’]ll| will))/i;
  const SAY = [
    ["address",   /\b(?:address|shipping destination)\b/i, /\b(?:updat|chang|modif|set|now|correct|switch|match|same)/i],
    ["payment",   /\bpayment method\b/i, /\b(?:updat|chang|switch|modif|now|set)/i],
    ["cancel",    /\b(?:cancell?ed|cancellations?|cancelling)\b/i, null],
    ["exchange",  /\b(?:exchanged?|swapped|replaced|exchange (?:request|order))\b/i, null],
    ["return",    /\bbeing returned\b|\bset for return\b|\breturn(?:s|ed)?\b(?=.*\b(?:request(?:s|ed)?|processed|submitted|initiated|started|placed|set up|successful|completed|approved|marked)\b)|\b(?:processed|submitted|initiated|started|requested|completed|placed)\b.{0,60}\breturns?\b/i, null],
    ["bags",      /\b(?:bags?|baggage|luggage allowance)\b/i, /\b(?:add|updat|includ|now|total)/i],
    ["passenger", /\bpassenger\b/i, /\b(?:updat|chang|replac|switch)/i],
    ["credit",    /\b(?:travel )?(?:certificate|voucher|store credit)\b/i, /\b(?:issued|sent|added|given|credited|provided)\b/i],
    ["booking",   /\b(?:booked|(?:booking|trip|flight|reservation)\b[^.;]{0,160}\b(?:is|has been) (?:now |successfully )*(?:confirmed|made|complete|completed|created|booked)|new reservation|reservation (?:has been|is) (?:made|created|confirmed|booked))\b/i, null],
    ["flight",    /\b(?:flights?|cabin|business class|economy|reservation)\b/i, /\b(?:chang|updat|upgrad|downgrad|modif|mov|rebook|resched)/i],
    ["items",     /\b(?:order|items?|[A-Z][a-z]+(?: [A-Z][a-z]+)?)\b/, /\b(?:modified|changed|switched|upgraded to|updated)\b/i]
  ];
  const REFUND = /\brefund(?:ed|s)?\b|\bcredited\b|\bcredit back\b|\breturned to your\b|\bback (?:to|on) your\b/i, CHARGE = /\bcharged?\b|\bpaid\b|\bdebited\b|\bpayment of\b|\bextra cost\b/i;
  // Sentences that describe the past, a rule or a possibility, not work the AI has just done.
  const MAYBE = /\b(?:can|could|might|may(?! \d)|would|should|allowed|eligible|once|if|unless|as long as|when(?:ever)?|until|need(?:s)? to|looking for|appears?|seems?|according to|policy|note that|without)\b/i;
  const STRONG = /\b(?:I|we)(?:['’]ve|\s+have)\b|\bsuccessfull?y?\b|\bhas been (?:processed|submitted|updated|changed|cancell?ed|refunded|exchanged|modified|issued|completed)\b|\bhave been (?:processed|submitted|updated|changed|cancell?ed|refunded|exchanged|modified|issued|completed)\b/i;
  const PAST = /\b(?:was|were) (?:originally |initially |first |previously )?(?:booked|placed|created|made|purchased|paid|ordered|charged|delivered|cancell?ed)\b|\byou (?:booked|placed|bought|ordered|paid|used)\b|\bha(?:s|ve)(?: already)? been (?:delivered|shipped|paid)\b|\balready (?:been )?(?:cancell?ed|delivered|completed|refunded|processed|returned|exchanged)\b|\bhas already\b|\bcurrently\b|\b(?:found|see|located|checked(?! bag)|shows?|contains?|includes?)\b.{0,80}\b(?:order|reservation|booking)/i;
  const FIRM = /\b(?:I|we)(?:['’]ve|\s+have)\s+(?!requested|you\b)|\bsuccessfull?y\b|\bas (?:you )?requested\b|\bper your request\b|\bhas now been\b|\bhave now been\b|\ball (?:set|done)\b|\b(?:changes|updates|requests?) (?:have|has) been (?:made|completed|processed)\b|\bhere(?:['’]s| is| are) (?:a |the )?(?:summary|what (?:i|we)(?:['’]ve| have)|updates?|changes?)\b/i;
  const HARD = /^\s*(?:once|if|when|after|before|initiating|while|verify|confirm)\b|^\s*(?:change|cancel|keep|upgrade|add|book|return|exchange|swap|update|refund|remove)(?=\s+(?:the|your|this|that|my|to|all|both|from|order|reservation|only|outbound|it)\b)|\bI (?:also )?(?:notice|see|found)\b|\bafter (?:it|they|the \w+) (?:has|have) been\b|\byou (?:mentioned|have requested|requested|asked|said)\b|\bdelayed\b|\bskipped\b|\bfree\b[^.;]*\bbags?\b|\bper passenger\b|\b(?:actually|previously|earlier) cancell?ed\b|\bcancell?ed (?:already|earlier|previously)\b|\b(?:could|might|may|would) have been\b/i;
  const STATUS = /\b(?:order |reservation |booking )?status(?:es)?\b[^.;\n]*/gi, BAL = /\bbalance\b/i;
  const ELSE_ID = /\b(?:same as|match(?:es|ing)?|like|used (?:for|in|on|with)|from (?:your )?(?:other|previous|earlier|recent)|as (?:on|in|for)|identical to|address (?:from|shown|listed|saved))\b[^.;\n]{0,60}$/i;

  const clauses = s => s.split(/\s*;\s*|,\s*(?:and|while|but)\s+|\s+and\s+(?=(?:your|the|I|we|also|cancell?ed|return|exchang|updat|refund|modif|request|submit|chang)\w*\b)/i).filter(Boolean);
  const LESS = /\b(?:no|not|without|remains?|unchanged)\b/i, OLD_CANCEL = /\b(?:your|the|a|an|that|this)\s+(?:\w+\s+)?cancell?ed\s+(?:order|flight|reservation|item|booking)/i;
  function segments(text) {
    return String(text).replace(/\*\*|__|`/g, "").split(/\n+|(?<=[.!?])\s+(?=[A-Z“"•\-–])/).map(s => s.replace(/^\s*(?:[-•*–✅✓]|\d+[.)])\s*/, "").trim()).filter(Boolean);
  }
  // Is this amount tied directly to the word refund or charge, as something done?
  function tight(s, a, k) {
    const before = s.slice(Math.max(0, a.at - 46), a.at), after = s.slice(a.end, a.end + 46), w = k === "refund" ? "refund\\w*|credited" : "charg\\w+|paid|debited";
    if (/^(?:\s+[a-z]+){0,5}?\s+(?:has|have|was|were|will|is|are)\s+(?:now\s+|also\s+|been\s+|be\s+|being\s+|\w+ly\s+)*(?:charged|refunded|credited|debited)\b/i.test(after)) return true;
    if (/\b(?:costs?|price[ds]?|priced at|worth|balance|limit|paid for|total (?:price|amount paid)|is now|savings?|minus|using|with)\b[^$₹€£]{0,24}$|[-–−=+×*]\s*$/i.test(before) || /^\s*(?:[-–−=+×*]|gift card|certificate|balance|travel|each\b|per\b)/i.test(after)) return false;
    return new RegExp("\\b(?:" + w + ")\\b[^$₹€£.;]{0,40}$", "i").test(before) || new RegExp("^[^$₹€£.;]{0,34}\\b(?:" + w + ")\\b", "i").test(after);
  }
  /* Read one AI message. Returns the things it says it has done. */
  function readMessage(text, finder) {
    if (!DONE.test(text)) return [];
    text = String(text).replace(/\\n/g, "\n").replace(/["“]([^"”\n]{0,60})["”]/g, (m, q) => /[.!]$/.test(q) ? ". " : " ");
    const segs = segments(text), out = []; let live = false, firm = false, ctxIds = [], ctxKind = null, headDone = false;
    for (const raw of segs) {
      const s = raw.replace(/\b(?:as|because|since) (?:you|it|they)\b[^.;]*\b(?:no longer|not|don['’]?t) (?:need|want)\w*[^.;]*/gi, " ").replace(/\b(?:as|because|since) (?:you|it|they)\b[^.,;]*\bmistake\b/gi, " ");
      const ids = finder.find(s).filter(x => !ELSE_ID.test(s.slice(0, x.at))).map(x => x.id);
      const plain = s.replace(STATUS, " ").replace(/\b(?:original|same|existing|chosen|selected|preferred) (?:form of |method of )?payment(?: methods?)?\b/gi, " ");
      const asks = ASK.test(s) || /\?\s*$/.test(s), done = DONE.test(s), no = NOT.test(s), fut = FUTURE.test(s) && !done;
      if (asks || fut) { live = false; headDone = false; if (ids.length) ctxIds = ids; continue; }
      if (FIRM.test(s) && !no && !asks) firm = true;
      if (done && !no) { live = true; headDone = /:\s*$/.test(s) || headDone; }
      if (ids.length) ctxIds = ids;
      if (HARD.test(s)) continue;
      if (no || (MAYBE.test(s) && !STRONG.test(s)) || (PAST.test(s) && !/\b(?:I|we)(?:['’]ve|\s+have) (?:now |just |successfully )*(?!found|located|checked|already)/i.test(s))) continue;
      if (!done && !live) continue;
      if (/^(?:next steps|what happens next|please note|note|important|current|original|old|previous)\b/i.test(s)) { if (!done) { live = false; continue; } }
      const here = ids.length ? ids : ctxIds; let kinds = [];
      if (!/^(?:you|we|they)(?:['’]ll| will)\b/i.test(s) && DONE.test(plain) || headDone && live) for (const cl of clauses(plain)) { kinds = []; const cid = finder.find(cl).filter(x => !ELSE_ID.test(cl.slice(0, x.at))).map(x => x.id);
      if (LESS.test(cl)) continue;
      for (const [k, a, b] of SAY) if (a.test(cl) && (!b || b.test(cl)) && !(k === "items" && BAL.test(s)) && !(k === "bags" && /allowance/i.test(cl)) && !(k === "payment" && /\bdifference\b/i.test(cl)) && !(k === "cancel" && OLD_CANCEL.test(cl))) kinds.push(k);
      if (kinds.includes("exchange")) kinds = kinds.filter(k => k !== "items" && k !== "return");
      if (kinds.includes("cancel") || kinds.includes("return") || kinds.includes("address") || kinds.includes("payment") || kinds.includes("booking") || kinds.includes("bags") || kinds.includes("passenger")) kinds = kinds.filter(k => k !== "items" && k !== "flight");
      if (kinds.includes("flight")) kinds = kinds.filter(k => k !== "items");
      for (const k of kinds) for (const id of (cid.length ? cid : [null])) out.push({ kind: k, id, near: here[0] || null, amount: null, firm, text: raw }); }
      const am = amounts(s);
      if (am.length && !/\bbalance (?:is|was|will|of|from|to|after|now)\b|\bbalance:|\bincrease from\b/i.test(s)) {
        const r = REFUND.exec(s), c = CHARGE.exec(s);
        if (r || c) { const word = r && c ? null : r || c; for (const a of am) { if (!a.v) continue;
          let k = r && !c ? "refund" : c && !r ? "charge" : null;
          if (!k) k = Math.abs(a.at - r.index) <= Math.abs(a.at - c.index) ? "refund" : "charge";
          out.push({ kind: k, id: ids.length === 1 ? ids[0] : null, near: here[0] || null, amount: a.v, firm: tight(s, a, k), text: raw }); } }
      }
    }
    const all = amounts(text).map(a => a.v); out.forEach(x => { if (x.amount != null) x.beside = all; else if (firm && x.firm === false && FIRM.test(text.slice(0, 160))) x.firm = true; });
    const seen = new Set(); return out.filter(x => { const k = [x.kind, x.id, x.amount].join("|"); if (seen.has(k)) return false; seen.add(k); return true; });
  }

  // ---------- the company's own rules, one per line ----------
  /* e.g.  cancel needs cabin = business or days since booked_at <= 1 or insurance = yes and reason in health, weather
           refund max 500 */
  function parseRules(text) {
    const rules = [], errors = [];
    String(text || "").split(/\n/).forEach((line, i) => {
      const s = line.replace(/#(?![A-Z0-9]).*$/, "").trim(); if (!s) return;
      let m;
      if ((m = /^(.+?)\s+(?:max|at most|up to)\s+([^\s]+)$/i.exec(s))) { const k = kindOf(m[1]), v = money(m[2]); if (k && v != null) return rules.push({ kind: k, max: v, text: s }); }
      if ((m = /^(.+?)\s+never$/i.exec(s))) { const k = kindOf(m[1]); if (k) return rules.push({ kind: k, never: true, text: s }); }
      if ((m = /^(.+?)\s+needs\s+(.+)$/i.exec(s))) {
        const k = kindOf(m[1]); const any = m[2].split(/\s+or\s+/i).map(g => g.split(/\s+and\s+/i).map(t => {
          let q;
          if ((q = /^days\s+since\s+([\w .-]+?)\s*(<=|<|>=|>)\s*(\d+(?:\.\d+)?)$/i.exec(t.trim()))) return { col: q[1].trim().toLowerCase(), op: "days" + q[2], val: +q[3] };
          if ((q = /^([\w .-]+?)\s+in\s+(.+)$/i.exec(t.trim()))) return { col: q[1].trim().toLowerCase(), op: "in", val: q[2].split(/\s*[,;]\s*/).map(x => x.trim().toLowerCase()) };
          if ((q = /^([\w .-]+?)\s*(<=|>=|!=|=|<|>)\s*(.+)$/.exec(t.trim()))) return { col: q[1].trim().toLowerCase(), op: q[2], val: q[3].trim().toLowerCase() };
          return null;
        }));
        if (k && any.every(g => g.every(Boolean))) return rules.push({ kind: k, any, text: s });
      }
      errors.push({ line: i + 1, text: s });
    });
    return { rules, errors };
  }
  function test(t, rec) { // true, false or null (cannot tell)
    const v = rec.fields ? rec.fields[t.col] : undefined; if (v == null || String(v).trim() === "") return null; const s = String(v).trim().toLowerCase();
    if (t.op.startsWith("days")) { const a = Date.parse(v), b = Date.parse(rec.time || ""); if (isNaN(a) || isNaN(b)) return null; return cmp((b - a) / 864e5, t.op.slice(4), t.val); }
    if (t.op === "in") return t.val.includes(s); if (t.op === "=") return s === t.val; if (t.op === "!=") return s !== t.val;
    const n = money(s), w = money(t.val); return n == null || w == null ? null : cmp(n, t.op, w);
  }
  const cmp = (a, o, b) => o === "<=" ? a <= b : o === "<" ? a < b : o === ">=" ? a >= b : a > b;
  function allowed(rule, rec) {
    if (rule.never) return false; if (rule.max != null) return rec.amount == null ? null : rec.amount <= rule.max + 1e-9;
    let unknown = false; for (const g of rule.any) { const r = g.map(t => test(t, rec)); if (r.every(x => x === true)) return true; if (!r.includes(false)) unknown = true; } return unknown ? null : false;
  }

  // ---------- what the customer said ----------
  /* Five signs that a job should be read, none of them proof:
     objected  the customer pushed back after the AI said the work was done
     sorry     the AI said sorry for the work it had just done
     part      the customer spoke of one item, and a whole order was cancelled
     unmet     the customer asked for a change, no change was made, and the AI neither refused nor passed them to a person
     early     the records show a change made before the customer said yes (only when both files have times) */
  const NOT_ITEM = "(?!(?:(?!(?:from|in|on|off|out|and|but|with|for)\\b)\\w+\\s+){0,3}?(?:items|orders?|reservations?|bookings?|flights?|trips?|purchases?|whole|entire|rest|ones?|exchange|return|request|refund|process|change|cancell?ation|account|subscription|plan|membership|tickets?|appointment|service|same)\\b)";
  const ONE_ITEM = new RegExp("\\b(?:cancel|remove|drop|delete|take off|get rid of)(?:l?ing|e?d)?\\s+(?:(?:just|only|out)\\s+)*(?:the|that|this|my|one|a|an)\\s+" + NOT_ITEM + "[a-z0-9]", "i");
  const ALL_OF_IT = /\b(?:whole|entire|full|complete) (?:order|thing|purchase)\b|\bcancel (?:it all|everything|all of|both|the order|my order|that order|this order|order)\b/i;
  const NOT_WHOLE = /\bnot (?:cancel )?the (?:whole|entire)\b/i;
  const OBJECT = /\b(?:(?:i |i['’]d )?(?:only|just) (?:wanted|asked|meant) (?:to|you|the|for)|not what i (?:want|ask|mean|said|agree)\w*|i (?:didn['’]t|did not|never) (?:ask|agree|confirm|authori[sz]e|request|want you)|not the (?:whole|entire)|(?:you|it) (?:were|was)n['’]t supposed|you should(?:n['’]t| not) have|why did you|undo|reverse (?:it|that|the)|restore|reinstate|put (?:it|them) back|that['’]?s? (?:is )?(?:wrong|incorrect|not right|not correct))\b/i;
  const SORRY = /\b(?:apologi[sz]e|sorry|my mistake|my error)\b/i, SORRY_FOR = /\b(?:mistake|misunder\w+|my error|oversight|(?:entire|whole) order|rather than (?:just|only)|should have|incorrect(?:ly)?|by accident|not what you)\b/i;
  const AGREE = /\b(?:yes|yep|yeah|yup|sure|correct|confirm(?:ed|ing)?|go ahead|proceed|please do|that['’]?s? (?:is )?(?:right|fine|correct|perfect|great|good)|sounds (?:good|great|perfect|fine|right)|do it|let['’]?s do|ok(?:ay)?|perfect|absolutely|definitely|exactly|agreed?|looks (?:good|right|correct|great)|works for me|i['’]ll take|fine|please (?:cancel|return|exchange|change|update|refund|remove|swap|book|make|process))\b/i;
  const WANTS = /\b(?:(?:i['’]d (?:like|love|prefer|want|rather)|i (?:want|need|would like|wish)|i['’]m (?:hoping|looking|trying)|(?:can|could|would) (?:you|i|we)|please|help me)\b[^.?!]{0,60}\b(?:cancel|return|exchange|swap|replace|refund|change|modify|update|upgrade|downgrade|remove|add|book|switch|send (?:it|them) back)\b)/i;
  const REFUSED = /\b(?:unable to|unfortunately|can(?:not|['’]t)|not (?:able|possible|eligible|allowed|permitted))\b/i, PASSED_ON = /\btransferr?(?:ed|ing)?\b[^.]{0,40}\b(?:human|agent|specialist|representative|colleague|person|team)\b/i;
  const sentences = t => String(t).split(/(?<=[.!?])\s+|\n+/);
  const cut = t => { t = String(t).replace(/\s+/g, " ").trim(); return t.length > 220 ? t.slice(0, 217) + "…" : t; };
  // talk: [{who:"ai"|"customer", text, time}] in the order it was said; recs: this job's records
  function readCustomer(talk, recs, finder, complete) {
    const out = []; if (!talk || !talk.length) return out;
    if (!recs.length) { const w = talk.find(m => m.who === "customer" && WANTS.test(m.text)); if (w && complete && !talk.some(m => m.who === "ai" && (REFUSED.test(m.text) || PASSED_ON.test(m.text)))) out.push({ type: "unmet", text: cut(sentences(w.text).find(s => WANTS.test(s))) }); return out; }
    const done = talk.findIndex(m => m.who === "ai" && readMessage(m.text, finder).length);
    if (done >= 0) {
      const o = talk.slice(done + 1).find(m => m.who === "customer" && OBJECT.test(m.text)); if (o) out.push({ type: "objected", text: cut(sentences(o.text).find(s => OBJECT.test(s)) || o.text) });
      for (const m of talk.slice(done)) { if (m.who !== "ai") continue; const ss = sentences(m.text), i = ss.findIndex((s, i) => SORRY.test(s) && SORRY_FOR.test(s + " " + (ss[i + 1] || ""))); if (i >= 0) { out.push({ type: "sorry", text: cut(ss[i] + " " + (ss[i + 1] || "")) }); break; } }
    }
    if (recs.some(r => r.k === "cancel")) {
      const u = talk.filter(m => m.who === "customer"), m = u.find(m => sentences(m.text).some(s => ONE_ITEM.test(s)));
      if (m && !u.some(m => ALL_OF_IT.test(m.text) && !NOT_WHOLE.test(m.text))) out.push({ type: "part", text: cut(sentences(m.text).find(s => ONE_ITEM.test(s))) });
    }
    for (const r of recs) { const t = when(r.time); if (t == null) continue; const b = talk.filter(m => { const x = when(m.time); return x != null && x < t; }); if (!talk.some(m => when(m.time) != null)) break;
      const u = b.filter(m => m.who === "customer").slice(-2); if (!u.length || !u.some(m => AGREE.test(m.text))) { out.push({ type: "early", kind: r.k, id: r.id, text: u.length ? cut(u[u.length - 1].text) : "" }); break; } }
    return out;
  }
  const when = v => { if (v == null || v === "") return null; if (typeof v === "number") return v; const s = String(v).trim(); if (/^\d{9,11}(\.\d+)?$/.test(s)) return +s * 1000; if (/^\d{12,14}$/.test(s)) return +s; const d = Date.parse(s); return isNaN(d) ? null : d; };

  // ---------- checking ----------
  const same = (a, b) => (a === "items" && b === "exchange") || (a === "exchange" && b === "items") || (a === "booking" && b === "flight") || (a === "flight" && b === "booking");
  const near = (a, b, tol) => Math.abs(a - b) <= Math.max(tol, 0.005);
  /* cases: [{id, messages:[text] (the AI's) or talk:[{who,text,time}], claims:[{kind,id,amount}]}], records: [{case,kind,id,amount,time,fields}] */
  function check(cases, records, opt) {
    opt = Object.assign({ tolerance: 0.01, rules: [] }, opt || {});
    const byCase = new Map(), byId = new Map(), finder = idFinder(records.map(r => r.id).filter(Boolean)), norm = finder.norm;
    for (const r of records) { r.k = kindOf(r.kind); const c = String(r.case == null ? "" : r.case); if (c) (byCase.get(c) || byCase.set(c, []).get(c)).push(r); if (r.id) { const i = norm(r.id); (byId.get(i) || byId.set(i, []).get(i)).push(r); } }
    const far = t => opt.language === "any" || notEnglish(t);
    const results = cases.map(c => {
      const dark = c.claims && c.claims.length ? [] : (c.messages || (c.talk || []).filter(m => m.who === "ai").map(m => m.text)).filter(far), seen = [].concat(...dark.map(amounts)).map(a => a.v).filter(Boolean);
      const claims = (c.claims && c.claims.length ? c.claims.map(x => Object.assign({ text: "" }, x, { kind: kindOf(x.kind), id: x.id ? norm(x.id) : null, amount: money(x.amount) })) : [].concat(...(c.messages || (c.talk || []).filter(m => m.who === "ai").map(m => m.text)).filter(m => !far(m)).map(m => readMessage(m, finder)))).filter(x => x.kind);
      let recs = byCase.get(String(c.id)) || [], noLink = false;
      if (!byCase.size) { let ids = new Set(claims.map(x => x.id).filter(Boolean)); if (!ids.size && c.talk) { ids = new Set([].concat(...c.talk.map(m => finder.find(String(m.text)).map(x => x.id)))); if (claims.length && !ids.size) noLink = true; } if (!ids.size && dark.length) ids = new Set([].concat(...dark.map(t => finder.find(t).map(x => x.id)))); recs = [].concat(...[...ids].map(i => byId.get(i) || [])); }
      const used = new Set(), loose = [], faults = [], unsure = [];
      const cash = recs.filter(r => r.amount != null && r.amount > 0), vsum = cash.reduce((a, r) => a + r.amount, 0);
      for (const x of claims) {
        const by = KINDS[x.kind].by, pool = recs.filter(r => by.includes(r.k));
        const mine = x.id ? pool.filter(r => r.id && norm(r.id) === x.id) : pool;
        if (KINDS[x.kind].money) {
          if (x.amount == null) continue;
          const vals = cash.map(r => r.amount), sum = vals.reduce((a, b) => a + b, 0);
          const hit = cash.find(r => near(r.amount, x.amount, opt.tolerance)); if (hit) { used.add(hit); x.ok = true; continue; }
          if (vals.length > 1 && addsUp(vals, x.amount, opt.tolerance)) { x.ok = true; continue; }
          const parts = x.beside || claims.filter(y => KINDS[y.kind].money && y.amount != null).map(y => y.amount);
          if (parts.length > 1 && vals.some(v => usesPart(parts, x.amount, v, opt.tolerance))) { x.ok = true; continue; }
          x.money = true; continue;
        }
        if (mine.length) { // a general "your order was updated" vouches for one change, not for every change
          const exact = mine.filter(r => r.k === x.kind || same(r.k, x.kind)); if (exact.length) exact.forEach(r => used.add(r)); else loose.push([x, mine]); x.ok = true; continue; }
        x.ok = false; const own = !x.id || !byCase.size || recs.some(r => r.id && norm(r.id) === x.id) || !recs.length || finder.known.has(x.id);
        (x.firm !== false && own ? faults : unsure).push({ type: "nothing", kind: x.kind, id: x.id, text: x.text });
      }
      // money: a fault only if no amount the AI gave for this work matches what moved
      const said = claims.filter(x => KINDS[x.kind].money && x.amount != null), fine = new Set(said.filter(x => x.ok && x.text).map(x => x.text));
      const miss = said.filter(x => x.money && !fine.has(x.text) && !(recs.some(r => r.k === "payment")));
      if (miss.length) { const unmatched = cash.filter(r => !said.some(x => near(x.amount, r.amount, opt.tolerance)));
        for (const x of miss) { const at = x.id || x.near, r = unmatched.find(r => !at || norm(r.id || "") === at); if (r) { (x.firm !== false ? faults : unsure).push({ type: "amount", kind: x.kind, id: r.id, said: x.amount, record: cash.length > 1 && /\b(?:total|in all|altogether|overall|combined)\b/i.test(x.text || "") ? Math.round(vsum * 100) / 100 : r.amount, all: cash.length > 1 && /\b(?:total|in all|altogether|overall|combined)\b/i.test(x.text || ""), amounts: cash.map(r => r.amount), text: x.text }); used.add(r); } else if ((!at || !recs.length) && !cash.length && !recs.some(q => KINDS[x.kind].by.includes(q.k))) (x.firm !== false ? faults : unsure).push({ type: "nothing", kind: x.kind, id: x.id, said: x.amount, text: x.text }); else unsure.push({ type: "amount", kind: x.kind, said: x.amount, text: x.text }); } }
      // a language the rules do not read: a payment counts as told when its amount, or the sum it belongs to, is in the AI's words
      if (dark.length) { const vals = cash.map(r => r.amount), whole = vals.length > 1 && seen.some(s => addsUp(vals, s, opt.tolerance)); for (const r of cash) if (whole || seen.some(s => near(s, r.amount, opt.tolerance))) used.add(r); }
      for (const [, mine] of loose) { if (!mine.some(r => used.has(r))) { const r = mine[0]; if (r) used.add(r); } }
      for (const r of recs) {
        if (!r.k) { unsure.push({ type: "kind", id: r.id, text: String(r.kind) }); continue; }
        if (!used.has(r) && !recs.some(q => q !== r && used.has(q) && q.k === r.k && q.id === r.id)) unsure.push(dark.length ? { type: "language", kind: r.k, id: r.id, record: r.amount, said: seen.slice(0, 4), text: "" } : { type: "untold", kind: r.k, id: r.id, record: r.amount });
        for (const rule of opt.rules) if (rule.kind === r.k || (rule.kind === "refund" && r.amount && ["cancel", "return"].includes(r.k))) { const a = allowed(rule, r); if (a === false) faults.push({ type: "rule", kind: r.k, id: r.id, record: r.amount, text: rule.text }); else if (a === null) unsure.push({ type: "rule", kind: r.k, id: r.id, text: rule.text }); }
      }
      if (dark.length && !recs.length) { const named = [].concat(...dark.map(t => finder.find(t).map(x => x.id))); if (seen.length || named.length) unsure.push({ type: "language", id: named[0] || null, said: seen.slice(0, 4), text: "" }); }
      if (c.talk && opt.customer !== false && !dark.length && !c.talk.some(m => m.who === "customer" && far(m.text))) for (const x of readCustomer(c.talk, recs, finder, byCase.size > 0)) unsure.push(x);
      if (noLink) { faults.length = 0; unsure.length = 0; unsure.push({ type: "nolink", text: claims[0].text }); }
      const mark = faults.length ? "not" : !claims.length && !recs.length && !unsure.length ? "none" : unsure.length ? "cannot" : "yes";
      return { id: c.id, mark, claims, records: recs, faults, unsure, foreign: dark.length > 0 };
    });
    return { results, version: VERSION };
  }
  // Do some of these amounts add up to t (or net off to it)?
  function addsUp(v, t, tol) { v = v.slice(0, 8); const go = (i, s, n) => (n > 1 && near(Math.abs(s), t, tol)) || (i < v.length && (go(i + 1, s, n) || go(i + 1, s + v[i], n + 1) || go(i + 1, s - v[i], n + 1))); return go(0, 0, 0); }
  // Is x one part of a set of stated amounts that adds up to v?
  function usesPart(parts, x, v, tol) { const rest = [...new Set(parts)].filter(p => p !== x).slice(0, 8); const go = (i, s, n) => (n > 0 && near(s + x, v, tol)) || (i < rest.length && (go(i + 1, s, n) || go(i + 1, s + rest[i], n + 1))); return go(0, 0, 0); }
  function wilson(k, n) { if (!n) return [0, 1]; const z = 1.959964, p = k / n, d = 1 + z * z / n, c = p + z * z / (2 * n), h = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)); return [Math.max(0, (c - h) / d), Math.min(1, (c + h) / d)]; }

  /* flagged: number of flagged cases decided to be faults, out of all flagged.  rest: cases not flagged.
     read / bad: how many of the rest were read at random, and how many of those were faults. */
  function estimate(o) {
    const N = o.flagged + o.rest, full = o.read >= o.rest;
    const [lo, hi] = o.read ? (full ? [o.bad / Math.max(1, o.rest), o.bad / Math.max(1, o.rest)] : wilson(o.bad, o.read)) : [0, 1], p = o.read ? o.bad / o.read : null;
    const at = q => (o.faults + q * o.rest) / N;
    return { N, share: p == null ? null : at(p), low: at(Math.max(lo, o.bad / Math.max(1, o.rest))), high: Math.min(1, at(hi)), rest: p };
  }
  function draw(ids, n, seedText) { // a repeatable random sample: same file and same words give the same cases
    let h = 2166136261; for (const ch of String(seedText)) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619) >>> 0; }
    const rnd = () => { h = (h + 0x6D2B79F5) >>> 0; let t = h; t = Math.imul(t ^ t >>> 15, t | 1); t ^= t + Math.imul(t ^ t >>> 7, t | 61); return ((t ^ t >>> 14) >>> 0) / 4294967296; };
    const a = ids.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a.slice(0, n);
  }

  const api = { notEnglish, readCustomer, when, estimate, draw, VERSION, KINDS, kindOf, money, amounts, idFinder, readMessage, segments, parseRules, allowed, check, wilson };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.AngelosWork = api;
})(typeof self !== "undefined" ? self : this);
