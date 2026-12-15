// Test double for the artifact runtime's `room` capability: pages in one browser context talk over a
// BroadcastChannel with simulated latency. Mirrors the contract's shape (frozen, identity-stable peers,
// presence merge with null-removal, per-frame onPeers, named rooms).
(() => {
  const LAT = window.__mockLatency || [40, 30]; // base ms, jitter ms
  const me = Math.random().toString(36).slice(2, 12);
  const bc = new BroadcastChannel('mock-room');
  const rooms = new Map();
  let lastDue = 0;
  const post = (m) => bc.postMessage(m);
  function mk(name) {
    const R = { name, mine: {}, peers: new Map(), snap: Object.freeze([]), dirty: true, subs: new Set(), pend: { joined: new Set(), left: [], updated: new Set() }, left: false, sendT: 0, sendQ: false };
    const freezeP = (peer, presence) => Object.freeze({ peer, by: null, isMe: peer === me, sameTab: peer === me, kind: 'viewer', guest: false, presence: Object.freeze(JSON.parse(JSON.stringify(presence))), updatedAt: Date.now() });
    R.set = (peer, presence) => { const had = R.peers.has(peer); R.peers.set(peer, freezeP(peer, presence)); R.dirty = true; (had ? R.pend.updated : R.pend.joined).add(peer); };
    R.del = (peer) => { const p = R.peers.get(peer); if (p) { R.peers.delete(peer); R.dirty = true; R.pend.left.push(p); R.pend.joined.delete(peer); R.pend.updated.delete(peer); } };
    R.snapNow = () => { if (R.dirty) { R.snap = Object.freeze([...R.peers.values()]); R.dirty = false; } return R.snap; };
    const flush = () => {
      R.sendQ = false; if (R.left) return; R.sendT = performance.now();
      post({ t: 'pres', room: name, peer: me, presence: R.mine });
    };
    const api = {
      name,
      presence(patch) {
        if (R.left) return Promise.reject({ code: 'invalid_argument', message: 'left' });
        for (const k in patch) { if (patch[k] === null) delete R.mine[k]; else R.mine[k] = patch[k]; }
        const size = new TextEncoder().encode(JSON.stringify(R.mine)).length;
        window.__mockMaxPresence = Math.max(window.__mockMaxPresence || 0, size);
        if (size > 4096) return Promise.reject({ code: 'invalid_argument', message: 'presence over 4 KiB' });
        R.set(me, R.mine);
        window.__mockSends = (window.__mockSends || 0) + 1;
        if (!R.sendQ) { R.sendQ = true; setTimeout(flush, Math.max(0, 33 - (performance.now() - R.sendT))); }
        return Promise.resolve();
      },
      peers: () => R.snapNow(),
      onPeers(fn) { R.subs.add(fn); return () => R.subs.delete(fn); },
      connected: () => true,
      onConnection(fn) { let on = true; queueMicrotask(() => on && fn(true)); return () => { on = false; }; },
      emit: () => Promise.reject({ code: 'not_permitted', message: 'mock' }),
      on: () => () => {},
    };
    if (name === '') api.join = (n) => {
      if (!/^[a-z0-9][a-z0-9_.-]{0,47}$/.test(n)) return Promise.reject({ code: 'invalid_argument', message: 'name' });
      if (window.__mockNoJoin) return Promise.reject({ code: 'not_permitted', message: 'mock' });
      let r = rooms.get(n); if (!r || r.R.left) { r = mk(n); rooms.set(n, r); }
      return new Promise((res) => setTimeout(() => res(r.api), 60));
    };
    else api.leave = () => { if (!R.left) { R.left = true; R.subs.clear(); post({ t: 'bye', room: name, peer: me }); } return Promise.resolve(); };
    R.set(me, R.mine);
    post({ t: 'hello', room: name, peer: me });
    setTimeout(() => !R.left && post({ t: 'pres', room: name, peer: me, presence: R.mine }), 20);
    return { R, api };
  }
  bc.onmessage = (ev) => {
    const due = Math.max(lastDue, performance.now() + LAT[0] + Math.random() * LAT[1]); lastDue = due;
    setTimeout(() => {
      const m = ev.data, r = rooms.get(m.room); if (!r || r.R.left) return;
      if (m.t === 'pres') r.R.set(m.peer, m.presence);
      else if (m.t === 'bye') r.R.del(m.peer);
      else if (m.t === 'hello') post({ t: 'pres', room: m.room, peer: me, presence: r.R.mine });
    }, due - performance.now());
  };
  addEventListener('pagehide', () => { for (const [n] of rooms) post({ t: 'bye', room: n, peer: me }); });
  const tick = () => {
    for (const { R } of rooms.values()) {
      const p = R.pend; if (!p.joined.size && !p.left.length && !p.updated.size) continue;
      const peers = R.snapNow(), get = (id) => R.peers.get(id);
      const ch = { peers, joined: [...p.joined].map(get).filter(Boolean), left: p.left, updated: [...p.updated].map(get).filter(Boolean) };
      R.pend = { joined: new Set(), left: [], updated: new Set() };
      for (const fn of [...R.subs]) fn(ch);
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  const lobby = mk(''); rooms.set('', lobby);
  window.claude = { use: (n) => new Promise((res) => setTimeout(() => res(n === 'room' ? lobby.api : null), 150)) };
})();
