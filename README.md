# Ornate Jewels

Public shop + hidden admin page. No customer accounts, no payment: customers browse and order on WhatsApp.

## Run on your own computer
1. Install Node.js 18+ (nodejs.org). In this folder run:  `node server.js`
2. Shop: http://localhost:3000
3. Admin page: http://localhost:3000/ornate-admin-local   (there is NO /admin page)

## Your admin login (saved permanently)
The login is stored SCRAMBLED in `data/admin.json`. You never type it into the code or the terminal again.
Pick ONE way to create it the first time:
- **Easiest:** run `node server.js`, open the admin page, sign in with the test login (ID `admin123`, password `admin987`) and press **Change password**. Choose your own ID and password. Done.
- **With a .env file:** copy `.env.example` to `.env`, fill ADMIN_ID, ADMIN_PASS and ADMIN_PATH, start the server once. It saves them scrambled and then deletes ADMIN_PASS from `.env` (so no plain-text password stays on your computer).
- **From the terminal:** `node set-admin.js`

### Change the password whenever you like
Admin page > **Change password**. Type the current password, then the new one twice (10+ characters). The new password is your password from now on, it survives restarts, and your other devices are signed out. The old password stops working immediately.

### Forgot the password?
Run `node set-admin.js` (the server can keep running; it notices). On a live site: add the settings ADMIN_ID, ADMIN_PASS and ADMIN_FORCE_ENV=1 once, let it restart, sign in, change your password, then delete ADMIN_FORCE_ENV.

## Change the WhatsApp number
Open `public/index.html`, find `const CONFIG={WHATSAPP_NUMBER:'919426611305'};` near the top of the script, change the digits
(country code 91 + number, no + or spaces), save and refresh.

## Go live (free)
Follow DEPLOY.md. Security notes are in SECURITY.md.

## Wishlist and New Arrival
Visitors can tap the heart on any piece; the wishlist is kept in their browser (no login). In the admin, tick "New arrival" on a product to show a NEW ARRIVAL badge and a "New Arrivals" filter.
The logo is the file `public/logo.webp`; replace it (keep the name) to change the logo.
