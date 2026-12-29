import { RULES, profit, income, summary } from './tax.js';
import { LocalStore, CloudStore } from './store.js';
import { xlsx } from './xlsx.js';

const CFG = window.CFG, $ = s => document.querySelector(s), view = $('#view'), dlg = $('#dlg');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nb = n => (n < 0 ? '−' : '') + String(Math.abs(Math.round(n))).replace(/\B(?=(\d{3})+$)/g, '\u00a0');
const ft = n => nb(n) + '\u00a0Ft', plus = n => (n > 0 ? '+' : '') + ft(n);
const MON = ['január', 'február', 'március', 'április', 'május', 'június', 'július', 'augusztus', 'szeptember', 'október', 'november', 'december'];
const PLATFORMS = ['Vinted', 'Jófogás', 'Facebook Marketplace', 'eBay', 'Chrono24', 'Személyesen', 'Egyéb'];
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const day = s => s ? s.replaceAll('-', '.\u00a0') + '.' : '';
const PLAN = { month: ['Magánszemély, havi', '990 Ft', 'havonta'], year: ['Magánszemély, éves', '9 900 Ft', 'évente'], biz: ['Vállalkozás', '2 990 Ft', 'havonta'] };
const pref = (k, v) => { try { return v === undefined ? localStorage.getItem('en-' + k) : v === null ? localStorage.removeItem('en-' + k) : localStorage.setItem('en-' + k, v); } catch { return null; } };

let sb, store, meta, items = [], year = +today().slice(0, 4), find = '', shop = '', opener;
const params = new URLSearchParams(location.search);

let tt; function toast(m) { $('#toast').textContent = m; clearTimeout(tt); tt = setTimeout(() => $('#toast').textContent = '', 5000); }
function fail(e) {
  console.error(e);
  const m = String(e?.message ?? e);
  toast(/fetch|network/i.test(m) ? 'Nincs kapcsolat. Próbáld újra, ha van internet.' : /row-level|permission|PGRST116/.test(m + e?.code) ? 'Ehhez élő előfizetés kell.' : /[áéíóöőúüű]/i.test(m) ? m : 'Ez most nem sikerült. Próbáld újra.');
}
const busy = async (btn, f) => { if (btn.disabled) return; btn.disabled = true; try { await f(); } catch (e) { fail(e); } finally { btn.disabled = false; } };

/* ---------- keret ---------- */
const TABS = [['naplo', 'Napló'], ['keszlet', 'Készlet'], ['ev', 'Éves'], ['fiok', 'Fiók']];
const tab = () => TABS.some(t => t[0] === location.hash.slice(1)) ? location.hash.slice(1) : 'naplo';
function frame() {
  $('#top').innerHTML = `<div><b>${esc(meta.name)}</b>${meta.plan ? '<button class="go" id="new">Új tétel</button>' : '<a class="btn" href="#fiok">Előfizetés</a>'}</div>`;
  $('#new')?.addEventListener('click', () => edit({ status: tab() === 'keszlet' ? 'stock' : 'sold' }));
  $('#nav').hidden = false;
  $('#nav').innerHTML = TABS.map(([h, t]) => `<a href="#${h}"${h === tab() ? ' aria-current="page"' : ''}>${t}</a>`).join('');
}
function render() { if (!store) return; frame(); ({ naplo, keszlet, ev, fiok })[tab()](); }
addEventListener('hashchange', () => { if (store) { render(); scrollTo(0, 0); view.focus({ preventScroll: true }); } });
async function load() { [meta, items] = await Promise.all([store.meta(), store.list()]); render(); }

const banner = () => {
  if (store.local) return `<div class="warn noprint"><strong>Kipróbálás</strong><p>Az adataid csak ezen a készüléken vannak. ${CFG.live ? 'Fiókkal bárhonnan eléred őket.' : 'A böngésző adatainak törlésével elvesznek.'}</p>${CFG.live ? '<button class="link" data-do="account">Fiók létrehozása</button>' : ''}</div>`;
  if (!meta.plan) return `<div class="warn noprint"><strong>${meta.role === 'member' ? 'A napló most csak olvasható' : meta.sub ? 'Az előfizetésed lejárt' : 'Lejárt a próbaidő'}</strong><p>Az adataidat látod és letöltheted, de újat rögzíteni csak előfizetéssel lehet.</p></div>`;
  const left = Math.ceil((new Date(meta.trialEnds) - Date.now()) / 864e5);
  return !meta.sub && left > 0 && left <= 5 ? `<div class="warn noprint"><strong>A próbaidőből ${left} nap van hátra</strong><a class="link" href="#fiok">Csomag választása</a></div>` : '';
};
const limits = s => {
  const top = s.platforms.filter(p => p.name !== 'Személyesen').sort((a, b) => b.count - a.count)[0], rich = s.platforms.find(p => p.name !== 'Személyesen');
  const one = (t, a, m, f, over, n) => `<div class="${over ? 'over' : ''}"><h3>${t}</h3><div class="bar"><i style="width:${Math.max(0, Math.min(100, a / m * 100))}%"></i></div><strong>${f(a)} / ${f(m)}</strong><p>${n}</p></div>`;
  const near = s.revenue > RULES.revenueLimit * .8;
  return `<div class="lims">${one('Adómentes bevétel', s.revenue, RULES.revenueLimit, ft, !s.free, s.free ? (near ? 'Közel vagy. ' : '') + `Még ${ft(RULES.revenueLimit - s.revenue)} fér bele.` : 'Átlépted, az eladásokat be kell vallani.')}
  ${one('Eladások egy platformon', top?.count ?? 0, RULES.salesLimit, n => nb(n) + '\u00a0db', (top?.count ?? 0) >= RULES.salesLimit, top ? `${esc(top.name)}. 30-tól jelent a platform.` : '30-tól jelent a platform.')}
  ${one('Bevétel egy platformon', rich?.revenue ?? 0, RULES.platformRevenue, ft, (rich?.revenue ?? 0) > RULES.platformRevenue, rich ? `${esc(rich.name)}. 2000 euró felett jelent a platform.` : '2000 euró felett jelent a platform.')}</div>`;
};
const itemRow = i => `<button class="row" data-edit="${esc(i.id)}"><strong>${esc(i.name)}</strong><strong>${plus(profit(i))}</strong><span>${esc(i.platform || 'Egyéb')}, ${day(i.sell_date)}${i.proof ? '' : ', nincs bizonylat'}</span><span>${ft(i.sell_price)}</span></button>`;
const years = () => [...new Set([+today().slice(0, 4), year, ...items.filter(i => i.sell_date).map(i => +i.sell_date.slice(0, 4))])].sort((a, b) => b - a);
const yearSel = () => `<select id="year" aria-label="Év" style="width:auto">${years().map(y => `<option${y === year ? ' selected' : ''}>${y}</option>`).join('')}</select>`;

/* ---------- nézetek ---------- */
function naplo() {
  const s = summary(items, year, meta.kind);
  if (!items.length) {
    view.innerHTML = banner() + `<div class="empty"><h1>Írd be az első eladásod</h1><p>Elég a neve, az ára és az, hogy hol adtad el. A többit később is pótolhatod.</p>${meta.plan ? '<button class="pri" data-do="first">Első eladás rögzítése</button>' : ''}${store.local ? '<button class="link" data-do="sample">Megnézem mintaadatokkal</button>' : ''}</div>`;
    return;
  }
  view.innerHTML = `${banner()}<div class="hero"><span>Haszon, ${year}</span><span class="num">${ft(s.profit)}</span><span>${s.count} eladás, ${ft(s.revenue)} bevétel</span></div>${limits(s)}
  <div class="tools"><input id="find" type="search" placeholder="Keresés" aria-label="Keresés név vagy megjegyzés alapján" value="${esc(find)}">${yearSel()}</div>
  <select id="shop" aria-label="Platform"><option value="">Minden platform</option>${s.platforms.map(p => `<option${p.name === shop ? ' selected' : ''}>${esc(p.name)}</option>`).join('')}</select><div id="list"></div>`;
  list(s.sold);
}
function list(sold) {
  const q = find.trim().toLocaleLowerCase('hu');
  const hit = sold.filter(i => (!shop || (i.platform || 'Egyéb') === shop) && (!q || (i.name + ' ' + i.note).toLocaleLowerCase('hu').includes(q))).sort((a, b) => b.sell_date.localeCompare(a.sell_date) || b.created_at.localeCompare(a.created_at));
  const by = Map.groupBy ? Map.groupBy(hit, i => i.sell_date.slice(0, 7)) : hit.reduce((m, i) => m.set(i.sell_date.slice(0, 7), [...(m.get(i.sell_date.slice(0, 7)) ?? []), i]), new Map());
  $('#list').innerHTML = hit.length ? [...by].map(([m, l]) => `<div class="month"><span>${MON[+m.slice(5) - 1]}</span><span>${plus(l.reduce((t, i) => t + profit(i), 0))}</span></div>${l.map(itemRow).join('')}`).join('') : `<p style="padding:22px 0">${q || shop ? 'Nincs ilyen eladás.' : `${year}-re még nincs rögzített eladásod.`}</p>`;
}
function keszlet() {
  const st = items.filter(i => i.status === 'stock'), v = st.reduce((t, i) => t + i.buy_price + i.costs, 0);
  view.innerHTML = banner() + (st.length ? `<div class="hero"><span>Készletben álló pénz</span><span class="num">${ft(v)}</span><span>${st.length} eladásra váró tétel</span></div><section>${st.map(i => `<div class="stock"><button class="row" data-edit="${esc(i.id)}"><strong>${esc(i.name)}</strong><strong>${ft(i.buy_price)}</strong><span>${i.buy_date ? 'Vetted: ' + day(i.buy_date) : 'Nincs vételi dátum'}</span><span></span></button>${meta.plan ? `<button data-sell="${esc(i.id)}">Eladtam</button>` : ''}</div>`).join('')}</section>`
    : `<div class="empty"><h1>Nincs eladásra váró tételed</h1><p>Ide azt írd, amit már megvettél vagy meghirdettél, de még nem kelt el. Eladáskor egy gombbal átkerül a naplóba.</p>${meta.plan ? '<button class="pri" data-do="stock">Tétel felvétele</button>' : ''}</div>`);
}
function ev() {
  const s = summary(items, year, meta.kind), biz = meta.kind === 'biz', max = Math.max(1, ...s.months.map(Math.abs));
  view.innerHTML = `${banner()}<div class="tools" style="align-items:center"><h1>Éves összesítő</h1><span class="noprint">${yearSel()}</span></div><p class="small" id="who"></p>
  <div class="hero" style="margin-top:14px">${biz ? `<span>Eredmény, ${year}</span><span class="num">${ft(s.profit)}</span><span>${s.free ? 'A bevételed a 600 000 forintos határ alatt van. Adószám és számla vagy nyugta így is kell.' : 'A bevételed átlépte a 600 000 forintot. Az adót a könyvelőd számolja ki, neki szól a letölthető tábla.'}</span>`
    : `<span>Becsült adó, ${year}</span><span class="num">${ft(s.tax)}</span><span>${s.free ? 'A bevételed legfeljebb 600 000 Ft, ezért nem kell bevallanod.' : s.tax ? `A bevallás és a befizetés határideje ${year + 1}. május 20.` : 'A jövedelmed legfeljebb 200 000 Ft, ezért adómentes.'}</span>`}</div>
  <div class="acts noprint"><button class="pri" data-do="xlsx">Excel letöltése</button><button data-do="print">Nyomtatás vagy PDF</button></div>
  <section><h2>Számok</h2><dl>${[['Bevétel', s.revenue], ['Vételár', s.buy], ['Posta és egyéb költség', s.costs], ['Haszon', s.profit], ...(biz ? [] : [['Adózás szerinti jövedelem', s.income], ['Ebből adóköteles', s.base]])].map(([k, v]) => `<div><dt>${k}</dt><dd>${ft(v)}</dd></div>`).join('')}</dl>
  ${!biz && s.unproven ? `<p class="small" style="margin-top:10px">${s.unproven} eladásnál nincs igazolás a vételárról. Ezeknél a bevétel 25 százaléka számít jövedelemnek.</p>` : ''}</section>
  <section class="noprint"><h2>Haszon havonta</h2><div class="months" role="img" aria-label="${s.months.map((m, i) => `${MON[i]}: ${ft(m)}`).join(', ')}">${s.months.map(m => `<div><i class="${m < 0 ? 'neg' : ''}" style="height:${Math.abs(m) / max * 100}%"></i></div>`).join('')}</div><div class="mlab" aria-hidden="true">${s.months.map((_, i) => `<span>${i + 1}</span>`).join('')}</div>${s.months.some(m => m < 0) ? '<p class="small">A sötét oszlop veszteséges hónap.</p>' : ''}</section>
  <section><h2>Platformok</h2><dl>${s.platforms.map(p => `<div><dt>${esc(p.name)}<br><span class="small">${p.count} eladás${p.reported ? ', a platform jelenti az adóhatóságnak' : ''}</span></dt><dd>${ft(p.revenue)}</dd></div>`).join('') || '<div><dt>Még nincs eladás</dt></div>'}</dl></section>
  <table class="ptable" style="margin-top:20px"><thead><tr><th>Eladva</th><th>Tétel</th><th>Platform</th><th>Bevétel</th><th>Vételár</th><th>Költség</th><th>Igazolás</th></tr></thead><tbody>${s.sold.slice().sort((a, b) => a.sell_date.localeCompare(b.sell_date)).map(i => `<tr><td>${i.sell_date}</td><td>${esc(i.name)}</td><td>${esc(i.platform)}</td><td>${ft(i.sell_price)}</td><td>${ft(i.buy_price)}</td><td>${ft(i.costs)}</td><td>${i.proof ? 'van' : 'nincs'}</td></tr>`).join('')}</tbody></table>
  <p class="small" style="margin-top:20px">${biz ? 'Tájékoztató kimutatás, nem adóbevallás.' : 'Becslés a 2026-os szabályok alapján, magánszemély alkalmi eladásaira. Nem adótanácsadás.'} A 2000 eurót 367 Ft-os árfolyammal vettük.</p>`;
  $('#who').textContent = `${meta.name}, ${year}`;
}
function fiok() {
  const own = meta.role === 'owner', s = meta.sub, live = s && ['active', 'trialing', 'past_due'].includes(s.status), saved = !store.local && LOCAL.read().items?.length;
  const until = d => day(new Date(d).toLocaleDateString('sv'));
  view.innerHTML = `${banner()}<h1>Fiók</h1>
  <section><h2>Napló</h2><form id="set"><div class="field"><label for="wname">A napló neve</label><input id="wname" maxlength="80" value="${esc(meta.name)}" ${own ? '' : 'disabled'}></div>
  <fieldset ${own ? '' : 'disabled'}><legend>Miért adsz el?</legend><label class="opt"><input type="radio" name="kind" value="own" ${meta.kind === 'own' ? 'checked' : ''}>A saját holmimtól válok meg, alkalmanként</label><label class="opt"><input type="radio" name="kind" value="biz" ${meta.kind === 'biz' ? 'checked' : ''}>Rendszeresen, haszonért adok el</label></fieldset>
  ${own ? '<div class="acts"><button class="pri">Mentés</button></div>' : ''}</form></section>
  ${store.local ? `<section><h2>Adatok</h2><p>${items.length} tétel van ezen a készüléken.</p><div class="acts"><button data-do="backup">Biztonsági mentés</button><button data-do="restore">Mentés visszatöltése</button><button class="bad" data-do="wipe">Minden adat törlése</button></div><input type="file" id="bfile" accept="application/json,.json" aria-label="Biztonsági mentés fájlja" hidden></section>` : `
  <section><h2>Előfizetés</h2>${live ? `<p>${PLAN[s.plan][0]}, ${PLAN[s.plan][1]} ${PLAN[s.plan][2]}.</p><p>${s.status === 'past_due' ? 'Az utolsó fizetés nem sikerült. Ellenőrizd a kártyádat.' : s.cancel_at_period_end ? `Lemondtad, ${until(s.current_period_end)} napjáig használhatod.` : `Következő fizetés: ${until(s.current_period_end)}`}</p>${own ? '<div class="acts"><button data-do="portal">Kártya, számlák, lemondás</button></div>' : ''}`
    : own ? `<p>${meta.plan ? `Az ingyenes próba ${until(meta.trialEnds)} napjáig tart. Utána csak akkor fizetsz, ha előfizetsz.` : 'Válassz csomagot a folytatáshoz.'}</p><form id="buy"><fieldset class="plans"><legend>Csomag</legend>${Object.entries(PLAN).map(([k, [n, p, t]]) => `<label><span class="opt"><input type="radio" name="plan" value="${k}" ${k === (meta.kind === 'biz' ? 'biz' : 'year') ? 'checked' : ''}><b>${n}</b></span><span class="num">${p}</span>${t}${k === 'biz' ? ', több felhasználóval' : ''}</label>`).join('')}</fieldset>
      <p class="small" style="margin-top:12px">Az előfizetés magától megújul, bármikor lemondhatod. 14 napon belül indoklás nélkül elállhatsz. <a href="../aszf.html" target="_blank">ÁSZF</a></p><div class="acts"><button class="go">Előfizetés fizetési kötelezettséggel</button></div></form>` : '<p>Az előfizetést a napló tulajdonosa kezeli.</p>'}</section>
  <section><h2>Felhasználók</h2><dl>${meta.members.map(m => `<div><dt>${esc(m.label || 'Tag')}${m.user_id === meta.me.id ? ' (te)' : ''}</dt><dd>${m.role === 'owner' ? 'tulajdonos' : own || m.user_id === meta.me.id ? `<button class="link" data-kick="${esc(m.user_id)}">${own ? 'Eltávolítás' : 'Kilépek'}</button>` : 'tag'}</dd></div>`).join('')}</dl>
    ${own ? meta.plan === 'biz' ? '<div class="acts"><button data-do="invite">Meghívó link készítése</button></div><p id="inv" class="small" style="margin-top:10px;overflow-wrap:anywhere"></p>' : '<p class="small" style="margin-top:10px">Több felhasználót a Vállalkozás csomaggal hívhatsz meg.</p>' : ''}</section>
  ${store.spaces?.length > 1 ? `<section><h2>Másik napló</h2><div class="acts"><button data-do="switch">Váltás a másik naplóra</button></div></section>` : ''}
  <section><h2>Belépés</h2><p style="overflow-wrap:anywhere">${esc(meta.me.email)}</p><div class="acts"><button data-do="logout">Kijelentkezés</button><button data-do="newpass">Új jelszó</button><button class="bad" data-do="delacc">Fiók törlése</button></div></section>`}
  ${saved ? `<section><h2>Helyi adatok</h2><p>${saved} tétel van ezen a készüléken a kipróbálásból.</p><div class="acts"><button data-do="import">Átmásolás a fiókomba</button></div></section>` : ''}
  <section class="small"><p><a href="../aszf.html">ÁSZF</a>, <a href="../adatkezeles.html">adatkezelés</a>, <a href="../elallas.html">elállás a szerződéstől</a></p></section>`;
}

/* ---------- űrlap ---------- */
const num = s => { s = s.replace(/[\s.\u00a0]/g, ''); return s === '' ? null : /^\d{1,9}$/.test(s) && +s <= 1e8 ? +s : NaN; };
function edit(it) {
  opener = document.activeElement;
  const f = (id, label, v, extra = '', hint = '') => `<div class="field"><label for="${id}">${label}</label>${hint ? `<span class="small" id="${id}-h">${hint}</span>` : ''}<input id="${id}" value="${esc(v ?? '')}" ${hint ? `aria-describedby="${id}-h"` : ''} ${extra}><div class="err" id="${id}-e" hidden></div></div>`;
  const money = 'inputmode="numeric" autocomplete="off"', ro = !meta.plan;
  const shops = [...new Set([...PLATFORMS, ...items.map(i => i.platform).filter(Boolean)])], last = it.platform ?? (it.id ? '' : pref('shop') ?? 'Vinted');
  dlg.innerHTML = `<form id="ef" novalidate><div class="dh"><h2 id="dlg-t">${it.id ? 'Tétel szerkesztése' : 'Új tétel'}</h2><button type="button" class="link" data-do="close">Bezárás</button></div>
  ${CFG.ai && !store.local && !ro && !it.id ? `<div class="empty" style="margin:12px 0;padding:16px"><label for="i-scan"><b>Kitöltés képről</b></label><span class="small" id="i-scan-h">Tölts fel egy bizonylatot vagy a rendelés képernyőképét. A képet az Anthropic dolgozza fel. Takard ki mások adatait.</span><input type="file" id="i-scan" accept="image/*" aria-describedby="i-scan-h"><p id="scanout" role="status"></p></div>` : ''}
  <fieldset ${ro ? 'disabled' : ''} style="margin:0"><fieldset class="opts"><legend>Állapot</legend><label class="opt"><input type="radio" name="st" value="sold" ${it.status === 'sold' ? 'checked' : ''}>Eladtam</label><label class="opt"><input type="radio" name="st" value="stock" ${it.status === 'stock' ? 'checked' : ''}>Még megvan</label></fieldset>
  ${f('i-name', 'Mi az?', it.name, 'maxlength="120" autocomplete="off"')}
  <div id="soldpart"><div class="pair">${f('i-sell', 'Eladási ár (Ft)', it.sell_price == null ? '' : nb(it.sell_price), money)}${f('i-sdate', 'Eladás napja', it.sell_date ?? today(), `type="date" max="${today()}"`)}</div>
  <div class="field"><label for="i-shop">Hol adtad el?</label><select id="i-shop"><option value="">Nincs megadva</option>${shops.map(p => `<option${p === last ? ' selected' : ''}>${esc(p)}</option>`).join('')}</select></div></div>
  <div class="pair">${f('i-buy', 'Vételár (Ft)', it.buy_price ? nb(it.buy_price) : '', money)}${f('i-bdate', 'Vétel napja', it.buy_date, `type="date" max="${today()}"`)}</div>
  ${f('i-cost', 'Posta és egyéb költség (Ft)', it.costs ? nb(it.costs) : '', money, 'Csak az, amit te fizettél.')}
  <label class="opt" style="margin-top:12px"><input type="checkbox" id="i-proof" ${it.proof ? 'checked' : ''}><span>Tudom igazolni, mennyiért vettem</span></label>
  <div class="field"><label for="i-photo">Bizonylat fényképe</label><input type="file" id="i-photo" accept="image/*"><div id="shot"></div></div>
  <div class="field"><label for="i-note">Megjegyzés</label><textarea id="i-note" rows="2" maxlength="500">${esc(it.note)}</textarea></div></fieldset>
  <p class="prev" id="prev"></p>${ro ? '' : `<div class="acts"><button class="go" id="save">Mentés</button>${it.id ? '<button type="button" class="bad" id="del">Törlés</button>' : ''}</div>`}</form>`;
  const g = id => $('#' + id), sold = () => dlg.querySelector('[name=st]:checked').value === 'sold';
  let drop = false;
  const shot = src => g('shot').innerHTML = src ? `<img class="shot" alt="A bizonylat fényképe" src="${esc(src)}">${ro ? '' : '<button type="button" class="link" id="noshot">Kép törlése</button>'}` : '';
  if (it.receipt_path) store.receipt(it.receipt_path).then(shot).catch(() => { g('shot').textContent = 'A képet most nem sikerült betölteni.'; });
  const calc = () => {
    g('soldpart').hidden = !sold();
    const [s, b, c] = ['i-sell', 'i-buy', 'i-cost'].map(k => num(g(k).value));
    g('prev').textContent = sold() && s != null && ![s, b, c].some(Number.isNaN) ? `Haszon: ${plus(s - (b ?? 0) - (c ?? 0))}` : '';
  };
  const bad = (id, m) => { g(id + '-e').hidden = !m; g(id + '-e').textContent = m ? 'Hiba: ' + m : ''; g(id).setAttribute('aria-invalid', !!m); const d = [g(id + '-h') && id + '-h', m && id + '-e'].filter(Boolean).join(' '); d ? g(id).setAttribute('aria-describedby', d) : g(id).removeAttribute('aria-describedby'); return !!m; };
  const check = id => {
    const v = g(id).value.trim();
    if (id === 'i-name') return bad(id, v ? '' : 'írd be, mi ez a tétel.');
    if (id === 'i-sell') return bad(id, !sold() ? '' : v === '' ? 'írd be, mennyiért adtad el.' : Number.isNaN(num(v)) ? 'egész forintot írj be, legfeljebb 100 000 000-t.' : '');
    if (id === 'i-sdate') return bad(id, !sold() || (v && v <= today()) ? '' : 'adj meg egy mai vagy korábbi napot.');
    if (id === 'i-bdate') return bad(id, v > today() ? 'ez a nap még nem volt meg.' : v && sold() && g('i-sdate').value && v > g('i-sdate').value ? 'a vétel nem lehet az eladás után.' : '');
    return bad(id, Number.isNaN(num(v)) ? 'egész forintot írj be, legfeljebb 100 000 000-t.' : '');
  };
  const ids = ['i-name', 'i-sell', 'i-sdate', 'i-buy', 'i-bdate', 'i-cost'];
  dlg.oninput = e => { calc(); if (e.target.getAttribute('aria-invalid') === 'true') check(e.target.id); };
  ids.forEach(id => g(id).addEventListener('blur', () => { if (g(id).value) { const n = num(g(id).value); if (/sell|buy|cost/.test(id) && n != null && !Number.isNaN(n)) g(id).value = nb(n); check(id); } }));
  g('i-photo').onchange = () => { const p = g('i-photo').files[0]; if (p) { drop = false; g('i-proof').checked = true; shot(URL.createObjectURL(p)); } };
  if (g('i-scan')) g('i-scan').onchange = async () => {
    const file = g('i-scan').files[0]; if (!file) return;
    const say = t => { if (g('scanout')) g('scanout').textContent = t; };
    g('i-scan').disabled = g('save').disabled = true; say('Olvassuk a képet…');
    try {
      const photo = await shrink(file), r = await store.scan(photo); if (!g('ef')) return;
      const put = (id, v) => { if (v != null && v !== '') g(id).value = v; }, buy = r.kind === 'purchase', huf = r.currency === 'HUF', dt = r.date && r.date <= today() ? r.date : null;
      dlg.querySelector(`[name=st][value=${buy ? 'stock' : 'sold'}]`).checked = true;
      put('i-name', r.name);
      if (huf) { put(buy ? 'i-buy' : 'i-sell', r.price == null ? null : nb(r.price)); if (buy) put('i-cost', r.shipping ? nb(r.shipping) : null); }
      put(buy ? 'i-bdate' : 'i-sdate', dt);
      if (!buy && [...g('i-shop').options].some(o => o.value === r.platform)) g('i-shop').value = r.platform;
      if (buy) { const d = new DataTransfer(); d.items.add(new File([photo], 'bizonylat.jpg', { type: 'image/jpeg' })); g('i-photo').files = d.files; g('i-photo').onchange(); }
      calc(); say(`Kitöltöttük, amit láttunk. Nézd át, mielőtt mentesz.${huf || r.price == null ? '' : ' Az ár nem forintban van, ezért azt kézzel írd be.'} Ebben a hónapban még ${r.left} kép van hátra.`);
    } catch (e) { console.error(e); say(/[áéíóöőúüű]/i.test(e.message) ? e.message : 'A képet most nem sikerült feldolgozni. Töltsd ki kézzel.'); }
    if (g('ef')) { g('i-scan').disabled = g('save').disabled = false; g('i-scan').value = ''; }
  };
  dlg.onclick = e => { if (e.target.id === 'noshot') { drop = true; g('i-photo').value = ''; shot(''); } };
  g('ef').onsubmit = e => {
    e.preventDefault();
    const wrong = ids.filter(check); if (wrong.length) return g(wrong[0]).focus();
    busy(g('save'), async () => {
      const file = g('i-photo').files[0], s = sold();
      const row = { ...it, name: g('i-name').value.trim(), status: s ? 'sold' : 'stock', platform: s ? g('i-shop').value : '', sell_price: s ? num(g('i-sell').value) : null, sell_date: s ? g('i-sdate').value : null,
        buy_price: num(g('i-buy').value) ?? 0, buy_date: g('i-bdate').value || null, costs: num(g('i-cost').value) ?? 0, proof: g('i-proof').checked, note: g('i-note').value.trim(), receipt_path: drop ? null : it.receipt_path ?? null };
      await store.save(row, file && await shrink(file));
      if (s && row.platform) pref('shop', row.platform);
      if (s) year = +row.sell_date.slice(0, 4);
      dlg.close(); await load(); toast('Elmentve.');
    });
  };
  if (g('del')) g('del').onclick = e => { const b = e.target; if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = 'Biztosan törlöm'; return; } busy(b, async () => { await store.remove(it); dlg.close(); await load(); toast('Törölve.'); }); };
  calc(); dlg.showModal(); if (!it.id) g('i-name').focus();
}
dlg.addEventListener('close', () => { dlg.innerHTML = ''; dlg.oninput = dlg.onclick = null; if (opener?.isConnected) opener.focus(); });
async function shrink(file) {
  let img; try { img = await createImageBitmap(file); } catch { throw Error('Ezt a képet nem tudjuk megnyitni. JPG vagy PNG képet válassz.'); }
  const k = Math.min(1, 1600 / Math.max(img.width, img.height)), c = Object.assign(document.createElement('canvas'), { width: Math.round(img.width * k), height: Math.round(img.height * k) });
  const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0, c.width, c.height);
  return new Promise(ok => c.toBlob(ok, 'image/jpeg', .78));
}

/* ---------- műveletek ---------- */
const save = (blob, name) => { const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: name }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); toast('A letöltés elindult.'); };
const sure = (b, f) => { if (b.dataset.sure) return busy(b, f); b.dataset.sure = 1; b.textContent = 'Biztosan? Nem vonható vissza'; };
const DO = {
  close: () => dlg.close(), first: () => edit({ status: 'sold' }), stock: () => edit({ status: 'stock' }), account: () => auth('up'), print: () => print(),
  sample: async () => {
    const y = today().slice(0, 4), S = [['Téli kabát', 'Vinted', 4500, 9900, 0, 1], ['Kávéfőző', 'Jófogás', 12000, 18500, 0, 1], ['Társasjáték', 'Facebook Marketplace', 3000, 5500, 0, 0], ['Futócipő', 'Vinted', 8000, 14900, 1200, 1]];
    for (const [k, [name, platform, buy_price, sell_price, costs, p]] of S.entries()) await store.save({ name, platform, buy_price, sell_price, costs, proof: !!p, status: 'sold', sell_date: `${y}-01-0${k + 1}`.slice(0, 10) > today() ? today() : `${y}-01-0${k + 1}`, note: 'Minta' });
    await store.save({ name: 'Bőrtáska', status: 'stock', buy_price: 6500, costs: 0, proof: true, note: 'Minta' });
    await load(); toast('Ezek minták. A Fiók lapon egyszerre törölheted őket.');
  },
  xlsx: () => {
    const s = summary(items, year, meta.kind), st = items.filter(i => i.status === 'stock');
    save(xlsx([
      { name: `Eladások ${year}`, widths: [12, 34, 22, 14, 14, 14, 14, 12, 12, 30], rows: [['Eladás napja', 'Tétel', 'Platform', 'Bevétel (Ft)', 'Vételár (Ft)', 'Költség (Ft)', 'Haszon (Ft)', 'Vétel napja', 'Igazolás', 'Megjegyzés'], ...s.sold.slice().sort((a, b) => a.sell_date.localeCompare(b.sell_date)).map(i => [i.sell_date, i.name, i.platform, i.sell_price, i.buy_price, i.costs, profit(i), i.buy_date, i.proof ? 'van' : 'nincs', i.note])] },
      { name: 'Összesítő', widths: [34, 18, 14], rows: [['Megnevezés', 'Összeg (Ft)', 'Darab'], ['Bevétel', s.revenue, s.count], ['Vételár', s.buy], ['Posta és egyéb költség', s.costs], ['Haszon', s.profit], ...(meta.kind === 'biz' ? [] : [['Adózás szerinti jövedelem', s.income], ['Adóköteles jövedelem', s.base], ['Becsült szja', s.tax]]), ...s.platforms.map(p => ['Platform: ' + p.name, p.revenue, p.count])] },
      { name: 'Készlet', widths: [34, 14, 14, 14, 30], rows: [['Tétel', 'Vételár (Ft)', 'Költség (Ft)', 'Vétel napja', 'Megjegyzés'], ...st.map(i => [i.name, i.buy_price, i.costs, i.buy_date, i.note])] },
    ]), `eladasi-naplo-${year}.xlsx`);
  },
  backup: () => save(new Blob([JSON.stringify({ app: 'eladasi-naplo', v: 1, ...store.read() })], { type: 'application/json' }), `eladasi-naplo-mentes-${today()}.json`),
  restore: () => $('#bfile').click(),
  wipe: b => sure(b, async () => { await store.clear(); await load(); toast('Minden helyi adat törölve.'); }),
  portal: b => busy(b, async () => { location.href = (await store.api('portal')).url; }),
  invite: b => busy(b, async () => { const u = new URL(location.pathname, location.origin); u.searchParams.set('meghivo', await store.invite()); $('#inv').textContent = `Küldd el ezt a linket. 7 napig él, és egy ember használhatja: ${u}`; try { await navigator.clipboard.writeText(u.href); toast('A link a vágólapra került.'); } catch {} }),
  switch: b => busy(b, async () => { const n = store.spaces.findIndex(x => x.workspace_id === store.ws); store.ws = store.spaces[(n + 1) % store.spaces.length].workspace_id; pref('ws', store.ws); await load(); }),
  logout: b => busy(b, async () => { await sb.auth.signOut(); location.replace(location.pathname); }),
  newpass: () => auth('new'),
  delacc: b => sure(b, async () => { await store.api('delete_account'); await sb.auth.signOut({ scope: 'local' }); location.replace(location.pathname); }),
  import: b => busy(b, async () => {
    const all = [...LOCAL.read().items].reverse();
    for (const i of all) { const { receipt_path, id, ...rest } = i; await store.save(rest, receipt_path?.startsWith('data:image/') ? await (await fetch(receipt_path)).blob() : null); await LOCAL.remove(i); }
    await load(); toast(`${all.length} tétel átkerült a fiókodba.`);
  }),
  auth: b => auth(b.dataset.m), local: () => { pref('local', 1); store = LOCAL; load().catch(fail); },
};
document.addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.do) DO[b.dataset.do](b);
  else if (b.dataset.edit) edit(items.find(i => i.id === b.dataset.edit));
  else if (b.dataset.sell) edit({ ...items.find(i => i.id === b.dataset.sell), status: 'sold', platform: pref('shop') ?? 'Vinted' });
  else if (b.dataset.kick) sure(b, async () => { const self = b.dataset.kick === meta.me.id; await store.removeMember(b.dataset.kick); if (self) { pref('ws', null); await store.open(); } await load(); });
});
view.addEventListener('input', e => { if (e.target.id === 'find') { find = e.target.value; list(summary(items, year, meta.kind).sold); } });
view.addEventListener('change', e => {
  if (e.target.id === 'year') { year = +e.target.value; shop = ''; render(); $('#year').focus(); }
  if (e.target.id === 'shop') { shop = e.target.value; list(summary(items, year, meta.kind).sold); }
  if (e.target.id === 'bfile') e.target.files[0]?.text().then(async t => {
    let d; try { d = JSON.parse(t); } catch {}
    const ok = d?.app === 'eladasi-naplo' && Array.isArray(d.items) && d.items.every(i => typeof i.id === 'string' && typeof i.name === 'string' && ['sold', 'stock'].includes(i.status) && Number.isInteger(i.buy_price) && Number.isInteger(i.costs) && typeof i.created_at === 'string' && (i.status === 'stock' || (Number.isInteger(i.sell_price) && /^\d{4}-\d\d-\d\d$/.test(i.sell_date))) && (!i.receipt_path || /^data:image\/(jpeg|png|webp);base64,/.test(i.receipt_path)));
    if (!ok) throw Error('Ez nem az Eladási napló mentése, ezért nem töltöttük be.');
    const have = store.read(), ids = new Set(d.items.map(i => i.id));
    store.write({ name: have.name ?? d.name, kind: have.kind ?? (d.kind === 'biz' ? 'biz' : 'own'), items: [...d.items.map(i => ({ note: '', platform: '', ...i })), ...(have.items ?? []).filter(i => !ids.has(i.id))] });
    await load(); toast('A mentés betöltve.');
  }).catch(fail);
});
view.addEventListener('submit', e => {
  e.preventDefault(); const btn = e.submitter ?? e.target.querySelector('button:not([type=button])');
  if (e.target.id === 'set') busy(btn, async () => { await store.setMeta({ name: $('#wname').value.trim() || 'Saját napló', kind: e.target.kind.value }); await load(); toast('Elmentve.'); });
  if (e.target.id === 'buy') busy(btn, async () => { location.href = (await store.api('checkout', { plan: e.target.plan.value })).url; });
  if (e.target.id === 'auth') busy(btn, () => submitAuth(e.target.dataset.m));
});

/* ---------- belépés ---------- */
function auth(m) {
  const T = { in: ['Belépés', 'Belépek'], up: ['Fiók létrehozása', 'Fiók létrehozása'], lost: ['Elfelejtett jelszó', 'Levelet kérek'], new: ['Új jelszó beállítása', 'Jelszó mentése'] }[m];
  if (dlg.open) dlg.close(); $('#nav').hidden = true; $('#top').innerHTML = '<div><b>Eladási napló</b><a href="../">Kezdőlap</a></div>';
  view.innerHTML = `<div class="auth"><h1>${T[0]}</h1>${m === 'up' ? '<p style="margin-top:8px">14 napig minden funkció ingyenes. Bankkártya nem kell hozzá.</p>' : ''}${params.get('meghivo') ? '<p class="warn" style="margin-top:14px">Meghívót kaptál egy közös naplóba. Lépj be, vagy hozz létre fiókot az elfogadásához.</p>' : ''}
  <form id="auth" data-m="${m}">${m !== 'new' ? '<div class="field"><label for="mail">E-mail-cím</label><input id="mail" type="email" autocomplete="email" autocapitalize="none" spellcheck="false" required></div>' : ''}
  ${m !== 'lost' ? `<div class="field"><label for="pass">Jelszó</label>${m !== 'in' ? '<span class="small" id="pass-h">Legalább 10 karakter.</span>' : ''}<input id="pass" type="password" ${m !== 'in' ? 'minlength="10" aria-describedby="pass-h"' : ''} autocomplete="${m === 'in' ? 'current-password' : 'new-password'}" required></div>` : ''}
  ${m === 'up' ? '<label class="opt" style="margin-top:14px"><input type="checkbox" id="terms" required><span>Elfogadom az <a href="../aszf.html" target="_blank">ÁSZF-et</a>, és elolvastam az <a href="../adatkezeles.html" target="_blank">adatkezelési tájékoztatót</a>.</span></label>' : ''}
  <p class="err" id="aerr" role="alert"></p><div class="acts"><button class="pri">${T[1]}</button></div></form>
  <div style="margin-top:14px;display:grid;justify-items:start">${m === 'in' ? '<button class="link" data-do="auth" data-m="up">Még nincs fiókom</button><button class="link" data-do="auth" data-m="lost">Elfelejtettem a jelszavam</button>' : m === 'new' ? '' : '<button class="link" data-do="auth" data-m="in">Már van fiókom</button>'}${m === 'new' ? '' : '<button class="link" data-do="local">Kipróbálom fiók nélkül</button>'}</div></div>`;
}
async function submitAuth(m) {
  const here = location.origin + location.pathname, inv = params.get('meghivo'), back = here + (inv ? '?meghivo=' + encodeURIComponent(inv) : '');
  const email = $('#mail')?.value.trim(), password = $('#pass')?.value, done = t => view.querySelector('.auth').innerHTML = `<h1>Nézd meg a leveleidet</h1><p style="margin-top:12px">${t}</p>`;
  $('#aerr').textContent = '';
  const { data, error } = m === 'in' ? await sb.auth.signInWithPassword({ email, password }) : m === 'up' ? await sb.auth.signUp({ email, password, options: { emailRedirectTo: back } })
    : m === 'lost' ? await sb.auth.resetPasswordForEmail(email, { redirectTo: here + '?jelszo=1' }) : await sb.auth.updateUser({ password });
  if (error) {
    const t = { invalid_credentials: 'Hibás e-mail-cím vagy jelszó.', email_not_confirmed: 'Előbb erősítsd meg az e-mail-címedet a levélben kapott linkkel.', weak_password: 'Ez a jelszó túl gyenge. Válassz hosszabbat.', same_password: 'Az új jelszó nem lehet a régi.', over_email_send_rate_limit: 'Túl sok kérés érkezett. Várj pár percet.', over_request_rate_limit: 'Túl sok kérés érkezett. Várj pár percet.' }[error.code];
    if (!t) console.error(error); $('#aerr').textContent = t ?? 'Ez most nem sikerült. Próbáld újra később.'; return;
  }
  if (m === 'lost') return done('Ha van fiók ezzel a címmel, elküldtük a jelszócsere linkjét.');
  if (m === 'up' && !data.session) return done('Kattints a levélben kapott linkre, és már használhatod is a naplót.');
  if (m === 'new') { history.replaceState(null, '', location.pathname); params.delete('jelszo'); toast('Az új jelszó él.'); }
  await enter((await sb.auth.getUser()).data.user);
}
async function enter(user) {
  store = new CloudStore(sb, user); pref('local', null);
  let ws = pref('ws'); const inv = params.get('meghivo');
  if (inv) { try { ws = await store.accept(inv, user.email); pref('ws', ws); toast('Csatlakoztál a közös naplóhoz.'); } catch { toast('Ez a meghívó lejárt, vagy már felhasználták.'); } params.delete('meghivo'); }
  await store.open(ws);
  if (params.get('fizetes') === 'kesz') { toast('Köszönjük! Az előfizetés egy percen belül megjelenik.'); setTimeout(() => load().catch(fail), 8000); }
  history.replaceState(null, '', location.pathname + location.hash);
  await load();
}

/* ---------- indulás ---------- */
const LOCAL = new LocalStore();
async function start() {
  if (!CFG.live) { store = LOCAL; return load(); }
  await new Promise((ok, no) => document.head.append(Object.assign(document.createElement('script'), { src: '../vendor/supabase.js', onload: ok, onerror: no })));
  sb = window.supabase.createClient(CFG.url, CFG.key, { auth: { flowType: 'pkce' } });
  const { data: { session } } = await sb.auth.getSession();
  if (session && params.get('jelszo')) return auth('new');
  if (session) return enter(session.user);
  if (pref('local') || params.get('proba')) { store = LOCAL; return load(); }
  auth(params.get('meghivo') ? 'up' : 'in');
}
start().catch(e => { fail(e); view.innerHTML = '<div class="empty"><h1>Nem sikerült betölteni</h1><p>Ellenőrizd a netkapcsolatot.</p><button class="pri" onclick="location.reload()">Újratöltés</button></div>'; });
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
