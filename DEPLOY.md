# Put Ornate Jewels online for free (no card needed)

On your own computer the admin login is saved by `node set-admin.js`. On Render the settings below are used instead (the saved file is never uploaded).

Free services used: GitHub (code + your data), Render (runs the site), UptimeRobot (keeps it awake). About 45 minutes.

## 1. GitHub: two repositories
1. Create a free account at github.com.
2. New repository `ornate-jewels` (the code). Upload everything from this folder EXCEPT the `data` folder
   (Add file > Upload files; include the `public` and `private` folders).
3. New repository `ornate-data`: PRIVATE, tick "Add a README file". Your products and photos are saved here automatically.
   (If you used an earlier version, delete `users.json` from this repository. Customer accounts no longer exist.)
4. Profile > Settings > Developer settings > Personal access tokens > Fine-grained tokens > Generate new token:
   - Repository access: only `ornate-data`;  Permissions > Contents: Read and write
   - Longest expiry offered. Copy the token (github_pat_...) and put the expiry date in your calendar.

## 2. Render: run the website
1. Create a free account at render.com (sign in with GitHub).
2. New > Web Service > the `ornate-jewels` repository. Runtime Node, Build Command `npm install`, Start Command `node server.js`, Instance Type Free.
3. Add Environment Variables (the server refuses to start live without ADMIN_PATH and SESSION_SECRET, and without ADMIN_ID/ADMIN_PASS on the very first start):
   - ADMIN_ID     = your admin login name (not "admin"). FIRST START ONLY.
   - ADMIN_PASS   = a long password, 14+ characters, not used anywhere else. FIRST START ONLY.
   - ADMIN_PATH   = your secret admin address, e.g. /ornate-office-k7x2m9qa4z  (letters, digits, dashes; 12+ characters; invent your own)
   - SESSION_SECRET = 30+ random characters (typing random keys is fine)
   - GITHUB_TOKEN = token from step 1.4
   - GITHUB_REPO  = yourgithubname/ornate-data
   After the first start your login is saved (scrambled) in your private `ornate-data` repository. From then on change the password in the admin page (Change password); it is remembered after every restart and redeploy, and the ADMIN_PASS setting is ignored. You may delete ADMIN_PASS from Render once the site works.
4. Create Web Service. Render shows your address, e.g. https://ornate-jewels.onrender.com
5. Add one more variable SITE_URL = that address (no slash at the end). Save; it redeploys.
6. Your admin page is YOUR-ADDRESS + ADMIN_PATH. Bookmark it. Never share or post it.

## 3. Keep it awake
Free Render sites sleep after ~15 minutes without visitors and need about a minute to wake. Prevent that:
uptimerobot.com (free) > New monitor > HTTP(s) > https://YOUR-ADDRESS/healthz > every 5 minutes.

## 4. Test
- Open the address: collection visible with no sign-in. "Order on WhatsApp" opens WhatsApp to your number.
- /admin must show "Not found". Your secret admin address shows the sign-in.
- Add a product with a photo, then refresh the shop. Within a minute `store.json` appears in `ornate-data`.

## 5. Get found on Google (free)
1. search.google.com/search-console > Add property > URL prefix > your address.
2. Pick "HTML tag". Paste the meta tag it gives you into `public/index.html` inside <head> (edit on GitHub), commit, wait for Render to redeploy, click Verify.
3. Sitemaps > submit `sitemap.xml`.  URL Inspection > your home address > Request indexing.
4. Create a free Google Business Profile for Ornate Jewels; put the website in your Instagram bio.
Listing takes days to weeks.

## Later
- WhatsApp number: edit CONFIG in `public/index.html`.
- Change the admin password: admin page > Change password (signs your other devices out).
- Forgot it? Add ADMIN_FORCE_ENV=1 plus ADMIN_ID and ADMIN_PASS in Render once, sign in, change the password, then delete ADMIN_FORCE_ENV.
- Want to sign out every device at once? Change SESSION_SECRET in Render.
- Backup: every save is a commit in `ornate-data`.
