// Két adattár ugyanazzal a felülettel: helyi (kipróbálás) és felhő (fiók).
import { mergeBackup } from './merge.js';
const KEY = 'eladasi-naplo-v1', DAYS = 30;
const FIELDS = ['name', 'platform', 'status', 'buy_price', 'buy_date', 'sell_price', 'sell_date', 'costs', 'proof', 'receipt_path', 'note'];
const pick = i => Object.fromEntries(FIELDS.map(f => [f, i[f] ?? (f === 'note' || f === 'platform' ? '' : f === 'proof' ? false : null)]));
export const toDataUrl = b => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = no; r.readAsDataURL(b); });
const fromDataUrl = async u => (await fetch(u)).blob();
const now = () => new Date().toISOString();
const expired = i => Date.now() - Date.parse(i.deleted_at) > DAYS * 864e5;
// Közben máshol megváltozott (latest: a mostani állapot) vagy törölt (latest: null) tétel.
export class Conflict extends Error { constructor(latest) { super(latest ? 'Ezt a tételt közben egy másik lapon vagy eszközön módosították.' : 'Ezt a tételt közben egy másik lapon vagy eszközön törölték.'); this.latest = latest; } }
export class Full extends Error { constructor() { super('Betelt a készülék tárhelye, ezért ez nem lett elmentve. Mentsd kép nélkül, vagy a Fiók lapon ürítsd a lomtárat.'); } }

export class LocalStore {
  local = true; key = KEY;
  // damaged: olvashatatlan helyi adat. Amíg a felhasználó nem dönt róla, semmi nem írhatja felül.
  damaged = null;
  volatile = false; // a böngésző nem enged tárolni, az adat csak a lap bezárásáig él
  read() {
    if (this.volatile) return this.mem ?? {};
    let raw; try { raw = localStorage.getItem(KEY); } catch { this.volatile = true; return this.mem ?? {}; }
    this.damaged = null; if (raw === null) return {};
    try { const d = JSON.parse(raw); if (d && typeof d === 'object' && (d.items === undefined || (Array.isArray(d.items) && d.items.every(i => i && typeof i.id === 'string' && typeof i.name === 'string')))) return d; } catch {}
    this.damaged = raw; return {};
  }
  write(d) {
    if (this.damaged !== null) throw Error('A helyi adat sérült. Előbb töltsd le a sérült adatot a figyelmeztetésnél, és csak utána kezdj új naplót.');
    if (this.volatile) { this.mem = d; return; }
    try { localStorage.setItem(KEY, JSON.stringify(d)); } catch (e) { if (e.name === 'QuotaExceededError' || e.name === 'NS_ERROR_DOM_QUOTA_REACHED') throw new Full(); this.volatile = true; this.mem = d; }
  }
  async meta() { const d = this.read(); return { name: d.name ?? 'Saját napló', kind: d.kind ?? null, plan: 'biz', role: 'owner', members: [] }; }
  async setMeta(m) { this.write({ ...this.read(), ...m }); }
  async list() { return this.read().items ?? []; }
  // force: ütközésnél is ez a változat kerüljön be
  async save(item, photo, force) {
    const path = photo ? await toDataUrl(photo) : null, d = this.read(), items = d.items ?? [], old = items.find(i => i.id === item.id);
    if (!force && item.created_at && (!old || old.updated_at !== item.updated_at)) throw new Conflict(old ?? null);
    const it = { id: item.id ?? crypto.randomUUID(), created_at: old?.created_at ?? item.created_at ?? now(), updated_at: now(), ...pick(item), ...(item.sample ? { sample: true } : {}) };
    if (path) it.receipt_path = path;
    this.write({ ...d, items: old ? items.map(i => i.id === it.id ? it : i) : [it, ...items], trash: (d.trash ?? []).filter(i => i.id !== it.id) });
    return it;
  }
  async remove(item) {
    const d = this.read(), it = (d.items ?? []).find(i => i.id === item.id), items = (d.items ?? []).filter(i => i.id !== item.id); if (!it) return;
    const t = { ...it, deleted_at: now() }, put = x => this.write({ ...d, items, trash: [x, ...(d.trash ?? [])] });
    // Betelt tárhelynél is lehessen törölni: ilyenkor a kép nem fér el a lomtárban.
    try { put(t); } catch (e) { if (!(e instanceof Full)) throw e; put({ ...t, receipt_path: null }); return { noPhoto: !!it.receipt_path }; }
  }
  async trash() { return this.read().trash ?? []; }
  async restore(item) {
    const d = this.read(), t = (d.trash ?? []).find(i => i.id === item.id); if (!t) return;
    const { deleted_at, ...it } = t; this.write({ ...d, items: [{ ...it, updated_at: now() }, ...(d.items ?? [])], trash: d.trash.filter(i => i.id !== item.id) });
  }
  // A végleg törölt tétel azonosítója megmarad, hogy régi mentésből ne jöjjön vissza.
  async purge(which) {
    const d = this.read(), out = (d.trash ?? []).filter(which); if (!out.length) return;
    this.write({ ...d, trash: d.trash.filter(i => !which(i)), gone: { ...d.gone, ...Object.fromEntries(out.map(i => [i.id, i.deleted_at])) } });
  }
  async tidy() { await this.purge(expired); }
  async drop(ids) { const d = this.read(); this.write({ ...d, items: (d.items ?? []).filter(i => !ids.includes(i.id)) }); }
  async receipt(path) { return path; }
  async clear() { this.mem = {}; this.damaged = null; try { localStorage.removeItem(KEY); } catch {} }
  async backup() { const { name, kind, items = [] } = this.read(); return { name, kind, items: items.filter(i => !i.sample) }; }
  async merge(b, deletedToo) {
    const d = this.read(), items = d.items ?? [], gone = { ...d.gone, ...Object.fromEntries((d.trash ?? []).map(i => [i.id, i.deleted_at])) };
    const r = mergeBackup(items, b.items, deletedToo ? {} : gone), clean = i => ({ id: i.id, created_at: i.created_at, ...(i.updated_at ? { updated_at: i.updated_at } : {}), ...pick(i) }), up = new Map(r.update.map(i => [i.id, clean(i)])), back = new Set(r.add.map(i => i.id));
    this.write({ ...d, name: d.name ?? (typeof b.name === 'string' ? b.name.slice(0, 80) : undefined), kind: d.kind ?? (['own', 'biz'].includes(b.kind) ? b.kind : undefined),
      items: [...r.add.map(clean), ...items.map(i => up.get(i.id) ?? i)], trash: (d.trash ?? []).filter(i => !back.has(i.id)) });
    return r;
  }
}

const LEFT = 'en-torlendo-kepek'; // képek, amelyeket a szerver elsőre nem törölt; a következő betöltéskor újra próbáljuk
export class CloudStore {
  constructor(sb, user) { this.sb = sb; this.user = user; }
  async q(p) { const { data, error } = await p; if (error) throw error; return data; }
  // false: még nincs napló, előbb a create kell
  async open(preferred) {
    const mine = await this.q(this.sb.from('members').select('workspace_id,role').eq('user_id', this.user.id));
    if (!mine.length) return false;
    this.spaces = mine;
    this.ws = (mine.find(m => m.workspace_id === preferred) ?? mine.find(m => m.role === 'owner') ?? mine[0]).workspace_id;
    return true;
  }
  async create(kind) { this.ws = await this.q(this.sb.rpc('create_workspace', { p_name: 'Saját napló', p_kind: kind })); }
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
  async rows(trashed) {
    const all = [];
    for (let from = 0; ; from += 1000) {
      const p = this.sb.from('items').select('*').eq('workspace_id', this.ws);
      const part = await this.q((trashed ? p.not('deleted_at', 'is', null) : p.is('deleted_at', null)).order('created_at', { ascending: false }).order('id').range(from, from + 999));
      all.push(...part); if (part.length < 1000) return all;
    }
  }
  list() { return this.rows(false); }
  trash() { return this.rows(true); }
  one(id) { return this.q(this.sb.from('items').select('*').eq('id', id).eq('workspace_id', this.ws).maybeSingle()); }
  async erase(paths) {
    let left = []; try { left = JSON.parse(localStorage.getItem(LEFT)) ?? []; } catch {}
    const all = [...new Set([...left, ...paths])]; if (!all.length) return;
    let bad = all;
    try { const { error } = await this.sb.storage.from('receipts').remove(all); if (!error) bad = []; else console.error(error); } catch (e) { console.error(e); }
    try { bad.length ? localStorage.setItem(LEFT, JSON.stringify(bad)) : localStorage.removeItem(LEFT); } catch {}
  }
  async save(item, photo, force) {
    const row = pick(item); let cur = item.id ? await this.one(item.id) : null, fresh, saved;
    // Változási idő nélkül érkezik az új tétel. Ha mégis itt van már, akkor egy korábbi mentésnek csak a válasza veszett el.
    const known = !!item.updated_at;
    if (known && !force && (!cur || cur.deleted_at || cur.updated_at !== item.updated_at)) throw new Conflict(cur && !cur.deleted_at ? cur : null);
    if (cur?.deleted_at) { await this.restore(cur); cur = await this.one(cur.id); }
    if (row.receipt_path) row.receipt_path = cur?.receipt_path ?? null; // közben lecserélt kép: a mostani marad
    if (photo) {
      fresh = `${this.ws}/${crypto.randomUUID()}.jpg`;
      await this.q(this.sb.storage.from('receipts').upload(fresh, photo, { contentType: 'image/jpeg' }));
      row.receipt_path = fresh;
    }
    try {
      if (cur) {
        [saved] = await this.q(this.sb.from('items').update(row).eq('id', cur.id).eq('updated_at', cur.updated_at).select());
        if (!saved) {
          const n = await this.one(cur.id);
          throw n?.updated_at === cur.updated_at ? Error('Ehhez élő előfizetés kell.') : new Conflict(n && !n.deleted_at ? n : null);
        }
      } else {
        const add = x => this.q(this.sb.from('items').insert({ ...row, ...x, workspace_id: this.ws }).select().single());
        saved = await add({ id: item.id ?? crypto.randomUUID() }).catch(e => { if (e.code === '23505') return add({}); throw e; }); // másik napló már használja az azonosítót
      }
    } catch (e) { if (fresh) await this.erase([fresh]); throw e; }
    if (cur?.receipt_path && cur.receipt_path !== saved.receipt_path) await this.erase([cur.receipt_path]);
    return saved;
  }
  async remove(item) { if (!await this.q(this.sb.rpc('set_trashed', { p_id: item.id, p_on: true }))) throw Error('Ezt a tételt most nem törölheted.'); }
  async restore(item) { if (!await this.q(this.sb.rpc('set_trashed', { p_id: item.id, p_on: false }))) throw Error('A visszaállításhoz élő előfizetés kell.'); }
  async purge(which) {
    const out = (await this.trash()).filter(which);
    for (let n = 0; n < out.length; n += 100) {
      const gone = await this.q(this.sb.from('items').delete().in('id', out.slice(n, n + 100).map(i => i.id)).not('deleted_at', 'is', null).select('receipt_path'));
      await this.erase(gone.map(i => i.receipt_path).filter(Boolean));
    }
  }
  async tidy() { await this.erase([]); await this.purge(expired); } // tagnál a purge nem töröl semmit, azt a tulajdonos teheti
  async receipt(path) { return (await this.q(this.sb.storage.from('receipts').createSignedUrl(path, 300))).signedUrl; }
  // Teljes mentés a képekkel együtt. Hiányzó képnél inkább hibázik, mint hogy szó nélkül kihagyja.
  async backup(step = () => {}) {
    const [m, rows] = await Promise.all([this.meta(), this.list()]), items = []; let n = 0; const all = rows.filter(i => i.receipt_path).length;
    for (const { workspace_id, created_by, deleted_at, ...i } of rows) {
      if (i.receipt_path) { step(++n, all); i.receipt_path = await toDataUrl(await this.q(this.sb.storage.from('receipts').download(i.receipt_path))); }
      items.push(i);
    }
    return { name: m.name, kind: m.kind, items };
  }
  async merge(b, deletedToo) {
    const [have, trash] = await Promise.all([this.list(), this.trash()]), r = mergeBackup(have, b.items, deletedToo ? {} : Object.fromEntries(trash.map(i => [i.id, i.deleted_at]))), cur = new Map(have.map(i => [i.id, i]));
    // Az azonosító megmarad, ezért megszakadt visszatöltés után újra lehet kezdeni, nem lesz belőle kettőzés.
    for (const i of [...r.add, ...r.update]) {
      const h = cur.get(i.id), photo = i.receipt_path ? await fromDataUrl(i.receipt_path) : null;
      await this.save({ ...i, receipt_path: null, updated_at: h?.updated_at }, photo);
    }
    return r;
  }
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
