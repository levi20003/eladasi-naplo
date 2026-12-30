import test from 'node:test'; import assert from 'node:assert/strict';
import { estimate, incomeRange, summary, rulesFor } from '../app/tax.js';
import { num } from '../app/num.js';
const it = o => ({ status: 'sold', sell_date: '2026-05-01', platform: 'Vinted', buy_price: 0, costs: 0, proof: true, ...o });
const est = (revenue, n) => estimate({ year: 2026, kind: 'own', revenue, low: n, high: n });
test('600 000 Ft-ig nincs adó, felette igen', () => {
  assert.equal(est(600000, 600000).tax, 0); assert.equal(est(600001, 600001).tax, 60000);
  assert.equal(est(900000, 400000).tax, 30000); assert.equal(est(1000000, 250000).tax, 7500); assert.equal(est(800000, 200000).tax, 0);
});
test('nem ellenőrzött évre nincs határ és nincs adó', () => {
  for (const y of [2025, 2027]) {
    assert.equal(rulesFor(y), null);
    const s = summary([it({ sell_price: 5000000, sell_date: `${y}-02-01` })], y, 'own');
    assert.equal(s.tax, null); assert.equal(s.free, null); assert.equal(s.why, 'year'); assert.equal(s.platforms[0].reported, false); assert.equal(s.profit, 5000000);
  }
});
test('veszteséges eladásnál csak akkor van összeg, ha mindkét értelmezés ugyanazt adja', () => {
  // Az audit példája: 500 000 Ft bevétel 200 000 Ft vételárral és 400 000 Ft bevétel 700 000 Ft vételárral.
  const s = summary([it({ sell_price: 500000, buy_price: 200000 }), it({ sell_price: 400000, buy_price: 700000 })], 2026, 'own');
  assert.equal(s.tax, null); assert.equal(s.why, 'loss');
  assert.equal(summary([it({ sell_price: 700000, buy_price: 600000 }), it({ sell_price: 100, buy_price: 500 })], 2026, 'own').tax, 0);
});
test('igazolás nélküli vételár', () => {
  assert.deepEqual(incomeRange([it({ sell_price: 1000, buy_price: 600, proof: false }), it({ sell_price: 500, buy_price: 200 })]), { low: 300, high: 1300 });
  assert.equal(summary([it({ sell_price: 900000, proof: false })], 2026, 'own').why, 'proof');
  assert.equal(summary([it({ sell_price: 100000, proof: false })], 2026, 'own').tax, 0);
});
test('összesítő: év, platform, készlet, 30 eladás, 2000 euró', () => {
  const a = Array.from({ length: 30 }, () => it({ sell_price: 1000 }));
  const s = summary([...a, it({ sell_price: 734000, platform: 'eBay' }), it({ sell_price: 5, sell_date: '2025-12-31' }), { status: 'stock', buy_price: 9, costs: 0 }], 2026, 'own');
  assert.equal(s.count, 31); assert.equal(s.revenue, 764000);
  assert.equal(s.platforms.find(p => p.name === 'Vinted').reported, true); assert.equal(s.platforms.find(p => p.name === 'eBay').reported, false);
  assert.equal(summary(a.slice(1), 2026, 'own').platforms[0].reported, false);
  assert.equal(summary([it({ sell_price: 734001 })], 2026, 'own').platforms[0].reported, true);
});
test('haszonért eladónál és válasz nélkül nincs adóbecslés', () => {
  assert.equal(summary([it({ sell_price: 2000000 })], 2026, 'biz').tax, null); assert.equal(summary([it({ sell_price: 1000 })], 2026, null).tax, null);
});
test('ár beolvasása', () => {
  for (const [s, n] of [['', null], ['1500', 1500], ['1 500', 1500], ['1.500', 1500], ['1.500.000', 1500000], ['1 2345', 12345], ['100000000', 1e8]]) assert.equal(num(s), n, s);
  for (const s of ['12.50', '1500.5', '12,50', '1.5000', '-5', 'abc', '100000001']) assert.ok(Number.isNaN(num(s)), s);
});
