import test from 'node:test'; import assert from 'node:assert/strict';
import { tax, income, summary } from '../app/tax.js';
const it = (o) => ({ status: 'sold', sell_date: '2026-05-01', platform: 'Vinted', buy_price: 0, costs: 0, proof: true, ...o });
test('600 000 Ft-ig nincs adó, felette igen', () => {
  assert.equal(tax(600000, 600000).tax, 0); assert.equal(tax(600001, 600001).tax, 60000);
  assert.equal(tax(900000, 400000).tax, 30000); assert.equal(tax(1000000, 250000).tax, 7500); assert.equal(tax(800000, 200000).tax, 0);
});
test('tétel jövedelme', () => {
  assert.equal(income(it({ sell_price: 1000, buy_price: 1500 })), 0);
  assert.equal(income(it({ sell_price: 1000, buy_price: 900, costs: 50, proof: false })), 250);
  assert.equal(income(it({ sell_price: 1000, buy_price: 600, costs: 100 })), 300);
});
test('összesítő: év, platform, készlet, 30 eladás, 2000 euró', () => {
  const a = Array.from({ length: 30 }, () => it({ sell_price: 1000 }));
  const s = summary([...a, it({ sell_price: 734000, platform: 'eBay' }), it({ sell_price: 5, sell_date: '2025-12-31' }), { status: 'stock', buy_price: 9, costs: 0 }], 2026, 'own');
  assert.equal(s.count, 31); assert.equal(s.revenue, 764000);
  assert.equal(s.platforms.find(p => p.name === 'Vinted').reported, true); assert.equal(s.platforms.find(p => p.name === 'eBay').reported, false);
  assert.equal(summary(a.slice(1), 2026, 'own').platforms[0].reported, false);
  assert.equal(summary([it({ sell_price: 734001 })], 2026, 'own').platforms[0].reported, true);
});
test('haszonért eladónál nincs adóbecslés', () => assert.equal(summary([it({ sell_price: 2000000 })], 2026, 'biz').tax, null));
