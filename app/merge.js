// Biztonsági mentés ellenőrzése és összefésülése a meglévő naplóval.
const money = (n, need) => Number.isInteger(n) ? n >= 0 && n <= 1e8 : !need && n == null;
const date = (d, need) => typeof d === 'string' && d ? /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(d) : !need;
const text = (s, max) => s == null || (typeof s === 'string' && s.length <= max);
const good = i => i && typeof i.id === 'string' && typeof i.name === 'string' && i.name && i.name.length <= 120 && ['sold', 'stock'].includes(i.status)
  && money(i.buy_price, true) && money(i.costs, true) && typeof i.created_at === 'string' && text(i.updated_at, 40) && text(i.note, 500) && text(i.platform, 40) && date(i.buy_date)
  && money(i.sell_price, i.status === 'sold') && date(i.sell_date, i.status === 'sold') && (!i.receipt_path || /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]*$/.test(i.receipt_path));

export function parseBackup(t) {
  let d; try { d = JSON.parse(t); } catch {}
  if (d?.app !== 'eladasi-naplo' || !Array.isArray(d.items) || !d.items.every(good)) throw Error('Ez nem az Eladási napló mentése, ezért nem töltöttük be.');
  return { ...d, items: [...new Map(d.items.map(i => [i.id, i])).values()] };
}
const time = i => Date.parse(i.updated_at ?? i.created_at) || 0;
// gone: { id: törlés ideje }. Az újabb változat marad meg, és amit a mentés után töröltek, az nem jön vissza.
export function mergeBackup(have, incoming, gone = {}) {
  const old = new Map(have.map(i => [i.id, i])), add = [], update = []; let newer = 0, deleted = 0;
  for (const i of incoming) {
    const h = old.get(i.id);
    if (h) { if (time(i) > time(h)) update.push(i); else if (time(i) < time(h)) newer++; }
    else if (gone[i.id] && Date.parse(gone[i.id]) >= time(i)) deleted++;
    else add.push(i);
  }
  return { add, update, newer, deleted };
}
