// Forintösszeg beolvasása: szóköz bárhol lehet, pont csak ezres tagolóként (1.500). A tizedesjegyes ár hibás: NaN.
export const num = s => {
  s = s.replace(/[\s\u00a0\u202f]/g, '');
  if (s === '') return null;
  if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replaceAll('.', '');
  return /^\d{1,9}$/.test(s) && +s <= 1e8 ? +s : NaN;
};
