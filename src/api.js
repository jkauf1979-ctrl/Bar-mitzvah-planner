// Browser side of the data layer. Talks only to our own /api endpoints.
const SPACING = 230;      // Airtable allows 5 requests/second per base
const BUSY_WAIT = 31000;  // and asks for a 30 second pause after a 429
const SAVE_DELAY = 600;   // wait for a pause in typing before saving
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const has = (o) => Object.keys(o).length > 0;

export async function login(passcode) {
  const r = await fetch("/api/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ passcode }) });
  if (!r.ok) { const d = await r.json().catch(() => ({})); throw new Error(d.error || "Sign-in failed"); }
}

export class Api {
  constructor({ onStatus = () => {}, onSignedOut = () => {} } = {}) {
    this.onStatus = onStatus; this.onSignedOut = onSignedOut;
    this.nextSlot = 0; this.writes = Promise.resolve(); this.waiting = 0;
    this.dirty = new Map(); // edits not yet confirmed by Airtable
    this.ids = new Map();   // "Table#Key" -> record id, for one-row-per-key tables
  }

  // ── requests ──
  async send(method, table, { id, offset, fields } = {}) {
    const q = new URLSearchParams({ table });
    if (id) q.set("id", id);
    if (offset) q.set("offset", offset);
    for (let attempt = 0; ; attempt++) {
      const at = Math.max(Date.now(), this.nextSlot);
      this.nextSlot = at + SPACING;
      await sleep(at - Date.now());
      let r;
      try {
        r = await fetch(`/api/airtable?${q}`, { method, ...(fields ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify({ fields }) } : {}) });
      } catch (e) { throw new Error("No connection"); }
      if (r.status === 429 && attempt < 2) {
        this.waiting++; this.emit();
        this.nextSlot = Math.max(this.nextSlot, Date.now() + BUSY_WAIT);
        await sleep(BUSY_WAIT);
        this.waiting--; this.emit();
        continue;
      }
      const data = await r.json().catch(() => ({}));
      if (r.ok) return data;
      const err = new Error(data.error || `Request failed (${r.status})`);
      err.status = r.status;
      if (r.status === 401) this.onSignedOut();
      throw err;
    }
  }
  // Writes run strictly one after another so an older value can never land last.
  write(...args) { const p = this.writes.then(() => this.send(...args)); this.writes = p.catch(() => {}); return p; }

  async all(table) {
    let records = [], offset = "";
    do { const d = await this.send("GET", table, { offset }); records = records.concat(d.records || []); offset = d.offset || ""; } while (offset);
    return records;
  }
  create(table, fields) { return this.write("POST", table, { fields }); }

  // Save now (forms). Throws on failure so the form can stay open.
  async update(table, id, fields) {
    const k = `${table}/${id}`, held = await this.takeDirty(k);
    try { return await this.write("PATCH", table, { id, fields: { ...held, ...fields } }); }
    catch (e) { if (has(held)) this.save(table, id, held); throw e; }
  }
  async del(table, id) {
    const held = await this.takeDirty(`${table}/${id}`);
    try { return await this.write("DELETE", table, { id }); }
    catch (e) { if (has(held)) this.save(table, id, held); throw e; }
  }
  async takeDirty(k) {
    const e = this.dirty.get(k);
    if (!e) return {};
    clearTimeout(e.timer);
    if (e.sending) await e.sending;
    clearTimeout(e.timer);
    this.dirty.delete(k); this.emit();
    return e.fields;
  }

  // ── background saves (inline edits) ──
  // Edits are kept until Airtable confirms them; failures stay listed for retry.
  save(table, id, fields) { this.queue(`${table}/${id}`, { table, id }, fields); }
  saveKeyed(table, key, fields) { this.queue(`${table}#${key}`, { table }, { Key: key, ...fields }); }
  queue(k, target, fields) {
    const e = this.dirty.get(k) || { ...target, fields: {}, error: null, sending: null };
    e.fields = { ...e.fields, ...fields }; e.error = null;
    this.dirty.set(k, e);
    clearTimeout(e.timer); e.timer = setTimeout(() => this.flush(k), SAVE_DELAY);
    this.emit();
  }
  flush(k) {
    const e = this.dirty.get(k);
    if (!e || e.sending) return;
    clearTimeout(e.timer);
    const sent = e.fields; e.fields = {}; e.error = null;
    e.sending = (async () => {
      const id = e.id || this.ids.get(k);
      if (id) await this.write("PATCH", e.table, { id, fields: sent });
      else this.ids.set(k, (await this.create(e.table, sent)).id);
    })().catch((err) => { e.fields = { ...sent, ...e.fields }; e.error = err.message; })
      .then(() => {
        e.sending = null;
        if (this.dirty.get(k) === e && !e.error) { if (has(e.fields)) this.flush(k); else this.dirty.delete(k); }
        this.emit();
      });
    this.emit();
  }
  flushAll() { [...this.dirty.keys()].forEach((k) => this.flush(k)); }
  hasUnsaved() { return this.dirty.size > 0; }
  emit() {
    const list = [...this.dirty.values()], failed = list.filter((e) => e.error);
    this.onStatus({ pending: list.length - failed.length, failed: failed.length, error: failed[0]?.error || "", waiting: this.waiting > 0 });
  }
}
