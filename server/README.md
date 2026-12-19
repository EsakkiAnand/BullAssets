# The Bull Assets: website server and admin panel

A small Node.js server with no dependencies to install. It serves the public website from `../site`, the admin
panel at `/admin`, and the API both of them use. Data is stored in SQLite (built into Node), in `server/data/`.

## Deploy on Vercel

The site, admin panel and API all deploy as one Vercel project. Static files go to Vercel's CDN, and the API,
homepage and admin pages run as one serverless function (`api/index.js`). Data is kept in two services:

* **Turso** (hosted SQLite) for the database. Create a database at turso.tech (the free plan is enough), then copy
  its URL (`libsql://…`) and an auth token.
* **Vercel Blob** for uploaded photos. In the Vercel project, go to Storage, create a Blob store and connect it.
  That sets `BLOB_READ_WRITE_TOKEN` for you.

Steps:

1. Push this repository to GitHub and import it in Vercel. `vercel.json` already sets the build, output and routes,
   so leave Framework Preset as "Other".
2. In Project Settings → Environment Variables, add `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN` and `ADMIN_PASSWORD`
   (the first owner password: at least 10 characters with letters and a number; you choose a new one at first sign-in).
3. Connect a Blob store (Storage tab), then deploy.
4. Open `/admin` and sign in as **thebullassets01@gmail.com** with `ADMIN_PASSWORD`.

The first request creates the tables and loads the plots from `site/assets/data/plots.json`.

**Moving data from a local install:** put the Turso URL and token in a `.env` file (see `.env.example`), then run
`npm run db:import-local -- --yes`. This replaces the Turso database with `server/data/bullassets.db`, and copies any
locally uploaded photos to Blob if `BLOB_READ_WRITE_TOKEN` is in `.env` too.

## Run it locally

Needs **Node.js 22 or newer**.

```bash
npm install
npm start
```

Open `http://localhost:8080` (website) and `http://localhost:8080/admin` (admin panel). Locally the database is a
SQLite file in `server/data/` and photos go to `server/data/uploads/`. Set `TURSO_DATABASE_URL` in `.env` to work
against Turso instead.

## First sign-in

On the very first start the server creates the owner account for **thebullassets01@gmail.com**. Its password is
`ADMIN_PASSWORD` if set; otherwise a random one is printed in the log (and, locally, saved to `server/data/FIRST-LOGIN.txt`).
Sign in with it at `/admin`; you are asked to choose your own password straight away, and the file is deleted.

Forgot the password? Run this on your computer, with the Turso URL and token in `.env` for the live site:

```bash
npm run admin:reset-password -- thebullassets01@gmail.com
```

It prints a new temporary password.

## Admin roles

| Role | Can |
|---|---|
| Owner | Everything, including adding and removing admins. |
| Manager | Plots, statuses, prices, map outlines, enquiries, website content, activity log. |
| Sales | Dashboard, view plots and change their status, handle enquiries. |

The server checks every permission itself; hiding buttons in the panel is only a convenience.

## Settings (environment variables)

| Variable | Default | What it does |
|---|---|---|
| `TURSO_DATABASE_URL` | local file `server/data/bullassets.db` | The database. Required on Vercel (`libsql://…`). |
| `TURSO_AUTH_TOKEN` | none | Turso auth token. |
| `BLOB_READ_WRITE_TOKEN` | none (photos saved to `server/data/uploads`) | Set by Vercel when a Blob store is connected. |
| `ADMIN_EMAIL` | `thebullassets01@gmail.com` | E-mail of the first owner account (used only when there are no admins). |
| `ADMIN_PASSWORD` | random | First password of that account (you still choose a new one at first sign-in). |
| `ROUTING_PROVIDER` | picked from the keys below, else `osrm` | Road routing for Nearby places: `osrm`, `ors` or `google`. |
| `GOOGLE_ROUTES_API_KEY` | none | Google Routes API key: driving, **two-wheeler** and walking, the most realistic Indian travel times. Google only allows its routes on a Google map, so also set `googleMapsApiKey` in `site/assets/js/config.js`. |
| `ORS_API_KEY` | none | openrouteservice key (free plan): driving and walking. |
| `OSRM_DRIVE_URL`, `OSRM_WALK_URL` | public OSRM servers on OpenStreetMap data | Point to your own OSRM servers if you run them. |
| `PORT`, `HOST` | `8080`, `127.0.0.1` | Local server only. |
| `DATA_DIR` | `server/data` | Local database file and photos. |
| `COOKIE_SECURE` | `true` in production | `true` sends the sign-in cookie over HTTPS only. |
| `TRUST_PROXY` | on for Vercel | Set to `true` behind another reverse proxy so rate limits see real visitor IPs. |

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

The same code also runs as a plain Node server (`npm start` with `NODE_ENV=production`) on a VPS, Render, Railway
or Fly.io. Use Turso, or a persistent disk for the local SQLite file.

## Backups

On Vercel the data is in Turso (it keeps point-in-time backups; you can also export with `turso db shell <name> .dump`)
and the photos are in Vercel Blob. Locally, everything is in `server/data/`, which is excluded from git on purpose:
it holds customer details and password hashes.

## How live updates work

When an admin changes a plot (for example marks Plot 240 as sold), the server saves it, records it in the activity
log, and bumps a version number. Open copies of the website check that number every 20 seconds (and whenever the
tab comes back into view) and repaint the satellite map, 2D plan, 3D view, plot lists and counts with no reload.
The admin panel checks every 8 seconds, so changes by other admins and new enquiries show up on their own. Sold plots get a SOLD badge, lose their enquiry buttons, and the server refuses
enquiries for them. Hidden plots disappear from the website.
