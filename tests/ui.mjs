// Felületteszt telefonméretben. Kell hozzá: npm install --no-save playwright && npx playwright install chromium
import { createServer } from 'node:http'; import { readFile } from 'node:fs/promises'; import { extname, join, normalize } from 'node:path'; import assert from 'node:assert/strict';
import { chromium } from 'playwright';
const ROOT = new URL('..', import.meta.url).pathname, SHOTS = process.env.SHOTS;
const TYPE = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
const srv = createServer(async (q, r) => { let p = normalize(new URL(q.url, 'http://x').pathname); if (p.endsWith('/')) p += 'index.html'; try { const b = await readFile(join(ROOT, p)); r.writeHead(200, { 'Content-Type': TYPE[extname(p)] ?? 'text/plain' }); r.end(b); } catch { r.writeHead(404); r.end(); } });
await new Promise(ok => srv.listen(0, ok)); const URL0 = `http://localhost:${srv.address().port}/`, KEY = 'eladasi-naplo-v1';
const br = await chromium.launch(); let bad = 0; const only = process.argv[2], queue = [];
const t = (...x) => queue.push(x);
async function run(name, f, { cloud, time = '2026-12-30T10:00:00', data, fake = {} } = {}) {
  if (only && !name.includes(only)) return;
  const ctx = await br.newContext({ viewport: { width: 390, height: 780 }, acceptDownloads: true, locale: 'hu-HU', timezoneId: 'Europe/Budapest' }), p = await ctx.newPage(), errs = [];
  p.on('pageerror', e => errs.push(String(e))); p.setDefaultTimeout(5000); await ctx.clock.install({ time: new Date(time) });
  if (cloud) { await ctx.route('**/config.js', async r => r.fulfill({ contentType: 'text/javascript', body: (await readFile(ROOT + 'config.js', 'utf8')).replace('live: false', 'live: true') })); await ctx.route('**/vendor/supabase.js', async r => r.fulfill({ contentType: 'text/javascript', body: await readFile(ROOT + 'tests/fake_supabase.js', 'utf8') })); }
  await ctx.addInitScript(([k, d, f]) => { window.FAKE = { plan: 'biz', ...f }; if (d && !sessionStorage.seeded) { sessionStorage.seeded = 1; if (!localStorage.getItem(k)) localStorage.setItem(k, typeof d === 'string' ? d : JSON.stringify(d)); } }, [KEY, data, fake]);
  const app = { ctx, p, open: async (q = '') => { await p.goto(URL0 + 'app/' + q); }, view: () => p.locator('#view').innerText(), db: () => p.evaluate(k => JSON.parse(localStorage.getItem(k)), KEY),
    fill: async o => { for (const [k, v] of Object.entries(o)) await p.fill('#i-' + k, v); }, save: () => p.click('#save'), closed: () => p.waitForFunction(() => !document.querySelector('#dlg').open), shot: n => SHOTS && p.screenshot({ path: join(SHOTS, n + '.png') }) };
  try { await f(app); assert.deepEqual(errs, []); console.log('ok  ', name); } catch (e) { bad++; console.log('HIBA', name, '\n', e.message.slice(0, 900)); await app.shot('hiba-' + name.slice(0, 12)); }
  await ctx.close();
}
const has = (s, re) => assert.match(s.replace(/\u00a0/g, ' '), re);
const sold = (id, o = {}) => ({ id, created_at: '2026-12-01T10:00:00.000Z', name: 'Tétel ' + id, platform: 'Vinted', status: 'sold', buy_price: 1000, buy_date: null, sell_price: 3000, sell_date: '2026-12-01', costs: 0, proof: true, receipt_path: null, note: '', ...o });

t('első indítás: kérdés, majd első eladás', async a => {
  await a.open(); await a.p.waitForSelector('text=Miért adsz el?'); await a.shot('01-kerdes'); await a.p.click('[data-k=biz]');
  await a.p.click('[data-do=first]'); await a.shot('02-urlap'); await a.fill({ name: 'Kabát', sell: '9 900', buy: '4.500' }); await a.save(); await a.closed(); await a.p.waitForSelector('text=5 400');
  const d = await a.db(); assert.equal(d.kind, 'biz'); assert.equal(d.items[0].buy_price, 4500); await a.shot('03-naplo'); await a.p.reload(); await a.p.waitForSelector('text=Kabát');
});
t('a kalkulátor válasza átjön, és utána nem kérdez', async a => {
  await a.p.goto(URL0); await a.p.check('#m-biz'); await a.p.locator('a.cta').first().click(); await a.p.waitForSelector('text=Írd be az első eladásod'); assert.equal((await a.db()).kind, 'biz'); assert.ok(!a.p.url().includes('cel='));
});
t('korábbi adat megmarad, a kérdés megválaszolása után látszik', async a => { await a.open(); await a.p.click('[data-k=own]'); await a.p.waitForSelector('text=Tétel a'); assert.equal((await a.db()).items.length, 2); }, { data: { items: [sold('a'), sold('b')] } });
t('betelt tárhely: látható hiba az űrlapon, a beírt adat megmarad', async a => {
  await a.open(); await a.p.click('#new'); await a.fill({ name: 'Cipő', sell: '100' }); await a.p.evaluate(() => { Storage.prototype.setItem = () => { throw new DOMException('q', 'QuotaExceededError'); }; });
  await a.save(); const e = a.p.locator('#ef-e'); await e.waitFor(); has(await e.innerText(), /Nincs elmentve.*Betelt/); assert.ok(await e.evaluate(x => { const r = x.getBoundingClientRect(); return document.elementFromPoint(r.x + 5, r.y + r.height / 2) === x; }), 'a hibaüzenetet valami eltakarja'); assert.equal(await a.p.inputValue('#i-name'), 'Cipő'); await a.shot('04-hiba');
}, { data: { kind: 'own', items: [] } });
t('félkész űrlap: Esc, dupla Esc és Bezárás is rákérdez', async a => {
  await a.open(); await a.p.click('#new'); await a.fill({ name: 'Félkész' });
  for (const f of [() => a.p.keyboard.press('Escape'), async () => { await a.p.keyboard.press('Escape'); await a.p.keyboard.press('Escape'); await a.p.keyboard.press('Escape'); }, () => a.p.click('[data-do=close]')]) { await f(); await a.p.waitForSelector('#toss'); assert.equal(await a.p.inputValue('#i-name'), 'Félkész'); if (f.length === 0) await a.shot('05-bezaras'); await a.p.click('#stay'); }
  await a.p.keyboard.press('Escape'); await a.p.click('#toss'); await a.closed(); await a.p.click('#new'); assert.equal(await a.p.inputValue('#i-name'), ''); await a.p.keyboard.press('Escape'); await a.closed();
}, { data: { kind: 'own', items: [] } });
t('tizedesjegyes ár: hiba, nincs mentés', async a => { await a.open(); await a.p.click('#new'); for (const v of ['12.50', '1500.5']) { await a.fill({ name: 'X', sell: v }); await a.save(); has(await a.p.locator('#i-sell-e').innerText(), /tizedesek nélkül/); } assert.equal((await a.db()).items.length, 0); }, { data: { kind: 'own', items: [] } });
t('hibás vételi nap kinyitja a további adatokat', async a => { await a.open(); await a.p.click('#new'); await a.fill({ name: 'X', sell: '100' }); await a.p.click('#more summary'); await a.fill({ bdate: '2026-12-30', sdate: '2026-12-01' }); await a.p.click('#more summary'); await a.save(); await a.p.waitForSelector('#i-bdate-e:visible'); }, { data: { kind: 'own', items: [] } });
t('csak a minták törlődnek', async a => {
  await a.open(); await a.p.click('[data-do=sample]'); await a.p.waitForSelector('text=Mintaadatokat látsz'); await a.p.click('#new'); await a.fill({ name: 'Saját', sell: '500' }); await a.save(); await a.closed();
  await a.p.click('.row:has-text("Futócipő")'); await a.fill({ sell: '15 000' }); await a.save(); await a.closed(); await a.p.click('[data-do=unsample]'); await a.p.waitForSelector('text=Mintaadatokat látsz', { state: 'detached' });
  assert.deepEqual((await a.db()).items.map(i => i.name).sort(), ['Futócipő', 'Saját']);
}, { data: { kind: 'own', items: [] } });
t('két lap: ütközés jelzése, egyik változat sem vész el szó nélkül', async a => {
  await a.open(); const q = await a.ctx.newPage(); await q.goto(URL0 + 'app/'); await q.click('.row'); await a.p.click('.row');
  await a.fill({ name: 'Első lap' }); await a.save(); await a.closed(); await q.fill('#i-name', 'Második lap'); await q.click('#save'); await q.waitForSelector('#mine'); has(await q.locator('#ef-e').innerText(), /közben egy másik lapon/); if (SHOTS) await q.screenshot({ path: SHOTS + '/06-utkozes.png' });
  assert.equal((await a.db()).items[0].name, 'Első lap'); await q.click('#theirs'); await q.waitForFunction(() => document.querySelector('#i-name')?.value === 'Első lap'); await q.fill('#i-name', 'Harmadik'); await q.click('#save'); await q.waitForFunction(() => !document.querySelector('#dlg').open); assert.equal((await a.db()).items[0].name, 'Harmadik');
}, { data: { kind: 'own', items: [sold('a')] } });
t('törlés, lomtár, visszaállítás, ürítés', async a => {
  await a.open(); await a.p.click('.row >> nth=0'); await a.p.click('#del'); await a.closed(); await a.p.click('nav a[href="#fiok"]'); await a.p.waitForSelector('text=Lomtár'); await a.shot('07-fiok'); await a.p.click('[data-back]'); await a.p.waitForSelector('h2:has-text("Lomtár")', { state: 'detached' }); assert.equal((await a.db()).items.length, 2);
  await a.p.click('nav a[href="#naplo"]'); await a.p.click('.row >> nth=0'); await a.p.click('#del'); await a.closed(); await a.p.click('nav a[href="#fiok"]'); await a.p.click('[data-do=empty]'); await a.p.click('[data-do=empty]'); await a.p.waitForSelector('h2:has-text("Lomtár")', { state: 'detached' }); assert.equal((await a.db()).trash.length, 0);
}, { data: { kind: 'own', items: [sold('a'), sold('b')] } });
t('mentés letöltése, visszatöltés törölt és újabb tétellel', async a => {
  await a.open('#fiok'); const [d] = await Promise.all([a.p.waitForEvent('download'), a.p.click('[data-do=backup]')]), f = await d.path(); await a.p.click('nav a[href="#naplo"]');
  await a.p.click('.row:has-text("Tétel a")'); await a.fill({ name: 'Újabb a' }); await a.save(); await a.closed(); await a.p.click('.row:has-text("Tétel b")'); await a.p.click('#del'); await a.closed(); await a.p.click('nav a[href="#fiok"]');
  await a.p.setInputFiles('#bfile', { name: 'm.json', mimeType: 'application/json', buffer: await readFile(f) }); await a.p.waitForSelector('#alldel'); has(await a.p.locator('#bout').innerText(), /1 tételnél a mostani változat újabb.*1 tételt a mentés óta töröltél/s); await a.p.click('#alldel'); await a.p.waitForFunction(() => /1 tétel visszajött/.test(document.querySelector('#bout').textContent));
  assert.deepEqual((await a.db()).items.map(i => i.name).sort(), ['Tétel b', 'Újabb a']);
}, { data: { kind: 'own', items: [sold('a'), sold('b')] } });
t('sérült helyi adat: nem íródik felül, letölthető', async a => { await a.open(); await a.p.waitForSelector('text=A helyi adat sérült'); await a.shot('08-serult'); const [d] = await Promise.all([a.p.waitForEvent('download'), a.p.click('[data-do=rescue]')]); assert.equal(await readFile(await d.path(), 'utf8'), '{"items":[{'); await a.p.click('[data-do=fresh]'); await a.p.click('[data-do=fresh]'); await a.p.click('[data-k=own]'); await a.p.waitForSelector('[data-do=first]'); }, { data: '{"items":[{' });
t('emlékeztető régi mentésre', async a => { await a.open(); await a.p.waitForSelector('text=Készíts biztonsági mentést'); await Promise.all([a.p.waitForEvent('download'), a.p.click('[data-do=backup]')]); await a.p.waitForSelector('text=Készíts biztonsági mentést', { state: 'detached' }); }, { data: { kind: 'biz', items: ['a', 'b', 'c', 'd', 'e'].map(i => sold(i)) } });
t('2027: nincs adóösszeg és határ, a 2026-os év megmarad', async a => {
  await a.open('#ev'); await a.p.waitForSelector('text=Éves összesítő'); has(await a.view(), /2027\. évi adóhatárokat még nem ellenőriztük/); assert.doesNotMatch(await a.view(), /Becsült adó/); await a.shot('09-2027'); await a.p.selectOption('#year', '2026'); has(await a.view(), /Becsült adó, 2026/);
}, { time: '2027-01-02T10:00:00', data: { kind: 'own', items: [sold('a'), sold('b', { sell_date: '2027-01-01', sell_price: 900000 })] } });
t('határ felett 200 000 Ft jövedelem alatt nem ír bevallást', async a => { await a.open(); has(await a.view(), /jövedelmed legfeljebb 200 000 Ft, ezért nem kell bevallanod/); }, { data: { kind: 'own', items: [sold('a', { sell_price: 700000, buy_price: 600000 })] } });
t('kalkulátor és app ugyanazt mondja veszteségnél', async a => {
  await a.p.goto(URL0); await a.p.fill('#rev', '900 000'); await a.p.fill('#cost', '900 001'); assert.equal(await a.p.innerText('#tax'), 'Könyvelő kell'); await a.p.fill('#cost', '500 000'); has(await a.p.innerText('#tax'), /30 000 Ft/); await a.shot('10-kalkulator');
  await a.open('#ev'); has(await a.view(), /van veszteséges eladásod/); assert.doesNotMatch(await a.view(), /Becsült adó/);
}, { data: { kind: 'own', items: [sold('a', { sell_price: 500000, buy_price: 200000 }), sold('b', { sell_price: 400000, buy_price: 700000 })] } });
t('Excel letölthető', async a => { await a.open('#ev'); const [d] = await Promise.all([a.p.waitForEvent('download'), a.p.click('[data-do=xlsx]')]); assert.match(d.suggestedFilename(), /2026\.xlsx$/); }, { data: { kind: 'biz', items: [sold('a')] } });

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'), photo = { name: 'b.png', mimeType: 'image/png', buffer: png };
const cdb = a => a.p.evaluate(() => JSON.parse(localStorage.getItem('fake-db')));
const begin = async a => { await a.open(); await a.p.click('[data-k=biz]'); await a.p.waitForSelector('[data-do=first]'); };
const add = async (a, name, pic) => { await a.p.click('#new'); await a.fill({ name, sell: '1000' }); if (pic) { await a.p.click('#more summary'); await a.p.setInputFiles('#i-photo', photo); } await a.save(); };
t('fiók: kérdés után nyílik a napló, kapcsolat nélkül látható mentési hiba, utána sikerül', async a => {
  await begin(a); assert.equal((await cdb(a)).ws.kind, 'biz'); await a.p.evaluate(() => FAKE.down = true); await add(a, 'Óra'); await a.p.waitForSelector('#ef-e:visible'); has(await a.p.innerText('#ef-e'), /Nincs elmentve\. Nincs kapcsolat/); await a.p.evaluate(() => FAKE.down = false); await a.save(); await a.closed(); assert.equal((await cdb(a)).items.length, 1);
}, { cloud: true });
t('fiók: elveszett válasz után az újabb mentés nem kettőz', async a => { await begin(a); await a.p.evaluate(() => FAKE.lose = true); await add(a, 'Óra'); await a.p.waitForSelector('#ef-e:visible'); await a.save(); await a.closed(); assert.equal((await cdb(a)).items.length, 1); }, { cloud: true });
t('fiók: a törölt kép a tárhelyről is eltűnik, hiba után később', async a => {
  await begin(a); await add(a, 'Óra', true); await a.closed(); assert.equal(Object.keys((await cdb(a)).files).length, 1); await a.p.evaluate(() => FAKE.storageDown = true);
  await a.p.click('.row'); await a.p.click('#noshot'); await a.save(); await a.closed(); assert.equal(Object.keys((await cdb(a)).files).length, 1); assert.equal((await cdb(a)).items[0].receipt_path, null); await a.p.reload(); await a.p.waitForFunction(() => !Object.keys(JSON.parse(localStorage.getItem('fake-db')).files).length);
}, { cloud: true });
t('fiók: máshol módosított és törölt tétel érthető üzenetet ad', async a => {
  await begin(a); await add(a, 'Óra'); await a.closed(); await a.p.click('.row'); await a.p.evaluate(() => { FAKE.db.items[0].name = 'Telefonról'; FAKE.db.items[0].updated_at = 'más'; }); await a.fill({ note: 'x' }).catch(() => {}); await a.fill({ name: 'Gépről' }); await a.save(); await a.p.waitForSelector('#mine'); assert.doesNotMatch(await a.p.innerText('#ef-e'), /előfizetés/); await a.p.click('#mine'); await a.closed(); assert.equal((await cdb(a)).items[0].name, 'Gépről');
  await a.p.click('.row'); await a.p.evaluate(() => { FAKE.db.items[0].deleted_at = 'most'; }); await a.fill({ name: 'Újra' }); await a.save(); await a.p.waitForSelector('#mine'); has(await a.p.innerText('#ef-e'), /törölték/); await a.p.click('#mine'); await a.closed(); assert.equal((await cdb(a)).items[0].deleted_at, null);
}, { cloud: true });
t('fiók: teljes mentés képpel, visszatöltés törlés után', async a => {
  await begin(a); await add(a, 'Óra', true); await a.closed(); await a.p.click('nav a[href="#fiok"]'); await a.shot('11-fiok-felho'); const [d] = await Promise.all([a.p.waitForEvent('download'), a.p.click('[data-do=backup]')]), f = await readFile(await d.path()); assert.match(JSON.parse(f).items[0].receipt_path, /^data:image\/jpeg/);
  await a.p.evaluate(() => { FAKE.db.items = []; FAKE.db.files = {}; FAKE.keep(); }); await a.p.setInputFiles('#bfile', { name: 'm.json', mimeType: 'application/json', buffer: f }); await a.p.waitForFunction(() => /1 tétel visszajött/.test(document.querySelector('#bout').textContent)); const c = await cdb(a); assert.equal(c.items.length, 1); assert.ok(c.files[c.items[0].receipt_path]);
}, { cloud: true });
t('fiók: lejárt csomaggal törölni lehet', async a => { await begin(a); await add(a, 'Óra'); await a.closed(); await a.p.evaluate(() => FAKE.plan = null); await a.p.click('nav a[href="#fiok"]'); await a.p.click('nav a[href="#naplo"]'); await a.p.click('.row'); await a.p.click('#del'); await a.closed(); assert.ok((await cdb(a)).items[0].deleted_at); }, { cloud: true });
t('fiók: kapcsolat nélkül magyarázat', async a => { await a.ctx.addInitScript(() => Object.defineProperty(navigator, 'onLine', { get: () => false })); await a.open(); await a.p.waitForSelector('text=Nincs kapcsolat'); await a.shot('12-offline'); }, { cloud: true });
t('fiók: hallgató szerver esetén 10 másodperc után üzenet', async a => { await a.ctx.route('**/vendor/supabase.js', () => {}); await a.p.goto(URL0 + 'app/', { waitUntil: 'commit' }); await a.p.waitForSelector('text=Betöltés'); await a.p.waitForTimeout(300); await a.ctx.clock.fastForward(11000); await a.p.waitForSelector('text=Lassan válaszol'); }, { cloud: true });
await Promise.all(Array.from({ length: 4 }, async () => { for (let x; (x = queue.shift());) await run(...x); }));
await br.close(); srv.close(); console.log(bad ? `${bad} hiba` : 'Felülettesztek rendben.'); process.exit(bad ? 1 : 0);
