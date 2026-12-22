/* Angelos Monitor: a small Excel (.xlsx) reader with no outside code.
   Reads the first worksheet into {header, rows} with every cell as text. Dates become YYYY-MM-DD. */
(function (root) {
  "use strict";
  const u16 = (b, o) => b[o] | (b[o + 1] << 8);
  const u32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;

  async function inflate(bytes) {
    const ds = new DecompressionStream("deflate-raw");
    const out = new Response(new Blob([bytes]).stream().pipeThrough(ds));
    return new Uint8Array(await out.arrayBuffer());
  }
  async function unzip(buf) {
    const b = new Uint8Array(buf), files = {};
    let e = b.length - 22;
    while (e >= 0 && u32(b, e) !== 0x06054b50) e--;
    if (e < 0) throw new Error("This does not look like an Excel (.xlsx) file.");
    const n = u16(b, e + 10); let p = u32(b, e + 16);
    for (let i = 0; i < n; i++) {
      if (u32(b, p) !== 0x02014b50) throw new Error("The Excel file is damaged.");
      const method = u16(b, p + 10), csize = u32(b, p + 20), nl = u16(b, p + 28), xl = u16(b, p + 30), cl = u16(b, p + 32), lo = u32(b, p + 42);
      const name = new TextDecoder().decode(b.subarray(p + 46, p + 46 + nl));
      files[name] = { method, csize, lo };
      p += 46 + nl + xl + cl;
    }
    return {
      has: n => !!files[n],
      async text(name) {
        const f = files[name]; if (!f) return null;
        const start = f.lo + 30 + u16(b, f.lo + 26) + u16(b, f.lo + 28);
        const data = b.subarray(start, start + f.csize);
        const raw = f.method === 0 ? data : f.method === 8 ? await inflate(data) : null;
        if (!raw) throw new Error("The Excel file uses a compression this reader does not support.");
        return new TextDecoder().decode(raw);
      }
    };
  }
  const ent = s => s.replace(/&(lt|gt|amp|quot|apos|#\d+|#x[0-9a-f]+);/gi, (m, c) => ({ lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" }[c.toLowerCase()] || (c[1] === "x" || c[1] === "X" ? String.fromCodePoint(parseInt(c.slice(2), 16)) : String.fromCodePoint(+c.slice(1)))));
  const texts = x => { let s = "", m; const re = /<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g; while ((m = re.exec(x))) s += m[1]; return ent(s); };
  const colIdx = ref => { let n = 0; for (const ch of ref.replace(/\d+/g, "")) n = n * 26 + ch.charCodeAt(0) - 64; return n - 1; };
  const BUILTIN_DATE = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 45, 46, 47]);
  function serialToISO(v, date1904) {
    const ms = Math.round((+v + (date1904 ? 1462 : 0) - 25569) * 86400000);
    const d = new Date(ms); if (isNaN(d)) return String(v);
    return d.toISOString().slice(0, 10);
  }

  async function readXLSX(buf) {
    if (typeof DecompressionStream === "undefined") throw new Error("This browser cannot open Excel files. Save the sheet as CSV, or use a recent Chrome, Edge, Firefox or Safari.");
    const z = await unzip(buf);
    const wb = await z.text("xl/workbook.xml");
    if (!wb) throw new Error("This does not look like an Excel (.xlsx) file.");
    const date1904 = /date1904="(1|true)"/.test(wb);
    const first = /<sheet\b[^>]*?r:id="([^"]+)"/.exec(wb) || /<sheet\b[^>]*?\bid="([^"]+)"/.exec(wb);
    let path = "xl/worksheets/sheet1.xml";
    const rels = await z.text("xl/_rels/workbook.xml.rels");
    if (first && rels) {
      const re = new RegExp(`<Relationship\\b[^>]*Id="${first[1]}"[^>]*>`), r = re.exec(rels);
      const t = r && /Target="([^"]+)"/.exec(r[0]);
      if (t) path = t[1].startsWith("/") ? t[1].slice(1) : "xl/" + t[1].replace(/^\.\//, "");
    }
    const sheetName = (/<sheet\b[^>]*name="([^"]+)"/.exec(wb) || [])[1] || "Sheet1";
    // shared strings
    const ss = [], sx = await z.text("xl/sharedStrings.xml");
    if (sx) { let m; const re = /<si>([\s\S]*?)<\/si>/g; while ((m = re.exec(sx))) ss.push(texts(m[1])); }
    // date styles
    const dateStyle = new Set(), st = await z.text("xl/styles.xml");
    if (st) {
      const custom = {}; let m; const nf = /<numFmt\b[^>]*numFmtId="(\d+)"[^>]*formatCode="([^"]*)"/g;
      while ((m = nf.exec(st))) { const code = ent(m[2]).replace(/"[^"]*"|\[[^\]]*\]|\\./g, ""); custom[m[1]] = /[dmy]/i.test(code) && !/^[#0.,%\s]+$/.test(code); }
      const xfs = /<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/.exec(st);
      if (xfs) { let i = 0; const xr = /<xf\b([^>]*)\/?>/g; while ((m = xr.exec(xfs[1]))) { const id = +((/numFmtId="(\d+)"/.exec(m[1]) || [0, 0])[1]); if (BUILTIN_DATE.has(id) || custom[id]) dateStyle.add(i); i++; } }
    }
    const sheet = await z.text(path);
    if (!sheet) throw new Error("Could not find the first worksheet in this file.");
    const grid = []; let m; const rowRe = /<row\b[^>]*>([\s\S]*?)<\/row>/g, cRe = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
    let width = 0;
    while ((m = rowRe.exec(sheet))) {
      const row = []; let c, auto = 0; cRe.lastIndex = 0;
      while ((c = cRe.exec(m[1]))) {
        const a = c[1], inner = c[2] || "";
        const ref = /\br="([A-Z]+)\d+"/.exec(a), t = (/\bt="(\w+)"/.exec(a) || [])[1] || "n", s = +((/\bs="(\d+)"/.exec(a) || [0, 0])[1]);
        const idx = ref ? colIdx(ref[1]) : auto; auto = idx + 1;
        const v = /<v>([\s\S]*?)<\/v>/.exec(inner); let val = "";
        if (t === "s") val = v ? ss[+v[1]] ?? "" : "";
        else if (t === "inlineStr") val = texts(inner);
        else if (t === "b") val = v ? (v[1] === "1" ? "1" : "0") : "";
        else if (t === "str" || t === "e") val = v ? ent(v[1]) : "";
        else val = v ? v[1] : "";
        if (t === "n" && val !== "" && dateStyle.has(s)) val = serialToISO(val, date1904);
        row[idx] = val;
      }
      for (let i = 0; i < row.length; i++) if (row[i] === undefined) row[i] = "";
      width = Math.max(width, row.length);
      grid.push(row);
    }
    while (grid.length && grid[0].every(v => String(v).trim() === "")) grid.shift();
    while (grid.length && grid[grid.length - 1].every(v => String(v).trim() === "")) grid.pop();
    if (!grid.length) throw new Error("The first worksheet is empty.");
    const header = grid[0].map((h, i) => String(h).trim() || `column ${i + 1}`);
    while (header.length < width) header.push(`column ${header.length + 1}`);
    return { header, rows: grid.slice(1), delim: "xlsx", sheet: sheetName };
  }
  const api = { readXLSX };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.AngelosXLSX = api;
})(typeof self !== "undefined" ? self : this);
