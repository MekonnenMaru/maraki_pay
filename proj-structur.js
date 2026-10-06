#!/usr/bin/env node
/**
 * proj-structur.js — print a project tree, copy to clipboard, open in browser.
 *
 *   node proj-structur.js "C:\Users\Admin\Documents\react\maraki-bet"
 *   node proj-structur.js . --depth=3
 *   node proj-structur.js . --all
 *   node proj-structur.js . --dirs-only --no-copy
 *   node proj-structur.js . --no-browser
 */

'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const readline = require('readline');
const { execFileSync, spawn } = require('child_process');

/* ------------------------------------------------------------------ */
/* config                                                              */
/* ------------------------------------------------------------------ */

const DEFAULT_IGNORE = [
  'node_modules', 'bower_components', 'vendor', 'jspm_packages',
  '.git', '.svn', '.hg',
  'dist', 'build', 'out', 'coverage', '.output',
  '.next', '.nuxt', '.svelte-kit', '.angular', '.cache', '.parcel-cache',
  '.turbo', '.vite', '.rollup.cache', '.eslintcache',
  '__pycache__', '.venv', 'venv', '.mypy_cache', '.pytest_cache', '.tox',
  '.gradle', 'target', 'bin', 'obj', 'Pods', 'DerivedData',
  '.idea', '.vs', '.DS_Store', 'Thumbs.db',
];

const CH = {
  unicode: { tee: '├── ', last: '└── ', pipe: '│   ', space: '    ' },
  ascii:   { tee: '|-- ', last: '`-- ', pipe: '|   ', space: '    ' },
};

/* ------------------------------------------------------------------ */
/* args                                                                */
/* ------------------------------------------------------------------ */

function printHelp() {
  console.log(`
  Usage: node proj-structur.js <path> [options]

  Options:
    -a, --all            Show everything (includes node_modules, .git, dist...)
    -d, --dirs-only      Only list folders, skip files
        --depth=<n>      Limit recursion depth
        --ignore=a,b,c   Extra names to hide (adds to defaults)
        --out=<file>     Also write the text tree to a file
        --html=<file>    Write the browser HTML to a specific path
        --no-copy        Don't copy to clipboard
        --no-browser     Don't open the browser view
        --no-color       Disable colors in terminal output
        --ascii          Force ASCII tree characters
        --unicode        Force Unicode tree characters (box-drawing)
    -h, --help           Show this help

  Examples:
    node proj-structur.js "C:\\Users\\Admin\\Documents\\react\\maraki-bet"
    node proj-structur.js . --depth=2
    node proj-structur.js . --dirs-only --ignore=public,assets
`);
}

function parseArgs(argv) {
  const opts = {
    target: null,
    showAll: false,
    ignore: new Set(DEFAULT_IGNORE),
    extraIgnore: [],
    depth: Infinity,
    dirsOnly: false,
    copy: true,
    browser: true,
    out: null,
    htmlOut: null,
    ascii: null, // null = auto
    color: process.stdout.isTTY === true,
  };

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('-')) { opts.target = a; continue; }

    const eq = a.indexOf('=');
    const key = eq === -1 ? a : a.slice(0, eq);
    const inlineVal = eq === -1 ? null : a.slice(eq + 1);
    const takeVal = () => (inlineVal !== null ? inlineVal : argv[++i]);

    switch (key) {
      case '-a': case '--all':       opts.showAll = true; break;
      case '-d': case '--dirs-only': opts.dirsOnly = true; break;
      case '--no-copy':              opts.copy = false; break;
      case '--no-browser':           opts.browser = false; break;
      case '--no-color':             opts.color = false; break;
      case '--ascii':                opts.ascii = true; break;
      case '--unicode':              opts.ascii = false; break;
      case '--depth': {
        const n = Number(takeVal());
        opts.depth = Number.isFinite(n) && n >= 0 ? n : Infinity;
        break;
      }
      case '--ignore':
        String(takeVal()).split(',')
          .map(s => s.trim()).filter(Boolean)
          .forEach(s => opts.extraIgnore.push(s));
        break;
      case '--out':  opts.out = takeVal(); break;
      case '--html': opts.htmlOut = takeVal(); break;
      case '-h': case '--help': printHelp(); process.exit(0); break;
      default:
        console.error(`Unknown option: ${a}`);
        printHelp();
        process.exit(1);
    }
  }

  if (opts.showAll) opts.ignore = new Set();
  opts.extraIgnore.forEach(n => opts.ignore.add(n));
  return opts;
}

/* ------------------------------------------------------------------ */
/* build the data tree                                                 */
/* ------------------------------------------------------------------ */

function buildTreeData(rootDir, opts) {
  const abs = path.resolve(rootDir);
  const stats = { dirs: 0, files: 0 };
  const MAX_ENTRIES = 5000;
  let total = 0;

  function hasVisible(dir) {
    try {
      return fs.readdirSync(dir, { withFileTypes: true }).some(e => {
        if (opts.ignore.has(e.name)) return false;
        return opts.dirsOnly ? e.isDirectory() : true;
      });
    } catch { return false; }
  }

  function walk(dir, level) {
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return [];
    }

    entries = entries
      .filter(e => !opts.ignore.has(e.name))
      .filter(e => (opts.dirsOnly ? e.isDirectory() : true))
      .sort((a, b) => {
        const ad = a.isDirectory(), bd = b.isDirectory();
        if (ad !== bd) return ad ? -1 : 1;
        return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
      });

    const out = [];
    for (const entry of entries) {
      if (total >= MAX_ENTRIES) break;
      total++;

      const isDir = entry.isDirectory();
      const node = { name: entry.name, type: isDir ? 'dir' : 'file' };

      if (isDir) {
        stats.dirs++;
        const childPath = path.join(dir, entry.name);
        if (level + 1 >= opts.depth) {
          node.truncated = hasVisible(childPath);
          node.children = [];
        } else {
          node.children = walk(childPath, level + 1);
        }
      } else {
        stats.files++;
      }
      out.push(node);
    }
    return out;
  }

  const children = walk(abs, 0);
  return {
    root: { name: path.basename(abs), type: 'dir', children },
    stats,
    truncated: total >= MAX_ENTRIES,
  };
}

/* ------------------------------------------------------------------ */
/* text renderer                                                       */
/* ------------------------------------------------------------------ */

function renderTextLines(root, opts) {
  const glyph = opts.ascii ? CH.ascii : CH.unicode;
  const lines = [root.name + '/'];

  function walkNode(node, prefix, isLast) {
    const isDir = node.type === 'dir';
    const branch = isLast ? glyph.last : glyph.tee;
    lines.push(prefix + branch + node.name + (isDir ? '/' : ''));

    const childPrefix = prefix + (isLast ? glyph.space : glyph.pipe);
    if (isDir) {
      const kids = node.children || [];
      kids.forEach((c, i) => walkNode(c, childPrefix, i === kids.length - 1));
      if (node.truncated) lines.push(childPrefix + glyph.last + '...');
    }
  }

  const children = root.children || [];
  children.forEach((c, i) => walkNode(c, '', i === children.length - 1));
  return lines;
}

/* ------------------------------------------------------------------ */
/* HTML renderer (browser view)                                        */
/* ------------------------------------------------------------------ */

function renderHtml({ root, stats, browserText }) {
  const safeJson = (obj) =>
    JSON.stringify(obj)
      .replace(/</g, '\\u003c')
      .replace(/>/g, '\\u003e')
      .replace(/&/g, '\\u0026');

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<title>${escapeHtmlAttr(root.name)} — Project Structure</title>
<style>
  :root {
    --bg: #0d1117; --panel: #161b22; --panel-2: #1c2128;
    --border: #30363d; --text: #c9d1d9; --muted: #8b949e;
    --accent: #58a6ff; --accent-hover: #79c0ff;
    --folder: #79c0ff; --highlight: #f0883e;
  }
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; }
  body {
    background: var(--bg); color: var(--text);
    font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
    font-size: 14px; min-height: 100vh;
  }
  .header {
    position: sticky; top: 0; z-index: 10;
    background: var(--panel); border-bottom: 1px solid var(--border);
    padding: 14px 22px; display: flex; align-items: center;
    gap: 14px; flex-wrap: wrap;
  }
  .header h1 {
    margin: 0; font-size: 15px; font-weight: 600;
    display: flex; align-items: center; gap: 8px;
    max-width: 50vw; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  }
  .stats { color: var(--muted); font-size: 12px; }
  .actions { margin-left: auto; display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
  button, input[type="search"] {
    background: var(--bg); color: var(--text);
    border: 1px solid var(--border); border-radius: 6px;
    padding: 6px 12px; font-size: 13px; cursor: pointer; font-family: inherit;
    transition: border-color .15s, color .15s, background .15s;
  }
  button:hover { border-color: var(--accent); color: var(--accent-hover); }
  button.primary { background: var(--accent); color: #0d1117; border-color: var(--accent); font-weight: 600; }
  button.primary:hover { background: var(--accent-hover); color: #0d1117; }
  input[type="search"] { cursor: text; width: 220px; outline: none; }
  input[type="search"]:focus { border-color: var(--accent); }
  .container { max-width: 1100px; margin: 0 auto; padding: 22px; }
  .tree {
    background: var(--panel); border: 1px solid var(--border);
    border-radius: 8px; padding: 14px 18px;
    font-family: 'SFMono-Regular', Consolas, 'Liberation Mono', Menlo, monospace;
    font-size: 13.5px; line-height: 1.75; overflow-x: auto;
  }
  ul.tree-list { list-style: none; margin: 0; padding-left: 0; }
  ul.tree-list ul {
    list-style: none; margin: 0; padding-left: 18px;
    border-left: 1px dashed var(--border); margin-left: 8px;
  }
  li.node { position: relative; padding: 1px 0; }
  .node-row {
    display: flex; align-items: center; gap: 6px;
    padding: 2px 6px; border-radius: 4px; user-select: none;
  }
  .node-row:hover { background: rgba(88, 166, 255, 0.08); }
  li.dir > .node-row { cursor: pointer; }
  .toggle {
    width: 14px; display: inline-flex; align-items: center; justify-content: center;
    color: var(--muted); font-size: 10px;
    transition: transform .15s ease; flex-shrink: 0;
  }
  li.dir.collapsed > .node-row .toggle { transform: rotate(-90deg); }
  li.file > .node-row .toggle { visibility: hidden; }
  .icon {
    flex-shrink: 0; display: inline-flex; width: 16px; justify-content: center;
    font-size: 12px;
  }
  .name { white-space: nowrap; }
  li.dir > .node-row .name { color: var(--folder); font-weight: 500; }
  li.collapsed > ul { display: none; }
  .badge {
    margin-left: 6px; font-size: 10px; color: var(--muted);
    background: rgba(139, 148, 158, 0.15); padding: 1px 7px;
    border-radius: 10px; font-family: -apple-system, sans-serif;
  }
  mark { background: var(--highlight); color: #0d1117; border-radius: 2px; padding: 0 2px; }
  .hidden { display: none !important; }
  .truncated {
    color: var(--muted); font-style: italic; padding-left: 22px;
  }
  .toast {
    position: fixed; bottom: 24px; left: 50%;
    transform: translateX(-50%) translateY(140px);
    background: var(--accent); color: #0d1117;
    padding: 10px 20px; border-radius: 8px;
    font-weight: 600; font-size: 13px;
    transition: transform .3s ease; z-index: 100;
    font-family: -apple-system, sans-serif;
  }
  .toast.show { transform: translateX(-50%) translateY(0); }
</style>
</head>
<body>

<div class="header">
  <h1><span>📁</span><span id="root-name"></span></h1>
  <span class="stats" id="stats"></span>
  <div class="actions">
    <input type="search" id="search" placeholder="Filter names…  (press /)" autocomplete="off">
    <button id="expand-all">Expand all</button>
    <button id="collapse-all">Collapse all</button>
    <button id="copy-btn" class="primary">Copy tree</button>
  </div>
</div>

<div class="container">
  <div class="tree" id="tree"></div>
</div>

<div class="toast" id="toast">Copied to clipboard</div>

<script>
const ROOT  = ${safeJson(root)};
const STATS = ${safeJson(stats)};
const TEXT  = ${safeJson(browserText)};

const treeEl    = document.getElementById('tree');
const searchEl  = document.getElementById('search');
const toastEl   = document.getElementById('toast');

document.getElementById('root-name').textContent = ROOT.name + '/';
document.getElementById('stats').textContent =
  STATS.dirs + ' folders · ' + STATS.files + ' files';

function escHtml(s) {
  return String(s).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}
function escAttr(s) { return escHtml(s); }

function renderNode(node) {
  const rawName = escAttr(node.name);
  const dispName = escHtml(node.name);

  if (node.type === 'file') {
    return '<li class="node file" data-name="' + rawName.toLowerCase() + '" data-raw="' + rawName + '">'
      + '<div class="node-row">'
      +   '<span class="toggle"></span>'
      +   '<span class="icon">📄</span>'
      +   '<span class="name">' + dispName + '</span>'
      + '</div>'
      + '</li>';
  }

  const kids = node.children || [];
  const badge = kids.length ? '<span class="badge">' + kids.length + '</span>' : '';
  const kidsHtml = kids.length
    ? '<ul>' + kids.map(renderNode).join('') + '</ul>'
    : '';
  const truncatedHtml = node.truncated
    ? '<div class="truncated">… (depth limit)</div>' : '';

  return '<li class="node dir" data-name="' + rawName.toLowerCase() + '" data-raw="' + rawName + '">'
    + '<div class="node-row">'
    +   '<span class="toggle">▾</span>'
    +   '<span class="icon">📁</span>'
    +   '<span class="name">' + dispName + '</span>'
    +   badge
    + '</div>'
    + kidsHtml
    + truncatedHtml
    + '</li>';
}

treeEl.innerHTML = '<ul class="tree-list">'
  + (ROOT.children || []).map(renderNode).join('')
  + '</ul>';

/* ---- toggle folders ---- */
treeEl.addEventListener('click', function (e) {
  const row = e.target.closest('.node-row');
  if (!row) return;
  const li = row.parentElement;
  if (!li.classList.contains('dir')) return;
  li.classList.toggle('collapsed');
});

/* ---- expand / collapse all ---- */
document.getElementById('expand-all').onclick = function () {
  treeEl.querySelectorAll('li.dir').forEach(function (li) {
    li.classList.remove('collapsed');
  });
};
document.getElementById('collapse-all').onclick = function () {
  treeEl.querySelectorAll('li.dir').forEach(function (li) {
    li.classList.add('collapsed');
  });
};

/* ---- search ---- */
function escapeRegex(s) { return s.replace(/[.*+?^\${}()|[\\]\\\\]/g, '\\\\$&'); }

function highlight(raw, q) {
  const esc = escHtml(raw);
  if (!q) return esc;
  const escQ = escHtml(q);
  const re = new RegExp('(' + escapeRegex(escQ) + ')', 'ig');
  return esc.replace(re, '<mark>$1</mark>');
}

function applyFilter(q) {
  const allLis = Array.prototype.slice.call(treeEl.querySelectorAll('li.node'));

  // reset
  allLis.forEach(function (li) {
    li.classList.remove('hidden', 'match');
    const nameEl = li.querySelector(':scope > .node-row .name');
    if (nameEl) nameEl.innerHTML = escHtml(li.dataset.raw);
  });

  if (!q) return;

  // mark direct matches (and their whole subtree)
  allLis.forEach(function (li) {
    if (li.dataset.name.indexOf(q) !== -1) {
      li.classList.add('match');
      li.querySelectorAll('li.node').forEach(function (d) { d.classList.add('match'); });
    }
  });

  // bottom-up: hide anything with no match and no visible descendants
  const reversed = allLis.slice().reverse();
  reversed.forEach(function (li) {
    const isMatch = li.classList.contains('match');
    const hasVisibleChild = !!li.querySelector(':scope > ul > li.node:not(.hidden)');
    if (!isMatch && !hasVisibleChild) li.classList.add('hidden');
  });

  // auto-expand dirs that contain visible children
  allLis.forEach(function (li) {
    if (!li.classList.contains('dir')) return;
    if (li.querySelector(':scope > ul > li.node:not(.hidden)')) {
      li.classList.remove('collapsed');
    }
  });

  // highlight matches
  allLis.forEach(function (li) {
    if (!li.classList.contains('match')) return;
    const nameEl = li.querySelector(':scope > .node-row .name');
    if (nameEl) nameEl.innerHTML = highlight(li.dataset.raw, q);
  });
}

searchEl.addEventListener('input', function () {
  applyFilter(searchEl.value.trim().toLowerCase());
});

// press "/" to focus search
document.addEventListener('keydown', function (e) {
  if (e.key === '/' && document.activeElement !== searchEl) {
    e.preventDefault();
    searchEl.focus();
  } else if (e.key === 'Escape' && document.activeElement === searchEl) {
    searchEl.value = '';
    applyFilter('');
    searchEl.blur();
  }
});

/* ---- copy button ---- */
function showToast(msg) {
  toastEl.textContent = msg;
  toastEl.classList.add('show');
  clearTimeout(showToast._t);
  showToast._t = setTimeout(function () { toastEl.classList.remove('show'); }, 1600);
}

document.getElementById('copy-btn').onclick = function () {
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(TEXT)
      .then(function () { showToast('Copied to clipboard'); })
      .catch(fallbackCopy);
  } else {
    fallbackCopy();
  }
};

function fallbackCopy() {
  const ta = document.createElement('textarea');
  ta.value = TEXT;
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.select();
  try { document.execCommand('copy'); showToast('Copied to clipboard'); }
  catch (e) { showToast('Copy failed'); }
  ta.remove();
}
</script>
</body>
</html>`;
}

function escapeHtmlAttr(s) {
  return String(s).replace(/[&<>"']/g, c =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/* ------------------------------------------------------------------ */
/* clipboard                                                           */
/* ------------------------------------------------------------------ */

function copyToClipboard(text) {
  const tmp = path.join(os.tmpdir(), `tree-${process.pid}-${Date.now()}.txt`);

  try {
    if (process.platform === 'win32') {
      fs.writeFileSync(tmp, text, 'utf8');
      const safe = tmp.replace(/'/g, "''");
      const ps = `Set-Clipboard -Value ([IO.File]::ReadAllText('${safe}', [Text.Encoding]::UTF8))`;
      execFileSync('powershell.exe',
        ['-NoProfile', '-NonInteractive', '-Command', ps],
        { stdio: 'ignore' });
    } else if (process.platform === 'darwin') {
      execFileSync('pbcopy', [], { input: text });
    } else {
      try { execFileSync('wl-copy', [], { input: text }); }
      catch { execFileSync('xclip', ['-selection', 'clipboard'], { input: text }); }
    }
    return true;
  } catch {
    return false;
  } finally {
    try { fs.unlinkSync(tmp); } catch {}
  }
}

/* ------------------------------------------------------------------ */
/* open browser                                                        */
/* ------------------------------------------------------------------ */

function openInBrowser(filePath) {
  try {
    if (process.platform === 'win32') {
      spawn('cmd', ['/c', 'start', '', filePath], { detached: true, stdio: 'ignore' }).unref();
    } else if (process.platform === 'darwin') {
      spawn('open', [filePath], { detached: true, stdio: 'ignore' }).unref();
    } else {
      spawn('xdg-open', [filePath], { detached: true, stdio: 'ignore' }).unref();
    }
    return true;
  } catch {
    return false;
  }
}

/* ------------------------------------------------------------------ */
/* helpers                                                             */
/* ------------------------------------------------------------------ */

function ask(question) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise(resolve => rl.question(question, a => { rl.close(); resolve(a.trim()); }));
}

function stripQuotes(s) { return s.replace(/^["']|["']$/g, ''); }

function colorize(lines) {
  return lines.map(l => (l.endsWith('/') ? `\x1b[34m${l}\x1b[0m` : l)).join('\n');
}

// On Windows, if the console code page isn't UTF-8 (65001) the box-drawing
// chars render as mojibake (e.g. "в”њ"). Detect this and fall back to ASCII.
function detectUnicodeSupport() {
  if (process.platform !== 'win32') return true;
  try {
    const out = execFileSync('chcp', [], {
      encoding: 'utf8', shell: true, stdio: ['ignore', 'pipe', 'ignore'],
    });
    const m = String(out).match(/(\d+)/);
    return !!(m && m[1] === '65001');
  } catch {
    return false;
  }
}

/* ------------------------------------------------------------------ */
/* main                                                                */
/* ------------------------------------------------------------------ */

(async function main() {
  const opts = parseArgs(process.argv.slice(2));

  let target = opts.target ? stripQuotes(opts.target) : null;

  if (!target) {
    const answer = await ask('Enter project path (leave empty to use the current path): ');
    target = stripQuotes(answer);
  }

  // Empty input → current working directory
  if (!target) target = '.';

  const abs = path.resolve(target);

  if (!fs.existsSync(abs)) {
    console.error(`Path does not exist: ${abs}`);
    process.exit(1);
  }
  if (!fs.statSync(abs).isDirectory()) {
    console.error(`Not a directory: ${abs}`);
    process.exit(1);
  }

  // Decide glyph set for the *terminal* output
  if (opts.ascii === null) {
    opts.ascii = !detectUnicodeSupport();
    if (opts.ascii && process.platform === 'win32') {
      console.error('\x1b[33mNote:\x1b[0m your console isn\'t UTF-8 — using ASCII tree chars.');
      console.error('      Run \x1b[36mchcp 65001\x1b[0m first (or pass \x1b[36m--unicode\x1b[0m) for the pretty tree.');
    }
  }

  const { root, stats, truncated } = buildTreeData(abs, opts);

  // Terminal text (may be ASCII on Windows)
  const consoleLines = renderTextLines(root, opts);
  const consoleText = consoleLines.join('\n');

  // Browser text — always Unicode, since browsers handle UTF-8 fine
  const browserText = renderTextLines(root, { ...opts, ascii: false }).join('\n');

  /* ---- console output --------------------------------------------- */
  console.log('');
  console.log(opts.color ? colorize(consoleLines) : consoleText);
  console.log('');
  if (truncated) {
    console.error('\x1b[33m! Output truncated at 5000 entries\x1b[0m');
  }

  /* ---- write text file -------------------------------------------- */
  if (opts.out) {
    fs.writeFileSync(path.resolve(opts.out), consoleText + '\n', 'utf8');
    console.error(`Text written to ${path.resolve(opts.out)}`);
  }

  /* ---- write HTML and open browser -------------------------------- */
  let htmlPath = null;
  if (opts.browser) {
    const html = renderHtml({ root, stats, browserText });
    htmlPath = opts.htmlOut
      ? path.resolve(opts.htmlOut)
      : path.join(os.tmpdir(), `proj-structure-${root.name}.html`);
    fs.writeFileSync(htmlPath, html, 'utf8');
    const ok = openInBrowser(htmlPath);
    if (!ok) console.error(`\x1b[33m! Could not open browser. HTML saved at: ${htmlPath}\x1b[0m`);
  }

  /* ---- clipboard -------------------------------------------------- */
  let copied = false;
  if (opts.copy) copied = copyToClipboard(browserText);

  /* ---- summary ---------------------------------------------------- */
  const summary = `${stats.dirs} folders, ${stats.files} files`;
  console.error(
    (opts.copy
      ? (copied ? '\x1b[32m✔ Copied to clipboard\x1b[0m'
                : '\x1b[33m! Clipboard unavailable\x1b[0m')
      : '\x1b[90m(copy skipped)\x1b[0m')
    + ` · ${summary}`
    + (htmlPath ? ` · \x1b[36m${htmlPath}\x1b[0m` : '')
  );
})().catch(err => {
  console.error(err);
  process.exit(1);
});