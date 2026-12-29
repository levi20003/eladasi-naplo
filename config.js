// Élesítéskor töltsd ki. Amíg live=false, az app csak helyi (kipróbálási) módban fut: nincs regisztráció és fizetés.
window.CFG = {
  live: false,
  ai: false, // képről rögzítés; a scan függvényhez ANTHROPIC_API_KEY kell
  url: 'https://kcqiptllwikctlqrtrua.supabase.co',
  key: 'sb_publishable_m_l5NXxVntzJo6Ir-R8QpQ_lNmdNt1S', // nyilvános kulcs, szándékosan látható
  seller: { name: '', address: '', taxId: '', registration: '', email: '', phone: '' },
};
