// Két adattár ugyanazzal a felülettel: helyi (kipróbálás) és felhő (fiók).
const KEY = 'eladasi-naplo-v1';
const FIELDS = ['name', 'platform', 'status', 'buy_price', 'buy_date', 'sell_price', 'sell_date', 'costs', 'proof', 'receipt_path', 'note'];
const pick = i => Object.fromEntries(FIELDS.map(f => [f, i[f] ?? (f === 'note' || f === 'platform' ? '' : null)]));
const toDataUrl = b => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = no; r.readAsDataURL(b); });

export class LocalStore {
  local = true;
  read() { try { return JSON.parse(localStorage.getItem(KEY)) ?? {}; } catch { return this.mem ?? {}; } }
  write(d) { this.mem = d; try { localStorage.setItem(KEY, JSON.stringify(d)); } catch (e) { if (e.name === 'QuotaExceededError') throw Error('Betelt a készülék tárhelye. Törölj egy képet, vagy hozz létre fiókot.'); } }
  async meta() { const d = this.read(); return { name: d.name ?? 'Saját napló', kind: d.kind ?? 'own', plan: 'biz', role: 'owner', members: [] }; }
  async setMeta(m) { this.write({ ...this.read(), ...m }); }
  async list() { return this.read().items ?? []; }
  async save(item, photo) {
    const d = this.read(), items = d.items ?? [], old = items.find(i => i.id === item.id);
    const it = { id: item.id ?? crypto.randomUUID(), created_at: old?.created_at ?? new Date().toISOString(), ...pick(item) };
    if (photo) it.receipt_path = await toDataUrl(photo);
    this.write({ ...d, items: old ? items.map(i => i.id === it.id ? it : i) : [it, ...items] });
    return it;
  }
  async remove(item) { const d = this.read(); this.write({ ...d, items: d.items.filter(i => i.id !== item.id) }); }
  async receipt(path) { return path; }
  async clear() { this.mem = {}; try { localStorage.removeItem(KEY); } catch {} }
}

export class CloudStore {
  constructor(sb, user) { this.sb = sb; this.user = user; }
  async q(p) { const { data, error } = await p; if (error) throw error; return data; }
  async open(preferred) {
    const mine = await this.q(this.sb.from('members').select('workspace_id,role').eq('user_id', this.user.id));
    if (!mine.length) { this.ws = await this.q(this.sb.rpc('create_workspace', { p_name: 'Saját napló', p_kind: 'own' })); return; }
    this.spaces = mine;
    this.ws = (mine.find(m => m.workspace_id === preferred) ?? mine.find(m => m.role === 'owner') ?? mine[0]).workspace_id;
  }
  async meta() {
    const [w, plan, sub, members] = await Promise.all([
      this.q(this.sb.from('workspaces').select('*').eq('id', this.ws).single()),
      this.q(this.sb.rpc('my_plan', { p_workspace: this.ws })),
      this.q(this.sb.from('subscriptions').select('plan,status,current_period_end,cancel_at_period_end').eq('workspace_id', this.ws).maybeSingle()),
      this.q(this.sb.from('members').select('user_id,role,label').eq('workspace_id', this.ws)),
    ]);
    const role = w.owner_id === this.user.id ? 'owner' : 'member';
    return { name: w.name, kind: w.kind, trialEnds: w.trial_ends_at, plan: role === 'member' && plan === 'own' ? null : plan, sub, role, members, me: this.user };
  }
  async setMeta(m) { await this.q(this.sb.from('workspaces').update(m).eq('id', this.ws)); }
  async list() {
    const all = [];
    for (let from = 0; ; from += 1000) {
      const part = await this.q(this.sb.from('items').select('*').eq('workspace_id', this.ws).order('created_at', { ascending: false }).order('id').range(from, from + 999));
      all.push(...part); if (part.length < 1000) return all;
    }
  }
  async save(item, photo) {
    const row = pick(item), old = item.receipt_path; let fresh;
    if (photo) {
      fresh = `${this.ws}/${crypto.randomUUID()}.jpg`;
      await this.q(this.sb.storage.from('receipts').upload(fresh, photo, { contentType: 'image/jpeg' }));
      row.receipt_path = fresh;
    }
    try {
      const saved = await this.q(item.id ? this.sb.from('items').update(row).eq('id', item.id).select().single()
        : this.sb.from('items').insert({ ...row, workspace_id: this.ws }).select().single());
      if (fresh && old) this.sb.storage.from('receipts').remove([old]);
      return saved;
    } catch (e) { if (fresh) this.sb.storage.from('receipts').remove([fresh]); throw e; }
  }
  async remove(item) {
    const gone = await this.q(this.sb.from('items').delete().eq('id', item.id).select('id'));
    if (!gone.length) throw Error('A törléshez élő előfizetés kell.');
    if (item.receipt_path) await this.sb.storage.from('receipts').remove([item.receipt_path]);
  }
  async receipt(path) { return (await this.q(this.sb.storage.from('receipts').createSignedUrl(path, 300))).signedUrl; }
  invite() { return this.q(this.sb.rpc('create_invite', { p_workspace: this.ws })); }
  accept(token, label) { return this.q(this.sb.rpc('accept_invite', { p_token: token, p_label: label })); }
  removeMember(user) { return this.q(this.sb.rpc('remove_member', { p_workspace: this.ws, p_user: user })); }
  async scan(photo) {
    const image = (await toDataUrl(photo)).split(',')[1];
    const { data, error } = await this.sb.functions.invoke('scan', { body: { workspace: this.ws, image } });
    if (error) { let m; try { m = (await error.context.json()).error; } catch {} throw Error(m || 'A képet most nem sikerült feldolgozni. Töltsd ki kézzel.'); }
    return data;
  }
  async api(action, body = {}) {
    const { data, error } = await this.sb.functions.invoke('api', { body: { action, workspace: this.ws, ...body } });
    if (error) { let m; try { m = (await error.context.json()).error; } catch {} throw Error(m || 'A művelet most nem sikerült. Próbáld újra később.'); }
    return data;
  }
}
