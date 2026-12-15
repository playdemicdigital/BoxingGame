// Lobby + game link for the standalone web build: no accounts, no sign-in.
// Two browsers find each other through the public PeerJS matchmaking server and then talk directly
// (WebRTC data channel). It offers the same surface as net.js, where each side keeps one "presence"
// object and sends it whole, so the rest of the game does not care which transport it is on.
import { Peer } from 'peerjs';
import { cleanText } from './net.js';

const PREFIX = 'glassjaw1-';       // our corner of the shared matchmaking server's id space
const SLOTS = 8;                   // well-known ids a host can hold so its fight shows up in the public list
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const cleanCode = (s) => String(s == null ? '' : s).toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);
const roomId = (code) => PREFIX + 'room-' + code.toLowerCase();
const slotId = (n) => PREFIX + 'slot-' + n;
const now = () => performance.now();

// How two phones find a way to each other.
// "stun" servers only tell a phone its own public address, so the two can connect directly. The
// usual choice, Google's, is blocked in mainland China, where it left every fight on the relay; these
// answer from inside China, with Cloudflare's for everywhere else. Ones that cannot be reached are
// simply ignored.
// "relays" carry the whole fight when the two networks refuse a direct line. The last entry is the
// free public one that comes with the matchmaking service (Europe / US): slow from far away, but it
// keeps a fight possible. Nearer ones go in relay.json, next to the page, and are tried alongside it.
const ROUTE = {
  stun: ['stun:stun.chat.bilibili.com:3478', 'stun:stun.miwifi.com:3478', 'stun:stun.douyucdn.cn:18002', 'stun:stun.cloudflare.com:3478'],
  relays: [],
  publicRelay: { urls: ['turn:eu-0.turn.peerjs.com:3478', 'turn:us-0.turn.peerjs.com:3478'], username: 'peerjs', credential: 'peerjsp' },
};
const okUrl = (u, re) => typeof u === 'string' && u.length < 200 && re.test(u);
function cleanRelay(r) {
  if (!r || typeof r !== 'object') return null;
  const urls = (Array.isArray(r.urls) ? r.urls : [r.urls]).filter((u) => okUrl(u, /^turns?:[\w.\-:\[\]]+(\?transport=(udp|tcp))?$/i));
  if (!urls.length || typeof r.username !== 'string' || typeof r.credential !== 'string') return null;
  return { urls, username: r.username.slice(0, 300), credential: r.credential.slice(0, 300) };
}
const getJson = (url) => (typeof fetch === 'function' ? fetch(url, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)) : Promise.resolve(null));
// The promise's answer, or null if none has come after ms. The clock is read twice: a slow phone
// freezes for a moment while it draws its first frames, and an answer that arrived during the freeze
// must not be thrown away just because the timer came due in the same instant.
function within(promise, ms) {
  return new Promise((res) => {
    let done = false; const fin = (v) => { if (!done) { done = true; res(v); } };
    Promise.resolve(promise).then(fin, () => fin(null));
    setTimeout(() => setTimeout(() => fin(null), 300), ms);
  });
}

export class PeerNet {
  constructor() {
    this.kind = 'p2p'; this.joinWait = 14;
    this.sentAt = new Float64Array(64); this.sentQ = new Int32Array(64); this.statT = 0;
    this.status = 'connecting'; // connecting | online | offline
    this.name = 'Fighter'; this.role = null; this.code = ''; this.ch = null; this.hostState = 0;
    this.onChange = () => {};
    this.base = null;            // this page's own peer: lobby browsing and joining
    this.hostPeer = null;        // while hosting: the peer whose id is the fight code
    this.beacon = null;          // while hosting: holds a public slot id and answers "who is here?"
    this.mine = {}; this.seq = 0;
    this.links = new Map();      // remote peer id -> { conn, seq, last, obj }
    this.list = []; this.listWanted = 0; this.lastProbe = -1e9; this.probing = false; this.probeGen = 0;
    this.joinFailed = false; this.unsupported = false; this.retryT = 0;
    this.ice = null; this.ownRelays = 0;
    // tests point this at a local matchmaking server; only honoured on a developer's machine
    this.dev = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
    this.server = this.dev && window.__gjPeerServer ? window.__gjPeerServer : {};
  }

  // ---- lifecycle ----
  async init() {
    await this.loadRoute();
    this.openBase();
    setInterval(() => this.tick(), 500);
    window.addEventListener('online', () => { if (this.status !== 'online') this.openBase(); });
  }
  // relay.json sits next to the page, so relay servers can be added or swapped without rebuilding the
  // game. Everything in it is optional; without the file the built-in list is used.
  //   { "stun": ["stun:host:port", ...],
  //     "relays": [{ "urls": ["turn:host:3478"], "username": "...", "credential": "..." }],
  //     "relayFrom": "https://...",        a web address that answers with a list like "relays"
  //     "publicRelay": false }             drop the far-away free relay
  async loadRoute() {
    const stun = ROUTE.stun.slice(); let relays = []; let pub = true;
    if (/^https?:$/.test(location.protocol)) {
      try {
        // the page asks for the file as soon as it opens; fall back to asking here
        const j = await within(window.__gjRoute || getJson(new URL('relay.json', location.href).href), 2500);
        if (j && typeof j === 'object') {
          if (Array.isArray(j.stun)) { const u = j.stun.filter((x) => okUrl(x, /^stun:[\w.\-:\[\]]+$/i)).slice(0, 6); if (u.length) { stun.length = 0; stun.push(...u); } }
          if (Array.isArray(j.relays)) relays = j.relays.map(cleanRelay).filter(Boolean).slice(0, 4);
          if (j.publicRelay === false) pub = false;
          if (okUrl(j.relayFrom, /^https:\/\//i)) {
            const got = await within(getJson(j.relayFrom), 3000);
            if (Array.isArray(got)) relays = relays.concat(got.map(cleanRelay).filter(Boolean)).slice(0, 6);
          }
        }
      } catch (e) {}
    }
    if (!relays.length) pub = true; // never leave a fight with no relay at all
    const ice = [{ urls: stun }, ...relays];
    if (pub) ice.push(ROUTE.publicRelay);
    this.ice = { iceServers: ice, sdpSemantics: 'unified-plan' };
    // tests can force every fight through the relay, to check that path on one machine
    if (this.dev && window.__gjRelayOnly) this.ice.iceTransportPolicy = 'relay';
    this.ownRelays = relays.length;
  }
  mkPeer(id) {
    const opt = { debug: 0, ...this.server };
    if (this.ice) opt.config = this.ice;
    return id ? new Peer(id, opt) : new Peer(opt);
  }
  openBase() {
    if (this.unsupported) return;
    if (this.base && !this.base.destroyed) { try { this.base.destroy(); } catch (e) {} }
    let p;
    try { p = this.mkPeer(); } catch (e) { this.setStatus('offline'); return; }
    this.base = p;
    p.on('open', () => { if (this.base === p) this.setStatus('online'); });
    p.on('disconnected', () => { if (this.base === p && !p.destroyed) { this.setStatus('connecting'); try { p.reconnect(); } catch (e) {} } });
    p.on('close', () => { if (this.base === p) this.setStatus('offline'); });
    p.on('error', (err) => {
      if (this.base !== p) return;
      const t = err && err.type;
      if (t === 'peer-unavailable') { this.onUnavailable(String(err.message || '')); return; }
      if (t === 'browser-incompatible') { this.unsupported = true; this.setStatus('offline'); return; }
      if (t === 'network' || t === 'server-error' || t === 'socket-error' || t === 'socket-closed' || t === 'unavailable-id') {
        if (!p.open) this.setStatus('offline');
      }
    });
  }
  // ms between fight updates. A direct link is cheap, so send every frame; a relayed one is slow
  // anyway and runs on somebody's free server, so go easy on it.
  get sendEvery() { for (const l of this.links.values()) if (l.relay) return 32; return 15; }
  setStatus(s) { if (this.status !== s) { this.status = s; this.retryT = now(); this.onChange(); } }
  get connected() { return this.status === 'online' && !!this.base && this.base.open; }
  tick() {
    const t = now();
    // matchmaking server unreachable: keep trying quietly
    if (this.status === 'offline' && !this.unsupported && t - this.retryT > 5000) { this.retryT = t; this.setStatus('connecting'); this.openBase(); }
    // keep-alive, so each side can tell a quiet opponent from a gone one
    if (this.ch) this.flush();
    for (const [id, l] of this.links) if (t - l.last > 6000) this.drop(id);
    if (this.links.size && t - this.statT > 2500) { this.statT = t; for (const l of this.links.values()) this.readRoute(l); }
    // the public list is only refreshed while somebody is looking at it
    if (this.connected && !this.ch && t - this.listWanted < 2500 && !this.probing && t - this.lastProbe > 6500) this.probe();
  }

  // ---- what the menu shows ----
  menuInfo() {
    if (this.status === 'online') return { ok: true, bad: false, text: 'Online and ready. No sign-in needed, just share your fight code.', join: 'pick a fight or enter a code' };
    if (this.status === 'connecting') return { ok: false, bad: false, text: 'Connecting to matchmaking…', join: 'connecting…' };
    return { ok: false, bad: true, join: 'not connected',
      text: this.unsupported ? 'This browser cannot make the direct connection online fights need. Sparring with the CPU still works.'
        : 'Cannot reach matchmaking. Check your internet connection; it keeps retrying. Sparring with the CPU works offline.' };
  }
  inviteUrl() {
    if (this.role !== 'h' || !this.code) return null;
    let top = false; try { top = window.top === window.self; } catch (e) {}
    if (!top || !/^https?:$/.test(location.protocol)) return null; // inside someone else's frame the address is not ours to share
    return location.origin + location.pathname + '?join=' + this.code;
  }
  setName(n) { this.name = cleanText(n, 14) || 'Fighter'; if (this.ch) this.send({ n: this.name }); }
  publishLobby() {}
  online() { return 0; }
  setHostState(s) { this.hostState = s; }

  // ---- public list of open fights ----
  games() { this.listWanted = now(); return this.list; }
  probe() {
    const p = this.base; if (!p || !p.open) return;
    this.probing = true; this.lastProbe = now();
    const gen = ++this.probeGen, found = new Map();
    this.probeDone = () => {
      if (gen !== this.probeGen) return;
      this.probing = false; this.probeDone = null;
      this.list = [...found.values()]; this.onChange();
    };
    this.probeConns = [];
    for (let n = 0; n < SLOTS; n++) {
      let c;
      try { c = p.connect(slotId(n), { reliable: true, serialization: 'json' }); } catch (e) { continue; }
      if (!c) continue;
      this.probeConns.push(c);
      c.on('data', (d) => {
        if (gen !== this.probeGen || !d || typeof d !== 'object') return;
        const code = cleanCode(d.c);
        if (code.length === 4 && d.s === 0) {
          found.set(code, { code, name: cleanText(d.n, 14) || 'Fighter' });
          // show a fight as soon as it answers; empty slots take a few seconds to report back
          if (!this.list.some((g) => g.code === code)) { this.list = [...this.list, found.get(code)]; this.onChange(); }
        }
        try { c.close(); } catch (e) {}
      });
      c.on('error', () => {});
    }
    setTimeout(() => {
      if (gen !== this.probeGen) return;
      for (const c of this.probeConns) { try { c.close(); } catch (e) {} }
      this.probeConns = [];
      if (this.probeDone) this.probeDone();
    }, 5600);
  }
  onUnavailable(msg) {
    // the server could not find that id: an empty public slot, or a fight code nobody is hosting
    if (this.role === 'g' && this.code && msg.indexOf(roomId(this.code)) >= 0) { this.joinFailed = true; this.onChange(); }
  }

  // ---- hosting ----
  host() {
    return new Promise((resolve, reject) => {
      let tries = 0, done = false;
      const fail = (e) => { if (!done) { done = true; this.closeHost(); reject(e || new Error('host failed')); } };
      const attempt = () => {
        let code = ''; for (let i = 0; i < 4; i++) code += CODE_CHARS[(Math.random() * CODE_CHARS.length) | 0];
        let p;
        try { p = this.mkPeer(roomId(code)); } catch (e) { fail(e); return; }
        this.hostPeer = p;
        p.on('open', () => {
          if (done || this.hostPeer !== p) return;
          done = true;
          this.role = 'h'; this.code = code; this.hostState = 0; this.ch = this; this.mine = {}; this.joinFailed = false;
          this.send({ n: this.name, ro: 'h', jt: Date.now(), rdy: 0, opp: null });
          this.openBeacon();
          resolve();
        });
        p.on('connection', (c) => this.adopt(c));
        p.on('disconnected', () => { if (this.hostPeer === p && !p.destroyed) { try { p.reconnect(); } catch (e) {} } });
        p.on('error', (err) => {
          if (done || this.hostPeer !== p) return;
          try { p.destroy(); } catch (e) {}
          if (err && err.type === 'unavailable-id' && ++tries < 6) attempt(); // somebody else drew the same code
          else fail(err);
        });
      };
      attempt();
      setTimeout(() => fail(new Error('timeout')), 12000);
    });
  }
  // Take the first free public slot so the fight is listed. Best effort: without one the code still works.
  openBeacon() {
    const start = (Math.random() * SLOTS) | 0; let k = 0;
    const attempt = () => {
      if (this.role !== 'h' || k >= SLOTS) return;
      let b;
      try { b = this.mkPeer(slotId((start + k) % SLOTS)); } catch (e) { return; }
      this.beacon = b;
      b.on('connection', (c) => {
        const answer = () => { try { c.send({ c: this.code, n: this.name, s: this.hostState }); } catch (e) {} };
        c.on('open', () => { answer(); setTimeout(() => { try { c.close(); } catch (e) {} }, 2500); });
        c.on('error', () => {});
      });
      b.on('disconnected', () => { if (this.beacon === b && !b.destroyed) { try { b.reconnect(); } catch (e) {} } });
      b.on('error', (err) => {
        if (this.beacon !== b || b.open) return;
        try { b.destroy(); } catch (e) {}
        this.beacon = null;
        if (err && err.type === 'unavailable-id') { k++; attempt(); }
      });
    };
    attempt();
  }
  closeHost() {
    for (const p of [this.hostPeer, this.beacon]) if (p) { try { p.destroy(); } catch (e) {} }
    this.hostPeer = null; this.beacon = null;
  }

  // ---- joining ----
  async join(code) {
    code = cleanCode(code);
    if (!this.base || !this.base.open) throw new Error('not connected');
    this.role = 'g'; this.code = code; this.ch = this; this.mine = {}; this.joinFailed = false;
    this.send({ n: this.name, ro: 'g', jt: Date.now(), rdy: 0 });
    const c = this.base.connect(roomId(code), { reliable: false, serialization: 'json' });
    if (!c) throw new Error('connect failed');
    this.adopt(c);
  }

  // ---- links ----
  adopt(c) {
    const id = c.peer;
    c.on('open', () => {
      if (!this.ch) { try { c.close(); } catch (e) {} return; }
      this.links.set(id, { conn: c, seq: -1, last: now(), obj: null, rtt: null, relay: null });
      this.flush();
    });
    c.on('data', (d) => {
      const l = this.links.get(id);
      if (!l || l.conn !== c || !d || typeof d !== 'object' || typeof d.q !== 'number' || !d.p || typeof d.p !== 'object') return;
      const t = now();
      l.last = t;
      // round trip: they tell us which of our messages they last saw and how long they sat on it
      const e = d.e;
      if (Array.isArray(e) && typeof e[0] === 'number' && typeof e[1] === 'number' && this.sentQ[e[0] & 63] === e[0]) {
        const r = t - this.sentAt[e[0] & 63] - e[1];
        if (r >= 0 && r < 5000) l.rtt = l.rtt === null ? r : l.rtt + (r - l.rtt) * (r < l.rtt ? 0.3 : 0.08);
      }
      if (d.q <= l.seq) return; // messages may overtake each other; only the newest state counts
      l.seq = d.q; l.seqAt = t;
      l.obj = Object.freeze({ peer: id, isMe: false, sameTab: false, guest: false, presence: d.p, at: t });
    });
    c.on('close', () => { const l = this.links.get(id); if (l && l.conn === c) this.drop(id); });
    c.on('error', () => {});
  }
  drop(id) {
    const l = this.links.get(id); if (!l) return;
    this.links.delete(id);
    try { l.conn.close(); } catch (e) {}
  }
  send(patch) {
    if (!this.ch) return;
    for (const k in patch) { if (patch[k] === null) delete this.mine[k]; else this.mine[k] = patch[k]; }
    this.flush();
  }
  flush() {
    if (!this.links.size) return;
    const q = ++this.seq, t = now();
    this.sentAt[q & 63] = t; this.sentQ[q & 63] = q;
    for (const l of this.links.values()) {
      const c = l.conn; if (!c.open) continue;
      // every message is the whole state, so when the link is backed up it is better to skip than to
      // queue: anything waiting in line only arrives late
      const dc = c.dataChannel;
      if (dc && dc.bufferedAmount > 2500) continue;
      const m = { q, p: this.mine, e: [l.seq, Math.round(t - (l.seqAt || t))] };
      const lag = this.dev ? +window.__gjLag || 0 : 0; // tests can pretend the two players are far apart
      try {
        if (lag) { const copy = JSON.stringify(m); setTimeout(() => { try { if (c.open) c.send(JSON.parse(copy)); } catch (e) {} }, lag); }
        else c.send(m);
      } catch (e) {}
    }
  }
  // Is this link direct, or passed along by a relay server (slower, used when the networks block a direct line)?
  readRoute(l) {
    const pc = l.conn && l.conn.peerConnection;
    if (!pc || !pc.getStats) return;
    pc.getStats().then((rep) => {
      let pair = null; const byId = new Map();
      rep.forEach((r) => {
        byId.set(r.id, r);
        if (r.type === 'transport' && r.selectedCandidatePairId) pair = r.selectedCandidatePairId;
      });
      let cp = pair ? byId.get(pair) : null;
      if (!cp) rep.forEach((r) => { if (r.type === 'candidate-pair' && (r.selected || (r.nominated && r.state === 'succeeded'))) cp = r; });
      if (!cp) return;
      const a = byId.get(cp.localCandidateId), b = byId.get(cp.remoteCandidateId);
      l.relay = !!((a && a.candidateType === 'relay') || (b && b.candidateType === 'relay'));
    }).catch(() => {});
  }
  // what the fight screen shows about the link: round trip in ms, and whether it goes through a relay
  stats() {
    for (const l of this.links.values()) return { rtt: l.rtt, relay: l.relay };
    return null;
  }
  myId() { const p = this.role === 'h' ? this.hostPeer : this.base; return p ? p.id : ''; }
  me() { return this.ch ? { peer: this.myId(), isMe: true, sameTab: true, guest: false, presence: this.mine } : null; }
  others() {
    const out = [];
    if (this.ch) for (const l of this.links.values()) if (l.obj) out.push(l.obj);
    return out;
  }
  leave() {
    for (const id of [...this.links.keys()]) this.drop(id);
    this.closeHost();
    this.ch = null; this.role = null; this.code = ''; this.mine = {}; this.joinFailed = false; this.hostState = 0;
    this.lastProbe = -1e9; // look for fights again straight away
  }
}
