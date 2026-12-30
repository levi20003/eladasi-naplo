import test, { beforeEach } from 'node:test'; import assert from 'node:assert/strict';
import { LocalStore, Conflict, Full } from '../app/store.js';
import { parseBackup } from '../app/merge.js';
const KEY = 'eladasi-naplo-v1'; let mem, limit;
globalThis.localStorage = { getItem: k => mem.get(k) ?? null, removeItem: k => mem.delete(k), setItem: (k, v) => { if (v.length > limit) throw Object.assign(Error('q'), { name: 'QuotaExceededError' }); mem.set(k, v); } };
beforeEach(() => { mem = new Map(); limit = Infinity; });
const stock = (o = {}) => ({ name: 'Kabát', status: 'stock', buy_price: 100, costs: 0, ...o }), wait = () => new Promise(r => setTimeout(r, 5));
const file = d => parseBackup(JSON.stringify({ app: 'eladasi-naplo', v: 2, ...d }));

test('a korábbi változat adata megmarad és szerkeszthető', async () => {
  const old = { id: 'a', created_at: '2026-12-29T10:00:00.000Z', ...stock(), platform: '', note: '' }; mem.set(KEY, JSON.stringify({ kind: 'biz', items: [old] }));
  const s = new LocalStore(); assert.equal((await s.meta()).kind, 'biz'); await s.tidy(); assert.equal((await s.list()).length, 1);
  await s.save({ ...old, name: 'Új név' }); assert.deepEqual((await s.list()).map(i => [i.id, i.name, i.created_at]), [['a', 'Új név', old.created_at]]);
});
test('két lapon szerkesztett tétel nem íródik felül szó nélkül', async () => {
  const a = new LocalStore(), b = new LocalStore(), it = await a.save(stock()); await wait();
  await a.save({ ...it, note: 'első' });
  await assert.rejects(b.save({ ...it, note: 'második' }), e => e instanceof Conflict && e.latest.note === 'első');
  assert.equal((await a.list())[0].note, 'első');
  await b.save({ ...it, note: 'második' }, null, true); assert.equal((await a.list())[0].note, 'második');
  await a.remove(it); await assert.rejects(b.save(it), e => e instanceof Conflict && e.latest === null);
  await b.save(it, null, true); assert.equal((await a.list()).length, 1); assert.equal((await a.trash()).length, 0);
});
test('lomtár: visszahozás, 30 nap után végleges törlés', async () => {
  const s = new LocalStore(), it = await s.save(stock()); await s.remove(it); assert.equal((await s.list()).length, 0);
  await s.restore((await s.trash())[0]); assert.equal((await s.list())[0].deleted_at, undefined); await s.remove(it);
  await s.tidy(); assert.equal((await s.trash()).length, 1);
  const d = JSON.parse(mem.get(KEY)); d.trash[0].deleted_at = '2026-01-01T00:00:00.000Z'; mem.set(KEY, JSON.stringify(d));
  await s.tidy(); assert.equal((await s.trash()).length, 0);
});
test('régi mentés nem írja felül az újabbat, és nem hozza vissza a töröltet', async () => {
  const s = new LocalStore(), x = await s.save(stock({ name: 'X' })), y = await s.save(stock({ name: 'Y' })), z = await s.save(stock({ name: 'Z' })), b = await s.backup(); await wait();
  await s.save({ ...x, name: 'X újabb' }); await s.remove(y); await s.drop([z.id]);
  const r = await s.merge(file(b)); assert.deepEqual([r.add.length, r.update.length, r.newer, r.deleted], [1, 0, 1, 1]);
  assert.deepEqual((await s.list()).map(i => i.name).sort(), ['X újabb', 'Z']);
  await s.merge(file(b), true); assert.equal((await s.list()).length, 3); assert.equal((await s.trash()).length, 0);
  const again = await s.merge(file(b)); assert.equal(again.add.length, 0); assert.equal((await s.list()).length, 3);
});
test('újabb mentés frissíti a régebbi helyi adatot', async () => {
  const s = new LocalStore(), x = await s.save(stock()), b = await s.backup(); b.items[0] = { ...b.items[0], name: 'Frissebb', updated_at: new Date(Date.now() + 1000).toISOString() };
  assert.equal((await s.merge(file(b))).update.length, 1); assert.equal((await s.list())[0].name, 'Frissebb'); assert.equal((await s.list())[0].id, x.id);
});
test('a korábbi formátumú mentés is visszatölthető', async () => {
  const s = new LocalStore(); await s.merge(parseBackup(JSON.stringify({ app: 'eladasi-naplo', v: 1, name: 'Bolt', kind: 'biz', items: [{ id: 'a', created_at: '2026-12-29T10:00:00.000Z', ...stock() }] })));
  assert.equal((await s.list()).length, 1); assert.deepEqual([(await s.meta()).name, (await s.meta()).kind], ['Bolt', 'biz']);
});
test('hibás mentés: elutasítás, az adat marad', async () => {
  const good = { id: 'a', created_at: '2026-12-29', ...stock() };
  for (const i of [{ ...good, buy_price: 1.5 }, { ...good, buy_price: -1 }, { ...good, status: 'sold' }, { ...good, receipt_path: 'https://x' }, { ...good, status: 'sold', sell_price: 1, sell_date: '2026-13-01' }]) assert.throws(() => file({ items: [i] }), /nem töltöttük be/);
  assert.throws(() => parseBackup('nem json'), /nem töltöttük be/);
});
test('sérült helyi adatot semmi nem ír felül', async () => {
  mem.set(KEY, '{"items":[{"id"'); const s = new LocalStore(); assert.deepEqual(await s.list(), []); assert.equal(s.damaged, '{"items":[{"id"');
  await assert.rejects(s.save(stock()), /sérült/); await assert.rejects(s.setMeta({ kind: 'biz' }), /sérült/); await s.tidy(); assert.equal(mem.get(KEY), '{"items":[{"id"');
  await s.clear(); await s.save(stock()); assert.equal((await s.list()).length, 1);
});
test('betelt tárhely: hibát jelez, a régi adat marad, törölni lehet', async () => {
  const s = new LocalStore(), it = await s.save(stock({ receipt_path: 'data:image/jpeg;base64,' + 'A'.repeat(500) })); limit = mem.get(KEY).length;
  await assert.rejects(s.save(stock({ note: 'x'.repeat(400) })), e => e instanceof Full); assert.equal((await s.list()).length, 1);
  assert.equal((await s.remove(it)).noPhoto, true); assert.equal((await s.list()).length, 0); assert.equal((await s.trash()).length, 1);
});
test('minták a mentésből kimaradnak', async () => { const s = new LocalStore(); await s.save(stock({ sample: true })); await s.save(stock()); assert.equal((await s.backup()).items.length, 1); });
