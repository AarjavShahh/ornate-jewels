// Reads the optional ".env" file next to server.js (plain KEY=value lines, # = comment).
// Real environment settings (e.g. on Render) always win over the file. No dependencies.
const fs = require('fs'), path = require('path');
const file = path.join(__dirname, '.env'), keys = [];
try {
  for (const line of fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const m = /^\s*([A-Za-z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (!m || line.trim().startsWith('#') || m[1] in process.env) continue;
    process.env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2'); keys.push(m[1]);
  }
} catch {}
module.exports = { file, keys };
