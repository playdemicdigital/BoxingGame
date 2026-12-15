# Glass Jaw

A two-player active-ragdoll boxing game for phones, played in landscape. Host a fight, send a friend
the four-letter code or the invite link, and box three rounds. Nobody needs an account.

- Left joystick moves. Left/right jab, left/right hook, and a block you can hold.
- Blocking burns stamina and still lets a little damage through. Run out of stamina and the fighter is
  gassed (no block, slow weak punches) until the bar is back to the 20% mark.
- Every punch is a physical collision on a balanced ragdoll. Fighters bruise, bleed, fall and get up.

## Playing

Open the site, type a ring name, then **Host a fight** or **Join a fight**. **Spar with the CPU** works offline.

Online play connects the two browsers directly (WebRTC). They find each other through the free public
PeerJS matchmaking server, so the site itself is only static files.

## Files

- `index.html`, `game.js`: the built site. This is what gets served; do not edit by hand.
- `src/`: source. `main.js` (game loop, screens), `fighter.js` (ragdoll and controller), `render.js`, `fx.js`,
  `audio.js`, `input.js`, `bot.js`, `netplay.js` (pose sync), `peernet.js` (no-sign-in link), `net.js` (Claude artifact link).
- `test/`: headless physics checks and browser tests.

## Building

```
npm install
node build.mjs
```

That rewrites `index.html` and `game.js` in the repository root (the public site), `web/glass-jaw.html`
(the same game as one self-contained file) and `dist/` (the build for a Claude artifact page, which uses
the artifact's own live room instead of a direct connection).

Quick checks: `node test/sim.mjs` and `node test/gas.mjs` run the physics headless. The browser tests in
`test/` expect `node test/serve.mjs web 8766` and `node test/peerserver.mjs` to be running.
