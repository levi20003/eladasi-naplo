// A config.js eladói adatait írja be a jogi oldalakra: <span data-s="name">
{
const s = window.CFG.seller, miss = 'élesítés előtt kerül ide';
for (const e of document.querySelectorAll('[data-s]')) e.textContent = s[e.dataset.s] || miss;
const f = document.getElementById('seller');
if (f && s.name) f.textContent = [s.name, s.address, s.taxId && 'Adószám: ' + s.taxId, s.email].filter(Boolean).join(', ');
}
