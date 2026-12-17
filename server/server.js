/**
 * The Bull Assets: website + admin panel server.
 *
 *   node server.js            (or: npm start)
 *
 * Serves the public website from ../site, the admin panel at /admin, the JSON API at /api,
 * and uploaded images at /uploads. Data lives in a SQLite file under ./data (see README.md).
 *
 * Settings (environment variables, all optional):
 *   PORT            default 8080
 *   HOST            default 127.0.0.1 (0.0.0.0 when NODE_ENV=production)
 *   DATA_DIR        default ./data  (database and uploaded images; back this folder up)
 *   ADMIN_EMAIL     e-mail of the first owner account, created on first start
 *   ADMIN_PASSWORD  its first password (otherwise one is generated and printed once)
 *   COOKIE_SECURE   "true" to mark the session cookie Secure (default: true in production)
 *   TRUST_PROXY     "true" when running behind a reverse proxy (uses X-Forwarded-For)
 */
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { openDb, bumpPlots, setMeta, getSite, logActivity } from "./src/db.js";
import * as auth from "./src/auth.js";
import { HttpError, sendJson, parseCookies, clientIp, safeJoin, serveFile, notFound, setNotFoundPage, broadcast } from "./src/http.js";
import { handlePublic } from "./src/routes-public.js";
import { handleAdmin } from "./src/routes-admin.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const prod = process.env.NODE_ENV === "production";
const config = {
  port: Number(process.env.PORT) || 8080,
  host: process.env.HOST || (prod ? "0.0.0.0" : "127.0.0.1"),
  siteDir: path.resolve(here, "../site"),
  dataDir: path.resolve(here, process.env.DATA_DIR || "data"),
  secureCookies: process.env.COOKIE_SECURE ? process.env.COOKIE_SECURE === "true" : prod,
  trustProxy: process.env.TRUST_PROXY === "true"
};
config.uploadsDir = path.join(config.dataDir, "uploads");
fs.mkdirSync(config.uploadsDir, { recursive: true });

const db = openDb(path.join(config.dataDir, "bullassets.db"), config.siteDir);
setNotFoundPage(path.join(config.siteDir, "404.html"));
await ensureFirstAdmin();

/* ---------- First owner account ---------- */

async function ensureFirstAdmin() {
  if (db.prepare("SELECT COUNT(*) n FROM admins").get().n) return;
  const email = (process.env.ADMIN_EMAIL || "thebullassets01@gmail.com").trim().toLowerCase();
  const given = process.env.ADMIN_PASSWORD;
  const password = given || auth.randomPassword();
  if (given && auth.passwordProblem(given, email)) {
    console.error("ADMIN_PASSWORD is too weak: " + auth.passwordProblem(given, email));
    process.exit(1);
  }
  db.prepare("INSERT INTO admins (email, name, role, pass_hash, must_change, created_at) VALUES (?, ?, 'owner', ?, 1, ?)")
    .run(email, "The Bull Assets", await auth.hashPassword(password), Date.now());
  logActivity(db, null, "user.create", `Owner account ${email} created on first start`, { entity: "admin" });
  if (!given) {
    const note = path.join(config.dataDir, "FIRST-LOGIN.txt");
    fs.writeFileSync(note, `Admin panel first sign-in\n\nE-mail:    ${email}\nPassword:  ${password}\n\nYou will be asked to choose a new password. This file is deleted once you do.\n`, { mode: 0o600 });
    console.log("\n  Admin account created: " + email + "\n  Temporary password:    " + password + "\n  (also saved in " + note + ")\n");
  }
}

/* ---------- Live updates ---------- */

function plotsChanged(geometry) {
  const v = bumpPlots(db, geometry);
  broadcast("public", "plots", { v, geometry: !!geometry });
  broadcast("admin", "plots", { v, geometry: !!geometry });
}
function siteChanged() {
  const v = Date.now();
  setMeta(db, "siteVersion", v);
  broadcast("public", "site", { v });
  broadcast("admin", "site", { v });
}
function notifyAdmins(event, data) { broadcast("admin", event, data); }

/* ---------- Headers ---------- */

const BASE_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "X-Frame-Options": "SAMEORIGIN",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()"
};
const ADMIN_CSP = [
  "default-src 'self'",
  "script-src 'self' https://maps.googleapis.com",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com",
  "img-src 'self' data: blob: https://server.arcgisonline.com https://*.googleapis.com https://*.gstatic.com https://*.google.com",
  "connect-src 'self' https://maps.googleapis.com",
  "frame-ancestors 'none'", "base-uri 'self'", "form-action 'self'", "object-src 'none'"
].join("; ");

function escAttr(s) { return String(s).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;"); }

/** index.html gets its search description from the admin panel. */
function pageTransform(txt) {
  const site = getSite(db);
  const d = escAttr(site.seo.description);
  return txt
    .replace(/(<meta name="description" content=")[^"]*(")/, `$1${d}$2`)
    .replace(/(<meta property="og:description" content=")[^"]*(")/, `$1${d}$2`);
}

/* ---------- Request handling ---------- */

function sessionOf(req) {
  const token = parseCookies(req)[auth.COOKIE];
  const s = token ? auth.readSession(db, token) : null;
  return s ? { ...s, token } : null;
}

function redirect(res, to) {
  res.writeHead(302, { Location: to, "Cache-Control": "no-store" });
  res.end();
}

function serveStatic(req, res, url) {
  let p = url.pathname;
  const ext = path.extname(p).toLowerCase();

  // Admin pages: the dashboard shell is only served to a signed-in admin.
  if (p === "/admin") return redirect(res, "/admin/");
  if (p.startsWith("/admin/")) {
    res.setHeader("Content-Security-Policy", ADMIN_CSP);
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("X-Robots-Tag", "noindex, nofollow");
    if (p === "/admin/" || p === "/admin/index.html") {
      const s = sessionOf(req);
      if (!s) return redirect(res, "/admin/login");
      return serveFile(req, res, path.join(config.siteDir, "admin/index.html"), "no-store");
    }
    if (p === "/admin/login" || p === "/admin/login.html") {
      const s = sessionOf(req);
      if (s && !s.admin.must_change) return redirect(res, "/admin/");
      return serveFile(req, res, path.join(config.siteDir, "admin/login.html"), "no-store");
    }
  }

  if (p.startsWith("/uploads/")) {
    const f = safeJoin(config.uploadsDir, p.slice("/uploads".length));
    if (!f || !/\.(webp|jpg|png)$/.test(f)) return notFound(res);
    return serveFile(req, res, f, "public, max-age=2592000, immutable");
  }

  if (p.endsWith("/")) p += "index.html";
  // Never serve dotfiles, the server's own notes, or editor backups.
  if (/\/\.|\.md$|~$/.test(p)) return notFound(res);
  const f = safeJoin(config.siteDir, p);
  if (!f) return notFound(res);
  let cache = "public, max-age=604800";
  if (ext === "" || ext === ".html" || p.endsWith("index.html")) cache = "no-cache";
  else if (/\.(js|css|json|webmanifest|xml|txt)$/.test(p)) cache = "no-cache"; // always revalidate, so changes show at once
  else if (/\.pdf$/.test(p)) cache = "public, max-age=86400";
  const transform = p === "/index.html" ? pageTransform : null;
  return serveFile(req, res, f, cache, transform);
}

const server = http.createServer(async (req, res) => {
  for (const [k, val] of Object.entries(BASE_HEADERS)) res.setHeader(k, val);
  let url;
  try {
    url = new URL(req.url, "http://localhost");
  } catch {
    res.writeHead(400);
    return res.end();
  }
  const ip = clientIp(req, config.trustProxy);
  try {
    if (url.pathname.startsWith("/api/")) {
      // Changes must come from this site's own pages.
      if (!["GET", "HEAD", "OPTIONS"].includes(req.method)) {
        const origin = req.headers.origin;
        const host = req.headers["x-forwarded-host"] || req.headers.host;
        if (origin && host && new URL(origin).host !== host) throw new HttpError(403, "Cross-site request refused.");
      }
      const ctx = { req, res, db, url, ip, config, plotsChanged, siteChanged, notifyAdmins };
      if (url.pathname.startsWith("/api/public/")) return await handlePublic(ctx);
      if (url.pathname.startsWith("/api/admin/")) {
        const s = sessionOf(req);
        if (s) Object.assign(ctx, { admin: s.admin, session: s.session, token: s.token });
        const out = await handleAdmin(ctx);
        // Once the first owner picks a password, the note with the temporary one is removed.
        if (url.pathname === "/api/admin/password" && res.statusCode === 200) fs.rm(path.join(config.dataDir, "FIRST-LOGIN.txt"), { force: true }, () => {});
        return out;
      }
      throw new HttpError(404, "Not found.");
    }
    if (req.method !== "GET" && req.method !== "HEAD") throw new HttpError(405, "Method not allowed.");
    return serveStatic(req, res, url);
  } catch (err) {
    if (res.headersSent) return res.end();
    if (err instanceof HttpError) {
      const extra = { ...err.extra };
      const headers = extra.retryAfter ? { "Retry-After": String(extra.retryAfter) } : {};
      return sendJson(res, err.status, { error: err.message, ...extra }, headers);
    }
    console.error(new Date().toISOString(), req.method, url.pathname, err);
    return sendJson(res, 500, { error: "Something went wrong on the server. Please try again." });
  }
});

server.requestTimeout = 60000;
server.headersTimeout = 20000;
server.listen(config.port, config.host, () => {
  console.log(`The Bull Assets server running at http://${config.host === "0.0.0.0" ? "localhost" : config.host}:${config.port}`);
  console.log(`  Website:      /\n  Admin panel:  /admin\n  Data folder:  ${config.dataDir}`);
});

function shutdown() {
  server.close();
  try { db.close(); } catch { /* already closed */ }
  process.exit(0);
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
