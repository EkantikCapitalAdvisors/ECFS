'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const CFG = require('../config.js');
const COMP = require('../lib/compliance.js');

const withStatus = (over) => Object.assign({}, CFG, { COMPLIANCE: Object.assign({}, CFG.COMPLIANCE, over) });

test('preparing: says not registered, not yet filed, no money accepted', () => {
  const n = COMP.notice(withStatus({ status: 'preparing' }).COMPLIANCE);
  assert.match(n, /not currently registered/);
  assert.match(n, /has not yet filed/);
  assert.match(n, /no money is accepted/);
  assert.doesNotMatch(n, /pending/);
});

test('filed: says the application is pending', () => {
  const n = COMP.notice(withStatus({ status: 'filed' }).COMPLIANCE);
  assert.match(n, /application is pending/);
  assert.doesNotMatch(n, /not yet filed/);
});

test('registered: no notice bar; footer names the NFA ID', () => {
  const cfg = withStatus({ status: 'registered', nfaId: '0123456' });
  assert.equal(COMP.notice(cfg.COMPLIANCE), '');
  assert.match(COMP.disclosures(cfg)[0].p, /NFA ID 0123456/);
});

test('invalid combinations are build errors', () => {
  assert.deepEqual(COMP.problems(CFG), []);
  assert.ok(COMP.problems(withStatus({ status: 'registered', nfaId: '' })).length);
  assert.ok(COMP.problems(withStatus({ status: 'preparing', acceptingFunds: true })).length);
  assert.ok(COMP.problems(withStatus({ status: 'maybe' })).length);
});

test('footer disclosures cover the required topics', () => {
  const hs = COMP.disclosures(CFG).map(d => d.h);
  for (const h of ['Registration status', 'Not an offer', 'Targets are not forecasts', 'Live campaign results', 'Hypothetical performance', 'Risk of loss', 'Capacity']) {
    assert.ok(hs.includes(h), 'missing ' + h);
  }
  const all = COMP.disclosures(CFG).map(d => d.p).join(' ');
  assert.match(all, /HYPOTHETICAL OR SIMULATED PERFORMANCE RESULTS/);
  assert.match(all, /proprietary account/);
  assert.match(all, /2% monthly yield/);
});
