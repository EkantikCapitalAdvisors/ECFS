// Tests for the Airworthy live record. Run: node --test airworthy/test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const A = require('./tradovate.js');
const { build } = require('./build.js');

const HEAD = 'orderId,Account,Order ID,B/S,Contract,Product,Product Description,avgPrice,filledQty,Fill Time,lastCommandId,Status,Text,Notional Value';
const row = (side, contract, product, px, qty, time, status = 'Filled', text = 'DOM') =>
  ['1', 'ACC', '1', ' ' + side, contract, product, 'desc', px, qty, time, '1', ' ' + status, text, '"1,000.00"'].join(',');

test('long ES round trip: points x $50 less costs on both sides', () => {
  const out = A.parseOrders([HEAD,
    row('Buy', 'ESZ6', 'ES', '5000', 1, '12/01/2026 09:00:00'),
    row('Sell', 'ESZ6', 'ES', '5010', 1, '12/01/2026 09:30:00')].join('\n'));
  assert.deepStrictEqual(out.days, [['2026-12-01', 494.26, 494.26]]); // 10 x 50 - 2 x 2.87; one unit = the whole account
  assert.strictEqual(out.fills, 2);
  assert.deepStrictEqual(out.open, []);
});

test('short MES with a partial close, cancelled rows ignored, losses booked on the closing day', () => {
  const out = A.parseOrders([HEAD,
    row('Sell', 'MESZ6', 'MES', '5000', 2, '12/02/2026 09:00:00'),
    row('Buy', 'MESZ6', 'MES', '4990', 1, '12/02/2026 10:00:00', 'Canceled'),
    row('Buy', 'MESZ6', 'MES', '5004', 1, '12/02/2026 11:00:00'),
    row('Buy', 'MESZ6', 'MES', '5006', 1, '12/03/2026 09:00:00', 'Filled', 'AutoLiq')].join('\r\n'));
  // Dec 2: 3 contract-sides of cost, -4 pts x $5 on one contract. Dec 3: -6 pts x $5, one side of cost.
  assert.deepStrictEqual(out.days, [['2026-12-02', -22.82, -22.82], ['2026-12-03', -30.94, -30.94]]);
  assert.strictEqual(out.autoLiq, 1);
  assert.deepStrictEqual(out.products, { MES: 4 });
});

test('one-unit estimate: half an ES contract is priced as five Micros, whole contracts keep ES costs', () => {
  const half = A.parseOrders([HEAD,
    row('Buy', 'ESZ6', 'ES', '5000', 1, '12/01/2026 09:00:00'),
    row('Sell', 'ESZ6', 'ES', '5010', 1, '12/01/2026 09:30:00')].join('\n'), 2);
  assert.deepStrictEqual(half.days, [['2026-12-01', 494.26, 240.6]]); // 500 / 2 - 2 sides x 5 MES x 0.94
  const whole = A.parseOrders([HEAD,
    row('Buy', 'ESZ6', 'ES', '5000', 2, '12/01/2026 09:00:00'),
    row('Sell', 'ESZ6', 'ES', '5010', 2, '12/01/2026 09:30:00')].join('\n'), 2);
  assert.deepStrictEqual(whole.days, [['2026-12-01', 988.52, 494.26]]); // one ES each side per unit
  const micro = A.parseOrders([HEAD,
    row('Buy', 'MESZ6', 'MES', '5000', 5, '12/01/2026 09:00:00'),
    row('Sell', 'MESZ6', 'MES', '5010', 5, '12/01/2026 09:30:00')].join('\n'), 2);
  assert.deepStrictEqual(micro.days, [['2026-12-01', 240.6, 120.3]]); // Micros scale in proportion
  assert.deepStrictEqual(A.toPct(half.days, 10000, 2), [['2026-12-01', 2.4713, 2.406]]);
  const s = A.summarize([['2026-12-01', 1, 0.5], ['2026-12-02', -2, -2.5]]);
  assert.strictEqual(s.unitTotalPct, -2);
  assert.deepStrictEqual(s.unitWorst, { date: '2026-12-02', pct: -2.5 });
});

test('an open position at the end of the file is reported', () => {
  const out = A.parseOrders([HEAD, row('Buy', 'ESZ6', 'ES', '5000', 2, '12/01/2026 09:00:00')].join('\n'));
  assert.deepStrictEqual(out.open, [{ contract: 'ESZ6', qty: 2 }]);
});

test('wrong files are refused with a plain reason', () => {
  assert.throws(() => A.parseOrders('Date,Amount\n1,2'), (e) => e.code === 'columns');
  assert.throws(() => A.parseOrders([HEAD, row('Buy', 'ZBZ6', 'ZB', '110', 1, '12/01/2026 09:00:00')].join('\n')), (e) => e.code === 'product');
  assert.throws(() => A.parseOrders([HEAD, row('Buy', 'ESZ6', 'ES', '5000', 1, '12/01/2026 09:00:00', 'Canceled')].join('\n')), (e) => e.code === 'empty');
});

test('merge: uploaded days replace the same days, other days are kept', () => {
  const m = A.mergeDays([['2026-12-01', 1], ['2026-12-02', 2], ['2026-12-03', 3]], [['2026-12-02', 2], ['2026-12-03', -1], ['2026-12-04', 4]]);
  assert.deepStrictEqual(m.days, [['2026-12-01', 1], ['2026-12-02', 2], ['2026-12-03', -1], ['2026-12-04', 4]]);
  assert.deepStrictEqual([m.added, m.changed, m.same, m.kept], [1, 1, 1, 1]);
});

test('loss limits: reaching 5% a day, 10% a week or 20% a month is flagged', () => {
  const s = A.summarize([['2026-12-01', -5], ['2026-12-02', -4.9], ['2026-12-03', -0.2], ['2026-12-08', -4], ['2026-12-09', -4], ['2026-12-10', -1.5], ['2026-12-14', -1]]);
  assert.deepStrictEqual(s.breaches.map((b) => b.period + ' ' + b.label), ['Daily Dec 1, 2026', 'Weekly Week of Nov 30, 2026', 'Monthly Dec 2026']);
  assert.strictEqual(s.worst.date, '2026-12-01');
});

test('the record file is valid and round-trips through the serializer', () => {
  const text = fs.readFileSync(path.join(__dirname, '..', 'data', 'live-record.json'), 'utf8');
  const rec = A.validateRecord(JSON.parse(text));
  assert.strictEqual(A.serializeRecord(rec), text);
  assert.ok(rec.uploads.length >= 1);
});

test('the page builds from the record, with live figures in the hero', () => {
  const src = fs.readFileSync(path.join(__dirname, 'page.dc.html'), 'utf8');
  const record = { unit_usd: 20000, updated: '2027-01-05', days: [['2026-12-01', 1.5], ['2026-12-02', -2.2], ['2027-01-04', 3]], uploads: [] };
  const html = build({ src, record, endpoint: 'https://example.com/form' });
  assert.ok(!/\{\{|<sc-/.test(html));
  assert.match(html, /\+2\.3%<\/div>\s*<div[^>]*>live return since Dec 1, 2026, after trading costs/);
  assert.match(html, /−2\.2%<\/div>\s*<div[^>]*>worst live day, inside the 5% daily limit/);
  assert.match(html, /Last updated from Tradovate records on Jan 5, 2027\./);
  assert.match(html, /data-panel="quarter"[\s\S]*Q1 2027/);
});
