// Set or RESET the admin login. It is saved in data/admin.json and remembered every time you start the server.
//   node set-admin.js            (asks you questions)
//   node set-admin.js --id shopowner --pass "a long password" --path /my-private-page-7f3k9q2x     (no questions)
// Running it again at any time replaces the old login and signs everyone out. (You can also change the password inside the admin page.)
require('./loadenv');
const fs = require('fs'), path = require('path'), crypto = require('crypto'), readline = require('readline');
const DATA = process.env.DATA_DIR || path.join(__dirname, 'data'), FILE = path.join(DATA, 'admin.json');
const norm = s => String(s || '').replace(/\s/g, '');
let old = {}; try { old = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch {}
const argv = process.argv.slice(2), arg = n => { const i = argv.indexOf('--' + n); return i >= 0 ? argv[i + 1] : undefined; };

const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: !!process.stdin.isTTY });
const lines = rl[Symbol.asyncIterator](); rl.muted = false;
rl._writeToOutput = s => { if (rl.muted) rl.output.write(/[\r\n]/.test(s) ? s : '*'); else rl.output.write(s); };   // show * instead of the password
async function ask(q, hidden) {
  process.stdout.write(q); rl.muted = !!hidden;
  const r = await lines.next(); rl.muted = false;
  if (!process.stdin.isTTY) process.stdout.write('\n');
  return r.done ? '' : r.value;
}
const okPath = p => /^\/[A-Za-z0-9-]{12,80}$/.test(p);
const suggest = () => '/office-' + crypto.randomBytes(7).toString('hex');
const fail = m => { console.error('\n' + m + '\n'); process.exit(1); };

(async () => {
  let id = arg('id'), pw = arg('pass'), p = arg('path');
  if (id === undefined) {
    console.log('\nOrnate Jewels: set the admin login\n(spaces and capital letters are ignored in the ID; spaces are ignored in the password)\n');
    id = await ask(`Admin ID${old.id ? ' [Enter keeps "' + old.id + '"]' : ''}: `);
    if (!norm(id) && old.id) id = old.id;
    pw = await ask('New password (at least 10 characters): ', true);
    const again = await ask('Type the password again: ', true);
    if (pw !== again) fail('The two passwords are different. Nothing was changed.');
    const cur = old.path || '/ornate-admin-local';
    p = await ask(`Secret admin page address [Enter keeps "${cur}", type "auto" to make a random one]: `);
    p = !norm(p) ? cur : norm(p).toLowerCase() === 'auto' ? suggest() : norm(p);
  }
  id = norm(id).toLowerCase(); pw = norm(pw); p = norm(p || old.path || '/ornate-admin-local').replace(/\/+$/, '');
  if (!/^[a-z0-9._-]{4,40}$/.test(id)) fail('The ID must be 4 to 40 letters, digits, dot, dash or underscore. Nothing was changed.');
  if (pw.length < 10) fail('The password must be at least 10 characters. Nothing was changed.');
  if (!okPath(p)) fail('The address must look like /my-private-page-7f3k9q2x (12 to 80 letters, digits or dashes, starting with /). Nothing was changed.');
  const salt = crypto.randomBytes(16);
  fs.mkdirSync(DATA, { recursive: true });
  fs.writeFileSync(FILE, JSON.stringify({ id, salt: salt.toString('hex'), hash: crypto.scryptSync(pw, salt, 32).toString('hex'), path: p,
    updated: new Date().toISOString() }, null, 1));
  rl.close();
  console.log(`\nSaved. Your admin login is remembered from now on (stored scrambled in data/admin.json).\nAdmin ID: ${id}\nAdmin page: http://localhost:3000${p}\nStart the website with:  node server.js\n`);
})();
