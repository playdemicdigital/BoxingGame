// Lobby + game channel on top of the artifact's live "room".
// Everything rides on presence (each player publishes their own state ~30x a second), which every
// connected viewer may set, so no special sharing role is needed to play.
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
export const cleanText = (s, n = 16) => String(s == null ? '' : s).replace(/[^\w \-'.!?]/g, '').slice(0, n);
const cleanCode = (s) => String(s == null ? '' : s).toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);

// Fallback when named rooms are not available: share the lobby, filter by game code.
class LobbyChannel {
  constructor(room, code) { this.room = room; this.code = code; this.keys = new Set(); room.presence({ gc: code }).catch(() => {}); }
  presence(patch) { for (const k in patch) this.keys.add(k); return this.room.presence(patch); }
  peers() { return this.room.peers().filter((p) => p.presence && p.presence.gc === this.code); }
  connected() { return this.room.connected(); }
  leave() { const clear = { gc: null }; for (const k of this.keys) if (k !== 'n') clear[k] = null; return this.room.presence(clear).catch(() => {}); }
}
class NamedChannel {
  constructor(r) { this.r = r; this.dead = false; r.onPeers(() => {}, () => { this.dead = true; }); }
  presence(patch) { return this.r.presence(patch); }
  peers() { return this.r.peers(); }
  connected() { return !this.dead && this.r.connected(); }
  leave() { return this.r.leave().catch(() => {}); }
}

export class Net {
  constructor() {
    this.kind = 'room'; this.joinWait = 7; this.joinFailed = false; this.sendEvery = 32;
    this.room = null; this.status = 'connecting'; // connecting | online | offline
    this.ch = null; this.role = null; this.code = ''; this.name = 'Fighter';
    this.onChange = () => {};
  }
  async init() {
    try {
      const use = window.claude && window.claude.use;
      if (!use) throw new Error('no runtime');
      const room = await window.claude.use('room');
      if (!room) throw new Error('room unavailable');
      this.room = room; this.status = 'online';
      room.onPeers(() => this.onChange(), () => { this.status = 'offline'; this.onChange(); });
      room.onConnection(() => this.onChange(), () => {});
      this.publishLobby();
    } catch (e) { this.status = 'offline'; }
    this.onChange();
  }
  get connected() { return !!this.room && this.status === 'online' && this.room.connected(); }
  menuInfo() {
    if (this.connected) {
      const n = this.games().length;
      return { ok: true, bad: false, text: `Lobby open · ${Math.max(1, this.online())} here now`, join: n === 0 ? 'no open fights yet' : n === 1 ? '1 open fight' : `${n} open fights` };
    }
    if (this.status === 'connecting') return { ok: false, bad: false, text: 'Looking for the lobby…', join: 'lobby not connected' };
    return { ok: false, bad: true, join: 'lobby not connected',
      text: 'Online fights on this page need you to be signed in to Claude and invited to it. Sparring with the CPU works anywhere.' };
  }
  inviteUrl() { return null; }
  stats() { return null; }
  setName(n) { this.name = cleanText(n, 14) || 'Fighter'; this.publishLobby(); if (this.ch) this.send({ n: this.name }); }
  publishLobby() {
    if (!this.room) return;
    const h = this.role === 'h' && this.ch ? { c: this.code, s: this.hostState || 0 } : null;
    this.room.presence({ n: this.name, h }).catch(() => {});
  }
  // open games other people are hosting right now
  games() {
    if (!this.room) return [];
    const out = [];
    for (const p of this.room.peers()) {
      if (p.isMe && p.sameTab) continue;
      const h = p.presence && p.presence.h;
      if (h && typeof h === 'object' && h.s === 0 && cleanCode(h.c).length === 4) out.push({ code: cleanCode(h.c), name: cleanText(p.presence.n, 14) || 'Fighter' });
    }
    return out;
  }
  online() { return this.room ? this.room.peers().length : 0; }
  async open(code) {
    try { return new NamedChannel(await this.room.join('g-' + code.toLowerCase())); }
    catch (e) { return new LobbyChannel(this.room, code); }
  }
  async host() {
    let code = ''; for (let i = 0; i < 4; i++) code += CODE_CHARS[(Math.random() * CODE_CHARS.length) | 0];
    this.role = 'h'; this.code = code; this.hostState = 0;
    this.ch = await this.open(code);
    this.send({ n: this.name, ro: 'h', jt: Date.now(), rdy: 0, opp: null });
    this.publishLobby();
  }
  async join(code) {
    this.role = 'g'; this.code = cleanCode(code);
    this.ch = await this.open(this.code);
    this.send({ n: this.name, ro: 'g', jt: Date.now(), rdy: 0 });
  }
  setHostState(s) { if (this.hostState !== s) { this.hostState = s; this.publishLobby(); } }
  leave() {
    if (this.ch) this.ch.leave();
    this.ch = null; this.role = null; this.code = '';
    this.publishLobby();
  }
  send(patch) { if (this.ch) this.ch.presence(patch).catch(() => {}); }
  me() { return this.ch ? this.ch.peers().find((p) => p.isMe && p.sameTab) : null; }
  others() { return this.ch ? this.ch.peers().filter((p) => !(p.isMe && p.sameTab)) : []; }
}
