// Évhez kötött adószabályok és az egyetlen közös számítás. Az app és a nyitóoldali kalkulátor is ezt használja.
// Új év csak hivatalos (NAV vagy jogszabályi) forrás ellenőrzése után kerülhet be. Amelyik év hiányzik, arra nem mutatunk határt és adót.
export const RULES = {
  2026: {
    revenueLimit: 600000, incomeFree: 200000, rate: 0.15, salesLimit: 30, eurLimit: 2000, eurRate: 367, platformRevenue: 734000,
    due: '2027. május 20.', checked: '2026-12-30',
    sources: ['https://nav.gov.hu/Elethelyzetek-adozasa/vagyonugyek/A-megunt-holmik-eladasa', 'https://nav.gov.hu/ugyfeliranytu/nezzen-utana/tudjon_rola/Hasznaltcikk_ertekesitese_maganszemelykent'],
  },
};
export const rulesFor = year => RULES[year] ?? null;

export const profit = i => i.sell_price - i.buy_price - i.costs;

// A jövedelem alsó és felső határa. Két szabály nincs hivatalos forrással igazolva: beszámít-e a veszteséges eladás a többibe,
// és mennyi a jövedelem, ha a vételár nem igazolható. Ezért mindkettőnél a lehetséges legkisebb és legnagyobb értékkel számolunk.
export function incomeRange(sold) {
  let net = 0, gains = 0, unproven = 0;
  for (const i of sold) if (i.proof) { net += profit(i); gains += Math.max(0, profit(i)); } else unproven += i.sell_price;
  return { low: Math.max(0, net), high: gains + unproven };
}
// Összeget csak akkor ad, ha az a nyitott szabályoktól függetlenül ugyanannyi. Különben tax: null, és a why mondja meg, miért.
export function estimate({ year, kind, revenue, low, high, unproven = false }) {
  const r = rulesFor(year), no = (why, free = null) => ({ rules: r, free, income: null, base: null, tax: null, why });
  if (!r) return no('year');
  const free = revenue <= r.revenueLimit;
  if (kind !== 'own') return no(kind === 'biz' ? 'biz' : 'kind', free);
  const base = n => Math.max(0, n - r.incomeFree), tax = n => Math.round(base(n) * r.rate), same = low === high;
  if (free) return { rules: r, free, income: same ? low : null, base: 0, tax: 0, why: '' };
  if (tax(low) !== tax(high)) return no(unproven ? 'proof' : 'loss', false);
  return { rules: r, free, income: same ? low : null, base: same ? base(low) : tax(high) ? null : 0, tax: tax(high), why: '' };
}

export function summary(items, year, kind) {
  const sold = items.filter(i => i.status === 'sold' && i.sell_date?.startsWith(String(year)));
  const sum = f => sold.reduce((t, i) => t + f(i), 0), revenue = sum(i => i.sell_price), unproven = sold.filter(i => !i.proof).length;
  const est = estimate({ year, kind, revenue, ...incomeRange(sold), unproven: unproven > 0 }), r = est.rules, map = {};
  for (const i of sold) {
    const p = map[i.platform || 'Egyéb'] ??= { name: i.platform || 'Egyéb', count: 0, revenue: 0, profit: 0 };
    p.count++; p.revenue += i.sell_price; p.profit += profit(i);
  }
  const platforms = Object.values(map).sort((a, b) => b.revenue - a.revenue)
    .map(p => ({ ...p, reported: !!r && p.name !== 'Személyesen' && (p.count >= r.salesLimit || p.revenue > r.platformRevenue) }));
  const months = Array(12).fill(0);
  for (const i of sold) months[+i.sell_date.slice(5, 7) - 1] += profit(i);
  return { sold, count: sold.length, revenue, buy: sum(i => i.buy_price), costs: sum(i => i.costs), profit: sum(profit), unproven, platforms, months, ...est };
}
