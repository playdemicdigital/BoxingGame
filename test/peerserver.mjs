// Local stand-in for the public PeerJS matchmaking server (same open-source server code).
import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);
const { PeerServer } = require('peer');
const srv = PeerServer({ port: 9000, host: '127.0.0.1', path: '/' }, () => console.log('peer server on 9000'));
srv.on('connection', (c) => console.log('+', c.getId()));
srv.on('disconnect', (c) => console.log('-', c.getId()));
