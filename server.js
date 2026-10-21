/**
 * Production hosting entry point. Run `npm run deploy` (or `npm run build`) before start.
 * Application logic lives in dist/server.js (compiled from src/server.ts).
 */
const fs = require('fs');
const path = require('path');

const entry = path.join(__dirname, 'dist', 'server.js');
if (!fs.existsSync(entry)) {
  console.error('[Maraki Pay] Missing dist/server.js — run: npm run build');
  process.exit(1);
}

console.log("\n\n ======================================== ")
console.log('entry', entry);
console.log('__dirname', __dirname);
console.log('path.join(__dirname, \'dist\', \'server.js\')', path.join(__dirname, 'dist', 'server.js'));
console.log('fs.existsSync(entry)', fs.existsSync(entry));
console.log('fs.existsSync(entry)', fs.existsSync(entry));
console.log("======================================== \n\n ")
require(entry);