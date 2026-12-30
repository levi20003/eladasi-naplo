// A Supabase-kliens utánzata a felületteszthez. window.FAKE vezérli: down = nincs hálózat, plan = élő csomag, storageDown = képtörlési hiba.
window.supabase = { createClient: () => {
  const F = window.FAKE, KEY = 'fake-db', db = JSON.parse(localStorage.getItem(KEY) ?? 'null') ?? { ws: null, items: [], files: {} }, keep = () => localStorage.setItem(KEY, JSON.stringify(db));
  F.db = db; F.keep = keep; let n = 0; const stamp = () => new Date(Date.now() + ++n).toISOString().replace('Z', '000+00:00'), net = () => ({ data: null, error: { message: 'TypeError: Failed to fetch' } });
  const table = name => {
    const w = []; let op = 'select', row, one = 0;
    const run = async () => {
      if (F.down) return net();
      if (name === 'members') return { data: db.ws ? [{ workspace_id: 'ws', user_id: 'u', role: 'owner', label: 'Tulajdonos' }] : [], error: null };
      if (name === 'workspaces') { if (op === 'update') { Object.assign(db.ws, row); keep(); } return { data: db.ws, error: null }; }
      if (name === 'subscriptions') return { data: null, error: null };
      let hit = db.items.filter(i => w.every(f => f(i)));
      if (op === 'insert') { if (db.items.some(i => i.id === row.id)) return { data: null, error: { code: '23505', message: 'duplicate' } }; hit = [{ created_at: stamp(), updated_at: stamp(), deleted_at: null, ...row, id: row.id ?? crypto.randomUUID() }]; db.items.unshift(...hit); if (F.lose) { F.lose = false; keep(); return net(); } }
      if (op === 'update') { if (!F.plan) hit = []; hit.forEach(i => Object.assign(i, row, { updated_at: stamp() })); }
      if (op === 'delete') db.items = db.items.filter(i => !hit.includes(i));
      keep(); hit = structuredClone(hit); return { data: one ? hit[0] ?? null : hit, error: null };
    };
    const q = { select: () => q, insert: r => (op = 'insert', row = r, q), update: r => (op = 'update', row = r, q), delete: () => (op = 'delete', q), order: () => q, range: () => q, single: () => (one = 1, q), maybeSingle: () => (one = 1, q),
      eq: (k, v) => (name === 'items' && w.push(i => i[k] === v), q), is: (k, v) => (w.push(i => i[k] === v), q), not: (k, _, v) => (w.push(i => i[k] !== v), q), in: (k, v) => (w.push(i => v.includes(i[k])), q), then: (a, b) => run().then(a, b) };
    return q;
  };
  const user = { id: 'u', email: 'teszt@example.com' };
  return { from: table,
    rpc: async (f, a) => { if (F.down) return net(); if (f === 'create_workspace') { db.ws = { id: 'ws', owner_id: 'u', name: a.p_name, kind: a.p_kind, trial_ends_at: new Date(Date.now() + 12 * 864e5).toISOString() }; keep(); return { data: 'ws', error: null }; } if (f === 'my_plan') return { data: F.plan, error: null };
      if (f === 'set_trashed') { const i = db.items.find(x => x.id === a.p_id); if (!i || (!a.p_on && !F.plan)) return { data: false, error: null }; i.deleted_at = a.p_on ? stamp() : null; i.updated_at = stamp(); keep(); return { data: true, error: null }; } return { data: null, error: { message: f } }; },
    storage: { from: () => ({ upload: async (p, b) => { if (F.down) return net(); db.files[p] = await new Promise(ok => { const r = new FileReader(); r.onload = () => ok(r.result); r.readAsDataURL(b); }); keep(); return { data: {}, error: null }; }, remove: async p => { if (F.storageDown || F.down) return net(); p.forEach(x => delete db.files[x]); keep(); return { data: p, error: null }; },
      download: async p => db.files[p] ? { data: await (await fetch(db.files[p])).blob(), error: null } : { data: null, error: { message: 'missing' } }, createSignedUrl: async p => ({ data: { signedUrl: db.files[p] }, error: null }) }) },
    auth: { getSession: async () => ({ data: { session: { user } } }), signOut: async () => ({}) }, functions: { invoke: async () => net() } };
} };
