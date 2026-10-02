/**
 * Plesk / hosting entry point. Run `npm run build` before start.
 * Application logic lives in dist/server.js (compiled from src/server.ts).
 */
const fs = require('fs');
const path = require('path');

const entry = path.join(__dirname, 'dist', 'server.js');
if (!fs.existsSync(entry)) {
  console.error('[Maraki Pay] Missing dist/server.js — run: npm run build');
  process.exit(1);
}

require(entry);