# The Bull Assets: website server and admin panel

A small Node.js server with no dependencies to install. It serves the public website from `../site`, the admin
panel at `/admin`, and the API both of them use. Data is stored in SQLite (built into Node), in `server/data/`.

## Run it

Needs **Node.js 22.13 or newer**.

```bash
cd server
npm start
```

Open `http://localhost:8080` (website) and `http://localhost:8080/admin` (admin panel).

## First sign-in

On the very first start the server creates the owner account for **thebullassets01@gmail.com** with a random
temporary password. The password is printed in the console and saved to `server/data/FIRST-LOGIN.txt`.
Sign in with it at `/admin`; you are asked to choose your own password straight away, and the file is deleted.

Forgot the password? On the server run:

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
| `PORT` | `8080` | Port to listen on. |
| `HOST` | `127.0.0.1` (`0.0.0.0` when `NODE_ENV=production`) | Address to listen on. |
| `DATA_DIR` | `server/data` | Where the database and uploaded photos are kept. |
| `ADMIN_EMAIL` | `thebullassets01@gmail.com` | E-mail of the first owner account (used only on the first start). |
| `ADMIN_PASSWORD` | random | Set a first password instead of a random one (you still choose a new one at first sign-in). |
| `COOKIE_SECURE` | `true` in production | `true` sends the sign-in cookie over HTTPS only. Keep it on whenever the site uses HTTPS. |
| `TRUST_PROXY` | off | Set to `true` behind a reverse proxy (Nginx, Caddy, a host's load balancer) so rate limits see real visitor IPs. |

## Hosting

Static hosts (Netlify, GitHub Pages) can't run this. Use any host that runs Node.js with a **persistent disk**:
a VPS with Nginx or Caddy in front for HTTPS, Render or Railway with a mounted disk, Fly.io with a volume,
or cPanel's "Setup Node.js App". Start command: `npm start` in the `server` folder, with `NODE_ENV=production`.

## Backups

Everything (plots, prices, enquiries, admins, activity log, website content and uploaded photos) is in
`server/data/`. Back up that folder regularly. It is excluded from git on purpose: it holds customer details and
password hashes.

## How live updates work

When an admin changes a plot (for example marks Plot 240 as sold), the server saves it, records it in the activity
log, and pushes an update over Server-Sent Events. Every open copy of the website repaints the satellite map,
2D plan, 3D view, plot lists and counts within a second, with no reload; pages also check every 30 seconds in case
the live connection drops. Sold plots get a SOLD badge, lose their enquiry buttons, and the server refuses
enquiries for them. Hidden plots disappear from the website.
