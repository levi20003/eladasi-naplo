// 2026-os szabályok. Források: nav.gov.hu „A megunt holmik eladása”, „Használtcikk értékesítése magánszemélyként”.
export const RULES = { revenueLimit: 600000, incomeFree: 200000, rate: 0.15, noProof: 0.25, salesLimit: 30, eurLimit: 2000, eurRate: 367 };
RULES.platformRevenue = RULES.eurLimit * RULES.eurRate;

export const profit = i => i.sell_price - i.buy_price - i.costs;
// Igazolt vételárnál bevétel mínusz költség (legalább 0), igazolás nélkül a bevétel 25%-a.
export const income = i => i.proof ? Math.max(0, profit(i)) : i.sell_price * RULES.noProof;

export function tax(revenue, inc) {
  if (revenue <= RULES.revenueLimit) return { free: true, base: 0, tax: 0 };
  const base = Math.max(0, inc - RULES.incomeFree);
  return { free: false, base, tax: Math.round(base * RULES.rate) };
}

export function summary(items, year, kind) {
  const sold = items.filter(i => i.status === 'sold' && i.sell_date?.startsWith(String(year)));
  const sum = f => sold.reduce((t, i) => t + f(i), 0);
  const revenue = sum(i => i.sell_price), inc = Math.round(sum(income));
  const map = {};
  for (const i of sold) {
    const p = map[i.platform || 'Egyéb'] ??= { name: i.platform || 'Egyéb', count: 0, revenue: 0, profit: 0 };
    p.count++; p.revenue += i.sell_price; p.profit += profit(i);
  }
  const platforms = Object.values(map).sort((a, b) => b.revenue - a.revenue)
    .map(p => ({ ...p, reported: p.name !== 'Személyesen' && (p.count >= RULES.salesLimit || p.revenue > RULES.platformRevenue) }));
  const months = Array(12).fill(0);
  for (const i of sold) months[+i.sell_date.slice(5, 7) - 1] += profit(i);
  return { sold, count: sold.length, revenue, buy: sum(i => i.buy_price), costs: sum(i => i.costs), profit: sum(profit), income: inc,
    unproven: sold.filter(i => !i.proof).length, platforms, months, ...(kind === 'biz' ? { free: revenue <= RULES.revenueLimit, base: null, tax: null } : tax(revenue, inc)) };
}
