// Az app próbája futó Android-emulátoron, a rendszer saját mentő-, fájlválasztó-, kamera- és nyomtatóablakaival.
// Használat: node telefon.test.mjs <debug.apk> [<ugyanazzal a kulccsal aláírt release.apk>]; kell hozzá: npm install --no-save playwright@1.63.0
import { execFileSync } from 'node:child_process'; import { mkdirSync, writeFileSync } from 'node:fs'; import assert from 'node:assert/strict';
import { _android } from 'playwright';
const [APK, RELEASE] = process.argv.slice(2), PKG = 'hu.eladasinaplo.app', KEY = 'eladasi-naplo-v1'; mkdirSync('kepek', { recursive: true });
const raw = (...a) => execFileSync('adb', a, { maxBuffer: 1e8, timeout: 60000 }), sh = c => raw('shell', c).toString().replace(/\r/g, ''), wait = ms => new Promise(ok => setTimeout(ok, ms));
const shot = n => writeFileSync(`kepek/${n}.png`, raw('exec-out', 'screencap', '-p'));
async function until(f, what, ms = 25000) { const end = Date.now() + ms; let last; while (Date.now() < end) { try { const r = await f(); if (r) return r; } catch (e) { last = e; } await wait(400); } throw Error(`Nem jött el: ${what}${last ? ` (${last.message.split('\n')[0]})` : ''}`); }
const nodes = () => { sh('uiautomator dump /sdcard/ui.xml'); return [...sh('cat /sdcard/ui.xml').matchAll(/<node [^>]*>/g)].map(m => Object.fromEntries([...m[0].matchAll(/([\w-]+)="([^"]*)"/g)].map(x => [x[1], x[2]]))); };
const find = re => nodes().find(n => re.test(n.text) || re.test(n['content-desc']) || re.test(n['resource-id']));
const tap = async (re, ms) => { const n = await until(() => find(re), `gomb ${re}`, ms), [a, b, c, d] = n.bounds.match(/\d+/g).map(Number); sh(`input tap ${(a + c) >> 1} ${(b + d) >> 1}`); await wait(700); };
const back = async () => { sh('input keyevent 4'); await wait(900); };
const front = () => sh('dumpsys activity activities').match(/(?:topResumedActivity|mResumedActivity|ResumedActivity)[^\n]*? ([\w.]+)\/[\w.]+/)?.[1];
const ours = () => until(() => front() === PKG, 'az app előtérben');
const away = () => until(() => front() !== PKG, 'rendszerablak előtérben');
const start = () => sh(`am start -W -n ${PKG}/.MainActivity`);

const [device] = await _android.devices(); device.setDefaultTimeout(30000); let p;
// Újraindítás után a régi folyamat ablaka még egy ideig látszik, ezért a folyamat száma alapján választunk.
const attach = async () => { const w = await until(() => { const pid = +sh(`pidof ${PKG}`); return device.webViews().find(x => x.pid() === pid); }, 'az app webnézete'); p = await w.page(); p.setDefaultTimeout(15000); await p.emulateMedia({ colorScheme: null }); };
// Nyitva maradt űrlap ne buktassa el a következő próbát.
const fresh = async h => { await p.evaluate(() => { document.querySelector('#toss')?.click(); }); await closed(); await go(h); };
const db = () => p.evaluate(k => JSON.parse(localStorage.getItem(k)) ?? {}, KEY), toast = re => until(async () => re.test(await p.locator('#toast').innerText()), `üzenet ${re}`);
const go = h => p.click(`nav a[href="#${h}"]`), closed = () => p.waitForFunction(() => !document.querySelector('#dlg').open);
let bad = 0;
async function t(name, f) { try { await f(); console.log('ok  ', name); } catch (e) { bad++; console.log('HIBA', name, '\n', e.message.slice(0, 900)); try { shot('hiba-' + bad); console.log('  előtérben:', front(), '| látszik:', nodes().map(n => n.text || n['content-desc']).filter(Boolean).slice(0, 25).join(' | ')); for (let n = 0; n < 4 && front() !== PKG; n++) await back(); start(); } catch {} } }

sh('settings put system screen_off_timeout 1800000'); raw('install', '-r', APK); sh(`pm clear ${PKG}`);
sh('cmd connectivity airplane-mode enable');
start(); await attach();
await t('repülő módban, kapcsolat nélkül elindul', async () => { await p.waitForSelector('text=Miért adsz el?'); assert.equal(new URL(p.url()).hostname, 'localhost'); await wait(1500); shot('01-indulas'); });
await t('első eladás rögzítése, újraindítás után is megvan', async () => {
  await p.click('[data-k=biz]'); await p.click('[data-do=first]'); await p.fill('#i-name', 'Kabát'); await p.fill('#i-sell', '9 900'); await p.fill('#i-buy', '4 500'); shot('02-urlap'); await p.click('#save'); await closed(); shot('03-naplo');
  await wait(3000); sh(`am force-stop ${PKG}`); start(); await attach(); await p.waitForSelector('text=Kabát');
});
await t('Vissza gomb: félkész űrlapnál kérdez, lapról a Naplóra, onnan a háttérbe', async () => {
  await p.click('#new'); await p.fill('#i-name', 'Félkész'); sh('input keyevent 111'); await wait(500);
  if (!await p.locator('#ask').isVisible()) { await back(); if (!await p.locator('#ask').isVisible()) await back(); }
  assert.ok(await p.locator('#ask').isVisible(), 'nem kérdezett rá'); await p.click('#toss'); await closed();
  await go('fiok'); await back(); assert.equal(await p.evaluate(() => location.hash), '#naplo'); assert.equal(front(), PKG);
  await back(); await away(); start(); await ours(); await p.waitForSelector('text=Kabát');
});
await t('jogi oldalról a Vissza gomb visszahoz', async () => { await go('fiok'); await p.click('a[href="../aszf.html"]'); await p.waitForURL('**/aszf.html'); shot('04-aszf'); await back(); await p.waitForURL('**/app/index.html*'); await p.waitForSelector('#nav a'); });
let file;
await t('biztonsági mentés a Letöltések mappába', async () => {
  await go('fiok'); await p.click('[data-do=backup]'); await away(); await until(() => find(/^save$/i), 'Mentés gomb'); shot('05-mentes-helye'); await tap(/^save$/i); await ours(); await toast(/A fájl elmentve/); shot('06-mentve');
  file = sh('ls /sdcard/Download').split('\n').find(x => /^eladasi-naplo-mentes-.*\.json$/.test(x)); assert.ok(file, 'nincs fájl: ' + sh('ls -la /sdcard/Download'));
  const d = JSON.parse(sh(`cat /sdcard/Download/${file}`)); assert.equal(d.items[0].name, 'Kabát'); assert.ok(await p.evaluate(() => localStorage.getItem('en-mentes')));
});
await t('megszakított mentés nem számít mentésnek', async () => {
  await p.evaluate(() => localStorage.removeItem('en-mentes')); await p.click('[data-do=backup]'); await away(); await until(() => find(/^save$/i), 'Mentés gomb'); for (let n = 0; n < 3 && front() !== PKG; n++) await back(); await ours(); await toast(/nem lett elmentve/); assert.equal(await p.evaluate(() => localStorage.getItem('en-mentes')), null);
});
await t('Excel mentése', async () => {
  await go('ev'); shot('07-eves'); await p.click('[data-do=xlsx]'); await away(); await tap(/^save$/i); await ours(); await toast(/A fájl elmentve/); const x = sh('ls /sdcard/Download').split('\n').find(n => /\.xlsx$/.test(n)); assert.ok(x);
  raw('pull', `/sdcard/Download/${x}`, 'kepek/proba.xlsx'); assert.match(execFileSync('unzip', ['-p', 'kepek/proba.xlsx', 'xl/worksheets/sheet1.xml']).toString(), /Kabát/);
});
await t('nyomtatás: megnyílik a rendszer nyomtatóablaka', async () => { await p.click('[data-do=print]'); await until(() => /printspooler/.test(front()), 'nyomtatóablak'); await wait(5000); shot('08-nyomtatas'); for (let n = 0; n < 3 && front() !== PKG; n++) await back(); await ours(); });
await t('minden adat törlése, majd visszatöltés a mentésből', async () => {
  await go('fiok'); await p.click('[data-do=wipe]'); await p.click('[data-do=wipe]'); await p.click('[data-k=own]'); await go('fiok'); assert.equal((await db()).items?.length ?? 0, 0);
  await p.click('[data-do=restore]'); await away(); await wait(1500); shot('09-fajlvalaszto');
  if (!find(/^eladasi-naplo-mentes/)) { await tap(/Show roots/i); await tap(/^Downloads$/); }
  await tap(/^eladasi-naplo-mentes/); await ours(); await until(async () => (await db()).items?.[0]?.name === 'Kabát', 'visszatöltött tétel'); assert.match(await p.innerText('#bout'), /1 tétel visszajött/); shot('10-visszatoltve');
});
await t('fényképezés a kamerával, a kép a tételhez kerül', async () => {
  await fresh('naplo'); await p.click('#new'); await p.fill('#i-name', 'Fotós'); await p.fill('#i-sell', '1000'); await p.click('#more summary'); await p.locator('[data-do=camera]').scrollIntoViewIfNeeded(); shot('11-foto-gomb'); await p.click('[data-do=camera]'); await away();
  await until(async () => { if (find(/shutter/i)) return true; const n = find(/^(next|allow|while using the app|ok|got it|no thanks|deny)$/i); if (n) await tap(/^(next|allow|while using the app|ok|got it|no thanks|deny)$/i); return false; }, 'exponáló gomb', 45000); shot('12-kamera');
  await tap(/shutter/i); await tap(/done|confirm|retake_ok|^ok$/i, 30000); await ours(); await p.waitForSelector('#shot img'); await wait(800); shot('13-kep'); await p.click('#save'); await closed();
  assert.match((await db()).items.find(i => i.name === 'Fotós').receipt_path, /^data:image\/jpeg/);
});
await t('kép választása a galériából', async () => {
  raw('push', 'www/app/icon-512.png', '/sdcard/Pictures/bizonylat.png'); sh('content call --uri content://media --method scan_file --arg /sdcard/Pictures/bizonylat.png || am broadcast -a android.intent.action.MEDIA_SCANNER_SCAN_FILE -d file:///sdcard/Pictures/bizonylat.png');
  await fresh('naplo'); await p.click('#new'); await p.fill('#i-name', 'Galéria'); await p.fill('#i-sell', '1000'); await p.click('#more summary');
  const b = await p.locator('#i-photo').evaluate(e => { e.scrollIntoView({ block: 'center' }); const r = e.getBoundingClientRect(); return { x: r.x + 60, y: r.y + r.height / 2, d: devicePixelRatio }; }); const top = +(nodes().find(n => n.class === 'android.webkit.WebView')?.bounds.match(/\d+/g)[1] ?? 0);
  sh(`input tap ${Math.round(b.x * b.d)} ${Math.round(b.y * b.d + top)}`); await away(); await wait(2500); shot('14-galeria');
  await tap(/^bizonylat\.png|^Photo taken|^Media taken|icon_thumb|image_view|thumbnail/i); if (front() !== PKG) { const ok = find(/^(done|add.*|select|open)$/i); if (ok) await tap(/^(done|add.*|select|open)$/i); }
  await ours(); await p.waitForSelector('#shot img'); console.log('MERES', await p.evaluate(async () => {
    const f = document.querySelector('#i-photo').files[0], out = { type: f.type, size: f.size, name: f.name, mod: f.lastModified }, tr = async (k, g) => { try { const r = await g(); out[k] = r?.width ?? r?.byteLength ?? r?.length ?? 'ok'; } catch (e) { out[k] = e.name + ': ' + e.message; } };
    await tr('bitmap', () => createImageBitmap(f)); await tr('buffer', () => f.arrayBuffer()); await tr('slice', () => f.slice(0, f.size).arrayBuffer()); await tr('fetch', async () => (await fetch(URL.createObjectURL(f))).arrayBuffer());
    await tr('img', async () => { const i = new Image(); i.src = URL.createObjectURL(f); await i.decode(); return i; });
    await tr('memBitmap', async () => createImageBitmap(new Blob([await f.arrayBuffer()], { type: f.type }))); await tr('fetchBitmap', async () => createImageBitmap(await (await fetch(URL.createObjectURL(f))).blob())); return JSON.stringify(out); })); await p.click('#save'); await closed(); assert.match((await db()).items.find(i => i.name === 'Galéria').receipt_path, /^data:image\/jpeg/);
});
await t('sötét mód: a rendszersávok és az app színe egyezik', async () => { await fresh('naplo'); sh('cmd uimode night yes'); await wait(1500); shot('15-sotet'); assert.equal(await p.evaluate(() => matchMedia('(prefers-color-scheme: dark)').matches), true); sh('cmd uimode night no'); await wait(1000); });
if (RELEASE) await t('frissítés a kiadási változatra: elindul, az adatok megmaradnak', async () => { await wait(3000); raw('install', '-r', RELEASE); start(); await until(() => find(/Kabát/), 'korábbi tétel a frissített appban'); shot('16-kiadas'); assert.doesNotMatch(sh(`dumpsys package ${PKG}`), /flags=\[[^\]]*DEBUGGABLE/); });
sh('cmd connectivity airplane-mode disable'); await device.close(); console.log(bad ? `${bad} hiba` : 'A telefonos próba rendben.'); process.exit(bad ? 1 : 0);
