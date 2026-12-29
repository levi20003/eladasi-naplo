{
const $ = i => document.getElementById(i), C = window.CFG, ids = ['w-name', 'w-mail', 'w-ref'];
const ok = i => i === 'w-mail' ? /^[^@\s]+@[^@\s]+\.[^@\s.]{2,}$/.test($(i).value.trim()) : $(i).value.trim().length > 1;
const check = i => { const b = !ok(i); $(i + '-e').hidden = !b; $(i).setAttribute('aria-invalid', b); return b; };
for (const i of ids) $(i).addEventListener('input', () => { if ($(i).getAttribute('aria-invalid') === 'true') check(i); });
$('wf').addEventListener('submit', e => {
  e.preventDefault(); const bad = ids.filter(check); if (bad.length) return $(bad[0]).focus();
  if (!C.live) { $('w-out').textContent = 'Az előfizetés még nem indult el, ezért nincs mitől elállni.'; return; }
  $('sum').textContent = `Én, ${$('w-name').value.trim()} (${$('w-mail').value.trim()}), elállok a következő szerződéstől: Eladási napló előfizetés, ${$('w-ref').value.trim()}.`;
  $('wf').hidden = true; $('conf').hidden = false; $('conf').focus();
});
$('w-back').addEventListener('click', () => { $('conf').hidden = true; $('wf').hidden = false; $('w-name').focus(); });
$('w-ok').addEventListener('click', async () => {
  $('w-ok').disabled = true; $('w-out').textContent = 'Küldés…';
  try {
    const r = await fetch(C.url + '/rest/v1/rpc/request_withdrawal', { method: 'POST', headers: { apikey: C.key, 'Content-Type': 'application/json' }, body: JSON.stringify({ p_name: $('w-name').value.trim(), p_email: $('w-mail').value.trim(), p_ref: $('w-ref').value.trim() }) });
    if (!r.ok) throw Error(r.status);
    const d = await r.json(); $('conf').hidden = true;
    $('w-out').textContent = `Megkaptuk az elállásodat ${new Date(d.at).toLocaleString('hu-HU')}-kor. Azonosító: ${d.id}. A visszaigazolást e-mailben is elküldjük.`;
  } catch { $('w-ok').disabled = false; $('w-out').textContent = 'Nem sikerült elküldeni. Próbáld újra' + (C.seller.email ? ', vagy írj ide: ' + C.seller.email : '') + '.'; }
});
}
