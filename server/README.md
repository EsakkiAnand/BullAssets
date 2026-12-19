# The Bull Assets: website server and admin panel

One small Node.js codebase serves the public website from `../site`, the admin panel at `/admin`, and the API both of
them use. It runs in two places:

* **Cloudflare Workers** for the live site (free plan), with **D1** (Cloudflare's SQLite) for the database and
  **Workers KV** for uploaded photos. Entry point: `worker/index.js`, settings: `wrangler.jsonc`.
* **Your computer** for development (`npm start`), with a SQLite file and photos in `server/data/`.

## Deploy on Cloudflare (free plan)

Everything below fits Cloudflare's free plan, which also allows commercial sites, and needs no payment card.
You need a free Cloudflare account. Run the commands in this folder's parent (the repository root).

1. **Sign in** (opens your browser once):

   ```bash
   npm install
   npx wrangler login
   ```

2. **Create the database and the photo store**, then paste the ids they print into `wrangler.jsonc`
   (`database_id` and the KV `id`):

   ```bash
   npx wrangler d1 create bullassets
   npx wrangler kv namespace create UPLOADS
   ```

3. **Set the password pepper**, a secret mixed into every admin password hash. Paste a long random value when asked
   (for example the output of `node -e "console.log(crypto.randomBytes(32).toString('base64url'))"`).
   Keep a copy somewhere safe and **never change it**: changing it invalidates every admin password.

   ```bash
   npx wrangler secret put PASSWORD_PEPPER
   ```

4. **Copy your data** (plots, prices, website content, nearby places, enquiries, admins and photos) from
   `server/data/` to Cloudflare. Admins still on the old password format get a temporary password, printed at the
   end; sign in once with `npm start` first to keep your current password instead.

   ```bash
   npm run cf:import-local -- --yes
   ```

   (Starting from an empty database instead? Skip this: the first request creates the tables and the plots, and
   the owner account's temporary password is printed in the Worker's log: `npx wrangler tail`.)

5. **Deploy**:

   ```bash
   npm run cf:deploy
   ```

   It prints the address, `https://bullassets.<your-account>.workers.dev`. To use your own domain, add it in the
   Cloudflare dashboard (Workers & Pages → bullassets → Settings → Domains & Routes).

Deploy again after every change with `npm run cf:deploy`. Or connect the GitHub repository in the dashboard
(Workers & Pages → bullassets → Settings → Build) so every push to `main` deploys itself.

**Testing locally in the Cloudflare runtime:** put `PASSWORD_PEPPER=<anything>` in a `.dev.vars` file, copy your
data with `npm run cf:import-local -- --yes --local`, then `npm run cf:dev` and open `http://localhost:8787`.

### What fits in the free plan

| Limit (free plan) | This site |
|---|---|
| 100,000 Worker requests a day | Pages, images and scripts come from the CDN and don't count. Each visit uses a few requests, plus one every 30 seconds while the page is open and visible. |
| 10 ms of CPU per request | Plot lists are built by the database, and password checks use a fast hash with a secret pepper (see `server/src/auth.js`). |
| D1: 5 GB, 5 million rows read a day | A first visit reads about 2,500 rows (a few thousand visits a day); repeat requests are answered from Cloudflare's cache once the site is on your own domain. |
| KV: 1 GB, 1,000 writes a day | One write per uploaded photo. |

## Run it locally

Needs **Node.js 22 or newer**.

```bash
npm install
npm start
```

Open `http://localhost:8080` (website) and `http://localhost:8080/admin` (admin panel). Locally the database is a
SQLite file in `server/data/` and photos go to `server/data/uploads/`.

## First sign-in

On the very first start the server creates the owner account for **thebullassets01@gmail.com**. Its password is
`ADMIN_PASSWORD` if set; otherwise a random one is printed in the log (and, locally, saved to `server/data/FIRST-LOGIN.txt`).
Sign in with it at `/admin`; you are asked to choose your own password straight away, and the file is deleted.

Forgot the password? Run one of these on your computer. Each prints a new temporary password:

```bash
npm run cf:reset-password -- thebullassets01@gmail.com      # the live site on Cloudflare
npm run admin:reset-password -- thebullassets01@gmail.com   # the local copy
```

## Admin roles

| Role | Can |
|---|---|
| Owner | Everything, including adding and removing admins. |
| Manager | Plots, statuses, prices, map outlines, enquiries, website content, activity log. |
| Sales | Dashboard, view plots and change their status, handle enquiries. |

The server checks every permission itself; hiding buttons in the panel is only a convenience.

## Settings (environment variables)

On Cloudflare, secrets (the pepper and API keys) are set with `npx wrangler secret put NAME`, and plain settings in
`vars` in `wrangler.jsonc`. Locally they come from the environment or a `.env` file.

| Variable | Default | What it does |
|---|---|---|
| `PASSWORD_PEPPER` | none | Secret mixed into password hashes. Required on Cloudflare (`wrangler secret put`); never change it. |
| `ADMIN_EMAIL` | `thebullassets01@gmail.com` | E-mail of the first owner account (used only when there are no admins). |
| `ADMIN_PASSWORD` | random | First password of that account (you still choose a new one at first sign-in). |
| `ROUTING_PROVIDER` | picked from the keys below, else `osrm` | Road routing for Nearby places: `osrm`, `ors` or `google`. |
| `GOOGLE_ROUTES_API_KEY` | none | Google Routes API key: driving, **two-wheeler** and walking, the most realistic Indian travel times. Google only allows its routes on a Google map, so also set `googleMapsApiKey` in `site/assets/js/config.js`. |
| `ORS_API_KEY` | none | openrouteservice key (free plan): driving and walking. |
| `OSRM_DRIVE_URL`, `OSRM_WALK_URL` | public OSRM servers on OpenStreetMap data | Point to your own OSRM servers if you run them. |
| `PORT`, `HOST` | `8080`, `127.0.0.1` | Local server only. |
| `DATA_DIR` | `server/data` | Local database file and photos. |
| `COOKIE_SECURE` | `true` in production (always on Cloudflare) | Local server only: `true` sends the sign-in cookie over HTTPS only. |
| `TRUST_PROXY` | off | Local server only: `true` behind a reverse proxy so rate limits see real visitor IPs. |

## Nearby places and routes

Admin panel → **Nearby places**: add schools, hospitals, the bus stand, the town centre and other landmarks, with
their exact position (click the map, drag the pin, or paste coordinates or a Google Maps link). When a place is saved,
the server asks the routing service for the real road route from the project (the latitude and longitude in
**Website content → Location**) in every travel mode the service supports, and stores the distance, travel time and
route line. The website shows the places as cards around the satellite map; clicking one draws the route.

Visitors never trigger a routing request, so the service is called only when an admin saves or recalculates a place.
If the project location changes, routes are hidden on the website until you press **Recalculate routes**.

Without any key the routes come from OSRM on OpenStreetMap data (driving and walking). For two-wheeler routes and
the most realistic travel times in India, add a Google Routes API key (and a Google Maps key for the map itself).

## Hosting elsewhere

The same code also runs as a plain Node server (`npm start` with `NODE_ENV=production`) on any VPS or Node host
with a persistent disk for `server/data/`.

## Backups

On Cloudflare the data is in D1, which keeps 7 days of history you can restore to (`npx wrangler d1 time-travel`);
export a copy any time with `npx wrangler d1 export bullassets --remote --output backup.sql`. Photos are in the
UPLOADS KV namespace. Locally, everything is in `server/data/`, which is excluded from git on purpose: it holds
customer details and password hashes.

## How live updates work

When an admin changes a plot (for example marks Plot 240 as sold), the server saves it, records it in the activity
log, and bumps a version number. Open copies of the website check that number every 30 seconds (and whenever the
tab comes back into view) and repaint the satellite map, 2D plan, 3D view, plot lists and counts with no reload.
The admin panel checks every 8 seconds, so changes by other admins and new enquiries show up on their own. Sold plots get a SOLD badge, lose their enquiry buttons, and the server refuses
enquiries for them. Hidden plots disappear from the website.
