// Airworthy live record: reads a Tradovate Orders export and turns it into
// daily returns as a percentage of capital, after estimated trading costs.
// Shared by the admin page (browser) and the site build and tests (Node).
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.AirworthyRecord = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // Dollars per point, per contract.
  const POINT_VALUE = { ES: 50, MES: 5, NQ: 20, MNQ: 2, RTY: 50, M2K: 5, YM: 5, MYM: 0.5, CL: 1000, MCL: 100, GC: 100, MGC: 10 };
  // Estimated cost per contract per side: Tradovate Free plan commission plus
  // exchange, clearing and NFA fees ($5.74 / $1.88 per round turn).
  const COST_PER_SIDE = { ES: 2.87, MES: 0.94 };
  const costPerSide = (product) => (product in COST_PER_SIDE ? COST_PER_SIDE[product] : /^M/.test(product) ? 0.94 : 2.87);

  // Full-size contract -> its Micro, one tenth the size. Used to estimate a single
  // unit's result when the account trades several units: a fraction of a full-size
  // contract has to be bought as Micros, which cost more per dollar.
  const MICRO_OF = { ES: 'MES', NQ: 'MNQ', RTY: 'M2K', YM: 'MYM', CL: 'MCL', GC: 'MGC' };
  const LIMITS = { day: 5, week: 10, month: 20 }; // loss limits, % of a unit
  const REQUIRED = ['Status', 'B/S', 'Contract', 'Product', 'avgPrice', 'filledQty', 'Fill Time'];
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  class RecordError extends Error {
    constructor(code, message) { super(message); this.code = code; }
  }

  function csv(text) {
    const rows = []; let row = [], cur = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) { if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
      else if (c === '"') q = true;
      else if (c === ',') { row.push(cur); cur = ''; }
      else if (c === '\n' || c === '\r') {
        if (c === '\r' && text[i + 1] === '\n') i++;
        row.push(cur); cur = '';
        if (row.some((x) => x.trim() !== '')) rows.push(row);
        row = [];
      } else cur += c;
    }
    row.push(cur); if (row.some((x) => x.trim() !== '')) rows.push(row);
    return rows;
  }

  // Returns realized profit or loss in dollars per calendar day of the fill, net of
  // estimated costs: [day, account $, single-unit $ estimate]. The estimate takes the
  // same trades at 1/units of the size, priced in Micros where that size is not a
  // whole full-size contract. Also returns facts the admin should see before publishing.
  function parseOrders(text, units) {
    units = units > 0 ? units : 1;
    const rows = csv(String(text).replace(/^\uFEFF/, ''));
    const head = (rows[0] || []).map((x) => x.trim());
    const missing = REQUIRED.filter((n) => head.indexOf(n) < 0);
    if (missing.length) throw new RecordError('columns', 'This is not a Tradovate Orders export. Missing column' + (missing.length > 1 ? 's' : '') + ': ' + missing.join(', ') + '.');
    const ix = {}; REQUIRED.concat(['Text']).forEach((n) => { ix[n] = head.indexOf(n); });
    const p2 = (x) => ('0' + x).slice(-2);
    const fills = [], products = {}; let autoLiq = 0;
    for (let k = 1; k < rows.length; k++) {
      const r = rows[k];
      if ((r[ix.Status] || '').trim() !== 'Filled') continue;
      const m = (r[ix['Fill Time']] || '').match(/(\d{1,2})\/(\d{1,2})\/(\d{4})\s+(\d{1,2}):(\d{2}):(\d{2})/);
      const px = parseFloat(String(r[ix.avgPrice]).replace(/,/g, '')), qty = parseInt(r[ix.filledQty], 10);
      if (!m || isNaN(px) || !qty) continue;
      const product = (r[ix.Product] || '').trim();
      if (!(product in POINT_VALUE)) throw new RecordError('product', 'Unknown product "' + product + '". Its point value is not set up yet.');
      products[product] = (products[product] || 0) + qty;
      if (ix.Text >= 0 && /autoliq/i.test(r[ix.Text] || '')) autoLiq++;
      fills.push({
        key: m[3] + p2(m[1]) + p2(m[2]) + p2(m[4]) + m[5] + m[6],
        day: m[3] + '-' + p2(m[1]) + '-' + p2(m[2]),
        contract: (r[ix.Contract] || '').trim(), product: product, pv: POINT_VALUE[product], fee: costPerSide(product),
        signed: /buy/i.test(r[ix['B/S']]) ? qty : -qty, px: px,
      });
    }
    if (!fills.length) throw new RecordError('empty', 'No filled orders in this file.');
    fills.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
    const pos = {}, days = new Map(), unit = new Map();
    const unitCost = (f, n) => {
      const share = n / units, micro = MICRO_OF[f.product];
      if (micro && Math.abs(share - Math.round(share)) > 1e-9) return share * 10 * costPerSide(micro);
      return share * f.fee;
    };
    for (const f of fills) {
      const n = Math.abs(f.signed);
      days.set(f.day, (days.get(f.day) || 0) - n * f.fee);
      unit.set(f.day, (unit.get(f.day) || 0) - unitCost(f, n));
      const P = pos[f.contract] || (pos[f.contract] = { q: 0, avg: 0 });
      if (P.q === 0 || (P.q > 0) === (f.signed > 0)) {
        P.avg = (P.avg * Math.abs(P.q) + f.px * n) / (Math.abs(P.q) + n); P.q += f.signed;
      } else {
        const closed = Math.min(n, Math.abs(P.q));
        const pl = (f.px - P.avg) * closed * f.pv * (P.q > 0 ? 1 : -1);
        days.set(f.day, days.get(f.day) + pl);
        unit.set(f.day, unit.get(f.day) + pl / units);
        P.q += f.signed; if (n > closed) P.avg = f.px;
      }
    }
    const open = Object.keys(pos).filter((c) => pos[c].q !== 0).map((c) => ({ contract: c, qty: pos[c].q }));
    const cents = (v) => Math.round(v * 100) / 100;
    const list = Array.from(days.entries()).sort((a, b) => (a[0] < b[0] ? -1 : 1)).map((d) => [d[0], cents(d[1]), cents(unit.get(d[0]))]);
    return { days: list, fills: fills.length, products: products, autoLiq: autoLiq, open: open, from: list[0][0], to: list[list.length - 1][0] };
  }

  // Dollars -> % of capital, 4 decimals: [day, account %, single-unit estimate %].
  function toPct(days, unitUsd, units) {
    const p = (v) => Math.round((v / unitUsd) * 100 * 10000) / 10000;
    return days.map((d) => [d[0], p(d[1] / (units || 1))].concat(d.length > 2 ? [p(d[2])] : []));
  }

  // Each day in the upload replaces that day on the record; other days stay.
  function mergeDays(current, incoming) {
    const map = new Map(current.map((d) => [d[0], d]));
    const rows = incoming.map((d) => {
      const before = map.has(d[0]) ? map.get(d[0])[1] : null;
      const status = before === null ? 'new' : Math.abs(before - d[1]) < 0.00005 ? 'same' : 'changed';
      map.set(d[0], d);
      return { date: d[0], before: before, after: d[1], unit: d.length > 2 ? d[2] : null, status: status };
    });
    const days = Array.from(map.values()).sort((a, b) => (a[0] < b[0] ? -1 : 1));
    const count = (s) => rows.filter((r) => r.status === s).length;
    return { days: days, rows: rows, added: count('new'), changed: count('changed'), same: count('same'), kept: current.length - count('changed') - count('same') };
  }

  const parts = (iso) => iso.split('-').map(Number);
  const dayName = (iso) => { const p = parts(iso); return MON[p[1] - 1] + ' ' + p[2] + ', ' + p[0]; };
  const weekOf = (iso) => {
    const p = parts(iso), dt = new Date(Date.UTC(p[0], p[1] - 1, p[2]));
    dt.setUTCDate(dt.getUTCDate() - ((dt.getUTCDay() + 6) % 7));
    return dt.toISOString().slice(0, 10);
  };

  // Headline figures and any loss limit reached, from % days.
  function summarize(days) {
    if (!days.length) return null;
    const sum = (list) => list.reduce((s, d) => s + d[1], 0);
    const worst = days.reduce((a, b) => (b[1] < a[1] ? b : a));
    const group = (keyOf) => { const m = new Map(); days.forEach((d) => { const k = keyOf(d[0]); m.set(k, (m.get(k) || 0) + d[1]); }); return m; };
    const breaches = [];
    days.forEach((d) => { if (d[1] <= -LIMITS.day) breaches.push({ period: 'Daily', label: dayName(d[0]), pct: d[1] }); });
    group(weekOf).forEach((v, k) => { if (v <= -LIMITS.week) breaches.push({ period: 'Weekly', label: 'Week of ' + dayName(k), pct: v }); });
    group((iso) => iso.slice(0, 7)).forEach((v, k) => { if (v <= -LIMITS.month) breaches.push({ period: 'Monthly', label: MON[+k.slice(5) - 1] + ' ' + k.slice(0, 4), pct: v }); });
    const est = days.map((d) => [d[0], d.length > 2 ? d[2] : d[1]]);
    const estWorst = est.reduce((a, b) => (b[1] < a[1] ? b : a));
    return { totalPct: sum(days), unitTotalPct: sum(est), unitWorst: { date: estWorst[0], pct: estWorst[1] }, worst: { date: worst[0], pct: worst[1] }, up: days.filter((d) => d[1] > 0).length, n: days.length, from: days[0][0], to: days[days.length - 1][0], breaches: breaches };
  }

  // Stable, readable JSON: one day per line, so each upload is a clean diff.
  function serializeRecord(record) {
    return JSON.stringify(record, null, 2).replace(/\[\n\s+"(\d{4}-\d{2}-\d{2})",\n\s+(-?[\d.e-]+)(?:,\n\s+(-?[\d.e-]+))?\n\s+\]/g,
      (m, day, a, b) => '["' + day + '", ' + a + (b !== undefined ? ', ' + b : '') + ']') + '\n';
  }

  function validateRecord(rec) {
    if (!rec || !Array.isArray(rec.days) || !rec.days.length) throw new RecordError('record', 'The record has no days.');
    if (!(rec.unit_usd > 0)) throw new RecordError('record', 'The record has no unit size.');
    let prev = '';
    rec.days.forEach((d) => {
      const num = (v) => typeof v === 'number' && isFinite(v);
      if (!Array.isArray(d) || (d.length !== 2 && d.length !== 3) || !/^\d{4}-\d{2}-\d{2}$/.test(d[0]) || !num(d[1]) || (d.length === 3 && !num(d[2]))) throw new RecordError('record', 'Bad day entry: ' + JSON.stringify(d));
      if (d[0] <= prev) throw new RecordError('record', 'Days are out of order at ' + d[0] + '.');
      prev = d[0];
    });
    return rec;
  }

  const pctText = (v) => (v < 0 ? '\u2212' : '+') + Math.abs(v).toFixed(1) + '%';

  return { POINT_VALUE, COST_PER_SIDE, LIMITS, RecordError, csv, parseOrders, toPct, mergeDays, summarize, serializeRecord, validateRecord, dayName, pctText };
});
