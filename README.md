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

During a fight a small readout under the clock shows the frame rate and, online, the round trip to the
other player in milliseconds. `relay` after the number means the two networks would not connect directly
and the fight is going through a relay server, which is slower; being on the same Wi-Fi avoids it.

## Connection settings (`relay.json`)

Two phones connect directly whenever their networks allow it. To try, each phone first asks a small
helper server (STUN) what its public address is. The usual helper, Google's, is blocked in mainland
China, so the game uses helpers that answer there, plus Cloudflare's for everywhere else.

When the networks refuse a direct line (common on mobile data), the fight goes through a relay server
(TURN). The only one built in is the free public relay that comes with the matchmaking service, which
is in Europe / the US and slow from far away. To add a nearer one, edit `relay.json` in the repository
root; the page reads it every time it opens, so no rebuild is needed:

```json
{
  "stun": ["stun:stun.chat.bilibili.com:3478", "stun:stun.miwifi.com:3478"],
  "relays": [{ "urls": ["turn:203.0.113.10:3478"], "username": "glassjaw", "credential": "a-password" }],
  "relayFrom": "",
  "publicRelay": true
}
```

- `relays`: your own relay servers. The username and password are visible to anyone who opens the file,
  so treat them as public and cap the relay's bandwidth on the server.
- `relayFrom`: instead of fixed entries, a web address that answers with a list in the same shape (some
  relay services hand out short-lived logins this way).
- `publicRelay`: set to `false` to stop using the far-away free relay once you have your own.

Every key is optional, and a missing or broken file just means the built-in list.

## Keeping it fast on phones

- Each player simulates only their own fighter and sends its pose every frame. The other side shows it a
  few hundredths of a second in the past so it can blend between poses.
- A landed punch shows its spray, a flinch and the health coming off at once on the puncher's screen; the
  other player's phone, which decides what the hit really did, confirms a moment later.
- Picture quality steps down by itself (sharpness first, then shadows) while frames come slowly.
- Physics catches up after a slow frame, so a slow phone drops frames instead of fighting in slow motion.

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

Quick checks: `node test/sim.mjs` and `node test/gas.mjs` run the physics headless, and `node test/perf.mjs`
times a physics step. The browser tests in `test/` expect `node test/serve.mjs . 8766` and
`node test/peerserver.mjs` to be running (`test/net.mjs` wants `node test/serve.mjs dist 8765`). Of those,
`p2p.mjs` plays a whole online fight between two browsers, `lag.mjs` does it with a pretend network delay
(`LAG=80`), `pace.mjs` checks the quality stepping, `route.mjs` checks the connection settings, and
`prof.mjs` profiles a fight on a slowed-down CPU.
`node test/live.mjs <site address>` needs no local servers: it plays a short fight between two browsers
on the published site through the real matchmaking service.
