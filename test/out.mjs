// Where the browser tests write their screenshots: $SHOTS, or test/shots next to this file.
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
export const out = process.env.SHOTS || fileURLToPath(new URL('./shots', import.meta.url));
mkdirSync(out, { recursive: true });
