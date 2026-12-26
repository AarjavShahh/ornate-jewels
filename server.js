// Ornate Jewels server: public storefront + hidden admin page. No dependencies (Node 18+).
// Data lives in ./data and, when GITHUB_TOKEN + GITHUB_REPO are set, is also saved to a private GitHub repo (free hosting).
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const ENVFILE = require('./loadenv');           // reads the optional .env file
const E = process.env, PORT = E.PORT || 3000, PUB = path.join(__dirname, 'public'), PRIV = path.join(__dirname, 'private');
const DATA = E.DATA_DIR || path.join(__dirname, 'data'), UP = path.join(DATA, 'uploads');
const HOSTED = !!(E.RENDER || E.NODE_ENV === 'production');
if (HOSTED && !(E.ADMIN_PATH && E.SESSION_SECRET)) { console.error('Set ADMIN_PATH and SESSION_SECRET before going live.'); process.exit(1); }
const norm = v => String(v || '').replace(/\s/g, '');
let AC = null, AP = '', TEST = false, KEY = null, ADMIN_ID, HID, checkPw;
// Private key that signs login cookies. Never stored in GitHub. (On a live host it comes from SESSION_SECRET.)
let SECRET_BASE = E.SESSION_SECRET;
if (!SECRET_BASE) {
  const f = path.join(DATA, 'session.key'); fs.mkdirSync(DATA, { recursive: true });
  try { SECRET_BASE = fs.readFileSync(f, 'utf8').trim(); } catch {}
  if (!SECRET_BASE) { SECRET_BASE = crypto.randomBytes(32).toString('hex'); fs.writeFileSync(f, SECRET_BASE); }
}
const GH = { token: E.GITHUB_TOKEN, repo: E.GITHUB_REPO, branch: E.GITHUB_BRANCH || 'main', api: E.GITHUB_API || 'https://api.github.com' };
const useGH = !!(GH.token && GH.repo);
fs.mkdirSync(UP, { recursive: true });

// ---------- storage (disk + optional private GitHub repo) ----------
const ghUrl = p => `${GH.api}/repos/${GH.repo}/contents/${p}`;
const ghHead = a => ({ Authorization: 'Bearer ' + GH.token, 'User-Agent': 'ornate-jewels', Accept: a });
async function ghRead(p) {
  const r = await fetch(`${ghUrl(p)}?ref=${GH.branch}`, { headers: ghHead('application/vnd.github.raw+json') });
  if (r.status === 404) return null; if (!r.ok) throw new Error(`GitHub read ${p} failed: ${r.status}`);
  return Buffer.from(await r.arrayBuffer());
}
let queue = Promise.resolve();
const ghWrite = (p, buf) => { queue = queue.then(async () => {
  const g = await fetch(`${ghUrl(p)}?ref=${GH.branch}`, { headers: ghHead('application/vnd.github+json') });
  const sha = g.ok ? (await g.json()).sha : undefined;
  const w = await fetch(ghUrl(p), { method: 'PUT', headers: ghHead('application/vnd.github+json'), body: JSON.stringify({ message: 'update ' + p, content: buf.toString('base64'), branch: GH.branch, sha }) });
  if (!w.ok) console.error('GitHub write failed', p, w.status);
}).catch(e => console.error('GitHub error:', e.message)); };
const ghDelete = p => { queue = queue.then(async () => {
  const g = await fetch(`${ghUrl(p)}?ref=${GH.branch}`, { headers: ghHead('application/vnd.github+json') }); if (!g.ok) return;
  const d = await fetch(ghUrl(p), { method: 'DELETE', headers: ghHead('application/vnd.github+json'), body: JSON.stringify({ message: 'remove ' + p, sha: (await g.json()).sha, branch: GH.branch }) });
  if (!d.ok) console.error('GitHub delete failed', p, d.status);
}).catch(e => console.error('GitHub error:', e.message)); };
const removeFile = rel => { try { fs.unlinkSync(path.join(DATA, rel)); } catch {} if (useGH) ghDelete(rel); };
const put = (rel, buf) => { const f = path.join(DATA, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, buf); if (useGH) ghWrite(rel, Buffer.from(buf)); };
async function load(rel, fallback) {
  if (useGH) { const b = await ghRead(rel); if (b) return b.toString(); }
  const f = path.join(DATA, rel); return fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : fallback;
}
let store;

// ---------- security helpers ----------
const salt = crypto.randomBytes(16), h = s => crypto.scryptSync(s, salt, 32), sleep = ms => new Promise(r => setTimeout(r, ms));
function applyCreds() {
  if (AC) { ADMIN_ID = AC.id; const hp = Buffer.from(AC.hash, 'hex'), sl = Buffer.from(AC.salt, 'hex'); checkPw = pw => crypto.timingSafeEqual(crypto.scryptSync(pw, sl, 32), hp); TEST = false; }
  else { ADMIN_ID = 'admin123'; const hp = h('admin987'); checkPw = pw => crypto.timingSafeEqual(h(pw), hp); TEST = true; }
  HID = h(ADMIN_ID);
  KEY = crypto.createHmac('sha256', SECRET_BASE).update(AC ? AC.hash + AC.salt : 'test-login').digest();   // a new password = a new key = every old login is signed out
}
const makeCreds = (id, pw) => { const sl = crypto.randomBytes(16); return { id, salt: sl.toString('hex'), hash: crypto.scryptSync(pw, sl, 32).toString('hex'), path: AP, updated: new Date().toISOString() }; };
const adminFile = () => path.join(DATA, 'admin.json');
let credMtime = 0;
function refreshCreds() {        // notices `node set-admin.js` without a restart (local disk only)
  if (useGH) return;
  try { const m = fs.statSync(adminFile()).mtimeMs; if (m !== credMtime) { credMtime = m; AC = JSON.parse(fs.readFileSync(adminFile(), 'utf8')); applyCreds(); } } catch {}
}
function saveCreds(id, pw) { AC = makeCreds(id, pw); put('admin.json', JSON.stringify(AC, null, 1)); try { credMtime = fs.statSync(adminFile()).mtimeMs; } catch {} applyCreds(); }
function stripEnvPassword() {    // remove the plain-text password from .env once it is safely stored
  try { if (!ENVFILE.keys.includes('ADMIN_PASS')) return;
    const t = fs.readFileSync(ENVFILE.file, 'utf8').split(/\r?\n/).map(l => /^\s*ADMIN_PASS\s*=/.test(l) ? '# ADMIN_PASS removed: your password is now stored scrambled in data/admin.json. Change it in the admin page.' : l).join('\n');
    fs.writeFileSync(ENVFILE.file, t); console.log('Removed ADMIN_PASS from .env (it is now stored scrambled).'); } catch {}
}
const mac = b => crypto.createHmac('sha256', KEY).update(b).digest();
const sign = d => { const b = Buffer.from(JSON.stringify(d)).toString('base64url'); return b + '.' + mac(b).toString('base64url'); };
const verify = t => { try { const [b, m] = String(t).split('.'); if (!crypto.timingSafeEqual(mac(b), Buffer.from(m, 'base64url'))) return null; const d = JSON.parse(Buffer.from(b, 'base64url')); return d.exp > Date.now() ? d : null; } catch { return null; } };
const cookie = req => Object.fromEntries((req.headers.cookie || '').split(';').map(c => c.trim().split('=')).filter(a => a[0]));
const isAdmin = req => (verify(cookie(req).oj_sid) || {}).role === 'admin';
const fails = new Map();
const locked = (k, max) => { const f = fails.get(k); return !!f && f.n >= max && f.until > Date.now(); };
const strike = k => { const f = fails.get(k) || { n: 0, until: 0 }; if (f.until <= Date.now()) f.n = 0; f.n++; f.until = Date.now() + 15 * 60e3; fails.set(k, f); };
const body = (req, max) => new Promise((ok, no) => { let n = 0; const b = [];
  req.on('data', c => { n += c.length; if (n > max) { no(new Error('too large')); req.destroy(); } else b.push(c); }); req.on('end', () => ok(Buffer.concat(b).toString())); });
const rawBody = (req, max) => new Promise((ok, no) => { let n = 0; const b = [];
  req.on('data', c => { n += c.length; if (n > max) { no(new Error('too large')); req.destroy(); } else b.push(c); }); req.on('end', () => ok(Buffer.concat(b))); });
const str = (v, n) => String(v ?? '').slice(0, n);
function clean(d) {                    // never trust the browser: rebuild the store object
  const s = d.settings || {}, out = { settings: { brand: str(s.brand, 60) || 'Ornate Jewels', tagline: str(s.tagline, 140),
    instagram: /^https:\/\//.test(s.instagram) ? str(s.instagram, 200) : '', about: str(s.about, 1000) }, products: [],
    videos: Array.isArray(d.videos) ? d.videos.filter(v => /^\/videos\/[a-f0-9]+\.(mp4|webm)$/.test(v)).slice(0, 2) : ((store && store.videos) || []) };
  for (const p of (Array.isArray(d.products) ? d.products : []).slice(0, 500)) out.products.push({
    id: str(p.id, 30).replace(/[^a-z0-9]/gi, '') || crypto.randomBytes(5).toString('hex'), name: str(p.name, 90), category: str(p.category, 40),
    price: Math.max(0, Number(p.price) || 0), description: str(p.description, 1500),
    images: (Array.isArray(p.images) ? p.images : []).filter(i => /^\/uploads\/[a-f0-9]+\.jpg$/.test(i)).slice(0, 4), featured: !!p.featured, soldOut: !!p.soldOut, newArrival: !!p.newArrival });
  return out;
}

// ---------- pages (real title/description/product data for search engines) ----------
const X = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const siteOf = req => (E.SITE_URL || ((req.headers['x-forwarded-proto'] || 'http') + '://' + req.headers.host)).replace(/\/$/, '');
function page(req, pid) {
  const base = siteOf(req), st = store.settings, b = st.brand || 'Ornate Jewels', pr = pid && store.products.find(p => p.id === pid);
  const title = pr ? `${pr.name} | ${b}` : `${b} | Handcrafted Jewellery, Order on WhatsApp`;
  const desc = (pr ? `${pr.name} - Rs. ${pr.price}. ${pr.description}` : `${st.tagline || ''} Browse handcrafted jewellery by ${b} and order on WhatsApp.`).trim().slice(0, 300);
  const url = base + (pr ? '/p/' + pr.id : '/'), img = pr && pr.images[0] ? base + pr.images[0] : base + '/logo.webp';
  const prod = p => ({ '@type': 'Product', name: p.name, description: p.description, category: p.category, url: base + '/p/' + p.id, ...(p.images[0] ? { image: base + p.images[0] } : {}),
    brand: { '@type': 'Brand', name: b }, offers: { '@type': 'Offer', price: p.price, priceCurrency: 'INR', availability: 'https://schema.org/' + (p.soldOut ? 'OutOfStock' : 'InStock') } });
  const ld = pr ? { '@context': 'https://schema.org', ...prod(pr) } : { '@context': 'https://schema.org', '@graph': [
    { '@type': 'Store', name: b, url: base, logo: base + '/logo.webp', sameAs: st.instagram ? [st.instagram] : [] },
    { '@type': 'ItemList', itemListElement: store.products.map((p, i) => ({ '@type': 'ListItem', position: i + 1, item: prod(p) })) }] };
  const list = (pr ? [pr] : store.products).map(p => `<li><a href="/p/${X(p.id)}">${X(p.name)}</a> - Rs. ${p.price} (${X(p.category)}) ${X(p.description)}</li>`).join('');
  return fs.readFileSync(path.join(PUB, 'index.html'), 'utf8')
    .replace(/<title>.*?<\/title>/, () => `<title>${X(title)}</title>`)
    .replace(/<meta name="description"[^>]*>/, () => `<meta name="description" content="${X(desc)}">`)
    .replace(/<meta property="og:title"[^>]*>/, () => `<meta property="og:title" content="${X(title)}">`)
    .replace(/<meta property="og:description"[^>]*>/, () => `<meta property="og:description" content="${X(desc)}">`)
    .replace('</head>', () => `<link rel="canonical" href="${X(url)}">\n<meta property="og:url" content="${X(url)}">${img ? `\n<meta property="og:image" content="${X(img)}">` : ''}\n<script type="application/ld+json">${JSON.stringify(ld).replace(/</g, '\\u003c')}</script>\n</head>`)
    .replace('<div id="root"></div>', () => `<div id="root"><h1>${X(pr ? pr.name : b)}</h1><p>${X(st.tagline)}</p><ul>${list}</ul></div>`);
}

const TYPES = { '.webp': 'image/webp', '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };
const SEC = { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY', 'Cross-Origin-Opener-Policy': 'same-origin', 'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=()' };
const send = (res, code, body, headers = {}) => { const o = typeof body === 'object';
  res.writeHead(code, { 'Content-Type': o ? 'application/json' : 'text/plain; charset=utf-8', ...SEC, ...headers }); res.end(o ? JSON.stringify(body) : body); };

function serveVideo(req, res, file) {
  const st = fs.statSync(file), type = file.endsWith('.webm') ? 'video/webm' : 'video/mp4', m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
  const base = { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Cache-Control': 'public, max-age=31536000, immutable', ...SEC };
  if (m && (m[1] || m[2])) {
    const a = m[1] ? +m[1] : Math.max(0, st.size - +m[2]), b = m[1] && m[2] ? Math.min(+m[2], st.size - 1) : st.size - 1;
    if (a > b || a >= st.size) { res.writeHead(416, { 'Content-Range': `bytes */${st.size}`, ...SEC }); return res.end(); }
    res.writeHead(206, { ...base, 'Content-Range': `bytes ${a}-${b}/${st.size}`, 'Content-Length': b - a + 1 }); return fs.createReadStream(file, { start: a, end: b }).pipe(res);
  }
  res.writeHead(200, { ...base, 'Content-Length': st.size }); fs.createReadStream(file).pipe(res);
}
const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://x'), p = url.pathname, POST = req.method === 'POST';
    const fwd = req.headers['x-forwarded-for'], ip = fwd ? fwd.split(',').pop().trim() : req.socket.remoteAddress;
    const secure = req.headers['x-forwarded-proto'] === 'https', NS = { 'Cache-Control': 'no-store' };
    if (secure) Object.assign(SEC, { 'Strict-Transport-Security': 'max-age=31536000' });
    const html = (code, txt, extra = {}) => { const n = crypto.randomBytes(16).toString('base64');
      send(res, code, txt.replace(/<script>/g, `<script nonce="${n}">`), { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store',
        'Content-Security-Policy': `default-src 'none'; script-src 'nonce-${n}'; style-src 'unsafe-inline'; font-src 'self'; img-src 'self' data:; media-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`, ...extra }); };

    if (p === '/healthz') return send(res, 200, 'ok');
    if (p === '/robots.txt') return send(res, 200, `User-agent: *\nAllow: /\nSitemap: ${siteOf(req)}/sitemap.xml\n`);
    if (p === '/sitemap.xml') { const b = siteOf(req);
      return send(res, 200, `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n<url><loc>${b}/</loc></url>\n${store.products.map(x => `<url><loc>${b}/p/${X(x.id)}</loc></url>`).join('\n')}\n</urlset>\n`, { 'Content-Type': 'application/xml; charset=utf-8' }); }
    if (p === '/api/store' && req.method === 'GET') return send(res, 200, store, NS);       // the ONLY public data API

    // ----- hidden admin area: page + API all live under the secret path -----
    if (p === AP || p.startsWith(AP + '/')) {
      const r = p.slice(AP.length), ck = `Path=${AP}; HttpOnly; SameSite=Strict${secure ? '; Secure' : ''}`;
      if ((r === '' || r === '/') && req.method === 'GET') return html(200, fs.readFileSync(path.join(PRIV, 'admin.html'), 'utf8'), { 'X-Robots-Tag': 'noindex, nofollow, noarchive' });
      if (r === '/api/me') { refreshCreds(); const ok = isAdmin(req); return send(res, 200, { admin: ok, testLogin: ok && TEST, id: ok ? ADMIN_ID : undefined }, NS); }
      if (r === '/api/login' && POST) {
        if (locked('a' + ip, 5)) return send(res, 429, { error: 'locked' });
        const d = JSON.parse(await body(req, 2000));
        refreshCreds();
        const okId = crypto.timingSafeEqual(h(norm(str(d.id, 60)).toLowerCase()), HID), okPw = checkPw(norm(str(d.password, 100)));
        if (okId && okPw) { fails.delete('a' + ip);
          return send(res, 200, { ok: true }, { 'Set-Cookie': `oj_sid=${sign({ role: 'admin', exp: Date.now() + 12 * 36e5 })}; ${ck}; Max-Age=43200` }); }
        strike('a' + ip); await new Promise(r => setTimeout(r, 600)); return send(res, 401, { error: 'bad credentials' });
      }
      if (r === '/api/logout' && POST) return send(res, 200, { ok: true }, { 'Set-Cookie': `oj_sid=; ${ck}; Max-Age=0` });
      if (r === '/api/store' && POST) {
        if (!isAdmin(req)) return send(res, 401, { error: 'login required' });
        const oldVideos = store.videos || []; store = clean(JSON.parse(await body(req, 3e6)));
      oldVideos.filter(v => !store.videos.includes(v)).forEach(v => removeFile(v.slice(1)));       // delete removed videos from disk/GitHub
      put('store.json', JSON.stringify(store, null, 1)); return send(res, 200, { ok: true });
      }
      if (r === '/api/password' && POST) {                          // change the admin ID / password from inside the admin page
        if (!isAdmin(req)) return send(res, 401, { error: 'login required' });
        if (locked('p' + ip, 5)) return send(res, 429, { error: 'Too many wrong attempts. Try again in 15 minutes.' });
        refreshCreds();
        const d = JSON.parse(await body(req, 3000)), cur = norm(str(d.current, 100)), npw = norm(str(d.newPassword, 100)), nid = norm(str(d.newId || ADMIN_ID, 60)).toLowerCase();
        if (!checkPw(cur)) { strike('p' + ip); await sleep(600); return send(res, 403, { error: 'Your current password is not correct.' }); }
        fails.delete('p' + ip);
        if (!/^[a-z0-9._-]{4,40}$/.test(nid)) return send(res, 400, { error: 'The ID must be 4 to 40 letters, digits, dot, dash or underscore.' });
        if (npw.length < 10) return send(res, 400, { error: 'The new password must be at least 10 characters.' });
        if (npw === cur) return send(res, 400, { error: 'The new password must be different from the current one.' });
        if (npw.toLowerCase() === nid || /^(admin987|admin123|password123|1234567890)$/i.test(npw)) return send(res, 400, { error: 'That password is too easy to guess. Choose another.' });
        saveCreds(nid, npw);                                        // saved scrambled, effective immediately, survives restarts
        return send(res, 200, { ok: true }, { 'Set-Cookie': `oj_sid=${sign({ role: 'admin', exp: Date.now() + 12 * 36e5 })}; ${ck}; Max-Age=43200` });   // this device stays signed in, all others are signed out
      }
      if (r === '/api/video' && POST) {
        if (!isAdmin(req)) return send(res, 401, { error: 'login required' });
        if ((store.videos || []).length >= 2) return send(res, 400, { error: 'Maximum 2 videos. Remove one first.' });
        const buf = await rawBody(req, 15 * 1024 * 1024);
        const mp4 = buf.length > 12 && buf.toString('latin1', 4, 8) === 'ftyp', webm = buf.length > 4 && buf[0] === 0x1A && buf[1] === 0x45 && buf[2] === 0xDF && buf[3] === 0xA3;
        if (!mp4 && !webm) return send(res, 400, { error: 'Please upload an MP4 or WebM video.' });
        const name = crypto.randomBytes(12).toString('hex') + (webm ? '.webm' : '.mp4'); put('videos/' + name, buf); return send(res, 200, { url: '/videos/' + name });
      }
      if (r === '/api/upload' && POST) {
        if (!isAdmin(req)) return send(res, 401, { error: 'login required' });
        const m = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(JSON.parse(await body(req, 4e6)).data || ''); if (!m) return send(res, 400, { error: 'JPEG only' });
        const buf = Buffer.from(m[1], 'base64'); if (buf[0] !== 0xFF || buf[1] !== 0xD8) return send(res, 400, { error: 'not a JPEG' });
        const name = crypto.randomBytes(12).toString('hex') + '.jpg'; put('uploads/' + name, buf); return send(res, 200, { url: '/uploads/' + name });
      }
      return send(res, 404, 'Not found');
    }

    if (req.method !== 'GET') return send(res, 405, 'Method not allowed');
    if (p === '/') return html(200, page(req));
    const pm = /^\/p\/([a-z0-9]+)$/i.exec(p);
    if (pm) { const ok = store.products.some(x => x.id === pm[1]); return html(ok ? 200 : 404, page(req, ok ? pm[1] : null)); }
    let file;
    if (/^\/uploads\/[a-f0-9]+\.jpg$/.test(p)) {
      file = path.join(UP, path.basename(p));
      if (!fs.existsSync(file) && useGH) { const b = await ghRead('uploads/' + path.basename(p)); if (b) fs.writeFileSync(file, b); }
    } else if (/^\/fonts\/[a-z0-9-]+\.woff2$/.test(p)) file = path.join(PUB, p);
    else if (p === '/logo.webp') file = path.join(PUB, 'logo.webp');
    else if (/^\/videos\/[a-f0-9]+\.(mp4|webm)$/.test(p)) {
      file = path.join(DATA, 'videos', path.basename(p));
      if (!fs.existsSync(file) && useGH) { const b = await ghRead('videos/' + path.basename(p)); if (b) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, b); } }
      if (!fs.existsSync(file)) return send(res, 404, 'Not found');
      return serveVideo(req, res, file);                       // supports seeking (Range requests)
    }
    else return send(res, 404, 'Not found');
    if (!fs.existsSync(file)) return send(res, 404, 'Not found');
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)], 'Cache-Control': p === '/logo.webp' ? 'public, max-age=86400' : 'public, max-age=31536000, immutable', ...SEC }); fs.createReadStream(file).pipe(res);
  } catch (e) { send(res, 400, { error: 'bad request' }); }
});

(async () => {
  store = JSON.parse(await load('store.json', fs.readFileSync(path.join(__dirname, 'seed.json'), 'utf8'))); store.videos = store.videos || [];
  // Admin login order: saved login (data/admin.json, also in the private GitHub data repo on a live site)
  //                    > first-time ADMIN_ID / ADMIN_PASS from .env or settings (saved scrambled, once) > test login (local only)
  try { const raw = await load('admin.json', null); AC = raw ? JSON.parse(raw) : null; } catch { AC = null; }
  if (AC && !(AC.id && AC.hash && AC.salt)) AC = null;
  AP = (E.ADMIN_PATH || (AC && AC.path) || '/ornate-admin-local').replace(/\/+$/, '');
  if (!/^\/[A-Za-z0-9-]{12,80}$/.test(AP)) { console.error('ADMIN_PATH must look like /my-private-page-7f3k9q2x (12+ letters, digits or dashes).'); process.exit(1); }
  if (norm(E.ADMIN_ID) && norm(E.ADMIN_PASS) && (!AC || E.ADMIN_FORCE_ENV === '1')) {
    if (norm(E.ADMIN_PASS).length < 10) { console.error('ADMIN_PASS is too short. Use at least 10 characters.'); process.exit(1); }
    saveCreds(norm(E.ADMIN_ID).toLowerCase(), norm(E.ADMIN_PASS));
    console.log('Admin login saved (stored scrambled). It is now remembered; change it any time in the admin page.' + (E.ADMIN_FORCE_ENV === '1' ? '\nADMIN_FORCE_ENV was used: remove it from your settings now.' : ''));
    stripEnvPassword();
  }
  if (!AC && HOSTED) { console.error('Set ADMIN_ID and ADMIN_PASS (first start only) before going live.'); process.exit(1); }
  try { credMtime = fs.statSync(adminFile()).mtimeMs; } catch {}
  applyCreds();
  if (TEST) console.warn('NOTE: using the TEST login (admin123 / admin987). Sign in and use "Change password", or run: node set-admin.js');
  server.listen(PORT, '0.0.0.0', () => console.log(`Ornate Jewels running on port ${PORT} (${useGH ? 'data synced to GitHub' : 'data on local disk only'}).\nAdmin page: ${AP}`));
})().catch(e => { console.error('Startup failed:', e.message); process.exit(1); });
