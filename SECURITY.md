# Security and privacy review (Ornate Jewels)

## What the site collects
Nothing about customers. No accounts, no cookies for visitors, no analytics, no forms. The wishlist is saved only in the visitor's own browser (localStorage, a list of product ids); it never reaches the server. Customers talk to you on WhatsApp.
The only personal data is the admin login, kept as settings in Render (never in the code or GitHub).
Footer phone numbers are public on purpose.

## Protections in place
- Encryption in transit: HTTPS comes from Render; the server sends HSTS and marks the login cookie Secure.
- Admin separated and hidden: own page at a secret address, not linked, not in sitemap/robots, noindex headers.
  The admin API lives under that address too. The old /admin, /login, /api/login etc. all return 404.
  The admin code is not in the public page, and the file is not downloadable.
- Login: password compared with scrypt in constant time, 5 failures = 15 minute lock, 0.6 second delay per failure,
  12-hour signed session cookie (HttpOnly, SameSite=Strict, valid only under the admin path).
- Fail closed: on Render the server will not start with default/missing credentials or a weak admin path.
- Attacks: all text is escaped (tested with a script-injection product name), strict Content-Security-Policy with
  one-time script nonces, JSON size limits, server re-validates and rebuilds all saved data, path traversal tests pass.
- Images: JPEG only, checked, random file names; photos are re-encoded in the browser, which removes GPS/EXIF data.
- Privacy of visitors: fonts are hosted on your own site, so visitors' browsers do not contact Google.
- Public API exposes only the catalogue. Errors reveal no details. No secrets in the repo (.gitignore, env settings).
- Data storage: your catalogue lives in a PRIVATE GitHub repo accessed with a token limited to that one repo.
  Encryption at rest is provided by GitHub/Render; I could not verify their current terms from here. The catalogue is
  public information anyway.

- Admin login: stored only as a salted scrypt hash (never the password) in data/admin.json (and in your private GitHub data repo on a live site, so it survives restarts). It can be changed in the admin page: the current password must be re-entered, the new one needs 10+ characters, and wrong attempts are rate-limited. Changing it signs out every other device, because the key that signs login cookies is derived from the password hash.
- The cookie-signing key is kept apart from the password file and is never uploaded to GitHub (SESSION_SECRET on a live host, data/session.key on your computer).
- .env: if you type ADMIN_PASS in .env for the first start, it is hashed and the plain-text line is removed from .env. A stale password left in .env afterwards is ignored.
- Videos: MP4/WebM only (file contents are checked, not just the name), 15 MB limit, max 2, random file names, only the admin can upload.

## Honest limits
- A secret address is not a lock. The password is the lock. Use a long, unique password; never reuse it.
- One shared admin login, no two-factor. Sessions cannot be cancelled one by one; changing SESSION_SECRET logs everyone out.
- The GitHub token expires; renew it before then or saving to GitHub stops (the site keeps showing the last saved data).
- Free hosting has no firewall/DDoS protection beyond what Render provides.
- Test credentials (admin123 / admin987) appeared in a chat. Never use them live.
