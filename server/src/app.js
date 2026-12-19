/**
 * The request handler shared by the local Node server (server/server.js) and the Vercel function
 * (api/index.js). It serves the JSON API, the admin pages (only to a signed-in admin), the homepage
 * with its search description from the admin panel, and, when running locally, every other static file.
 *
 * Settings (environment variables):
 *   TURSO_DATABASE_URL  libsql://… on Vercel; default file:server/data/bullassets.db (a local SQLite file)
 *   TURSO_AUTH_TOKEN    Turso database token (not needed for a local file)
 *   BLOB_READ_WRITE_TOKEN  set automatically when a Vercel Blob store is connected; uploads go there
 *   ADMIN_EMAIL         e-mail of the first owner account, created when the database has no admins
 *   ADMIN_PASSWORD      its first password (otherwise one is generated and printed in the log)
 *   COOKIE_SECURE       "true" to mark the session cookie Secure (default: true in production)
 *   TRUST_PROXY         "true" behind a reverse proxy (always on for Vercel)
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { openDb, bumpPlots, setMeta, getSite, logActivity } from "./db.js";
import * as auth from "./auth.js";
import { BRAND, DEFAULT_SITE } from "./defaults.js";
import { HttpError, sendJson, parseCookies, clientIp, safeJoin, serveFile, notFound, setNotFoundPage } from "./http.js";
import { handlePublic } from "./routes-public.js";
import { handleAdmin } from "./routes-admin.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../..");
const onVercel = !!process.env.VERCEL;
const prod = process.env.NODE_ENV === "production" || onVercel;

export const config = {
  siteDir: path.join(root, "site"),
  dataDir: path.resolve(root, "server", process.env.DATA_DIR || "data"),
  dbUrl: process.env.TURSO_DATABASE_URL || "",
  dbToken: process.env.TURSO_AUTH_TOKEN || undefined,
  secureCookies: process.env.COOKIE_SECURE ? process.env.COOKIE_SECURE === "true" : prod,
  trustProxy: onVercel || process.env.TRUST_PROXY === "true",
  // On Vercel the static files are served by its CDN; the function only renders the pages below.
  serveAllStatic: !onVercel
};
config.uploadsDir = path.join(config.dataDir, "uploads");
if (!config.dbUrl) {
  if (onVercel) throw new Error("Set TURSO_DATABASE_URL and TURSO_AUTH_TOKEN in the Vercel project settings.");
  config.dbUrl = "file:" + path.join(config.dataDir, "bullassets.db").replace(/\\/g, "/");
}
setNotFoundPage(path.join(config.siteDir, "404.html"));

/* ---------- Start-up (once per server, or once per Vercel instance) ---------- */

let ready = null;
export function getDb() {
  if (!ready) {
    ready = (async () => {
      const db = await openDb({ url: config.dbUrl, authToken: config.dbToken, siteDir: config.siteDir });
      await ensureFirstAdmin(db);
      return db;
    })().catch((e) => { ready = null; throw e; });
  }
  return ready;
}

async function ensureFirstAdmin(db) {
  if ((await db.get("SELECT COUNT(*) n FROM admins")).n) return;
  const email = (process.env.ADMIN_EMAIL || DEFAULT_SITE.contact.email).trim().toLowerCase();
  const given = process.env.ADMIN_PASSWORD;
  if (given && auth.passwordProblem(given, email)) throw new Error("ADMIN_PASSWORD is too weak: " + auth.passwordProblem(given, email));
  const password = given || auth.randomPassword();
  const r = await db.run("INSERT OR IGNORE INTO admins (email, name, role, pass_hash, must_change, created_at) VALUES (?, ?, 'owner', ?, 1, ?)",
    email, BRAND.company, await auth.hashPassword(password), Date.now());
  if (!r.changes) return; // another instance created it first
  await logActivity(db, null, "user.create", `Owner account ${email} created on first start`, { entity: "admin" });
  if (given) return;
  console.log("\n  Admin account created: " + email + "\n  Temporary password:    " + password + "\n");
  if (!onVercel) {
    const note = path.join(config.dataDir, "FIRST-LOGIN.txt");
    fs.mkdirSync(config.dataDir, { recursive: true });
    fs.writeFileSync(note, `Admin panel first sign-in\n\nE-mail:    ${email}\nPassword:  ${password}\n\nYou will be asked to choose a new password. This file is deleted once you do.\n`, { mode: 0o600 });
  }
}

/* ---------- Change tracking (pages poll /api/public/version and /api/admin/version) ---------- */

const plotsChanged = (db) => (geometry) => bumpPlots(db, geometry);
const siteChanged = (db) => () => setMeta(db, "siteVersion", Date.now());

/* ---------- Headers ---------- */

const BASE_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "X-Frame-Options": "SAMEORIGIN",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()"
};
export const ADMIN_CSP = [
  "default-src 'self'",
  "script-src 'self' https://maps.googleapis.com",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com",
  "img-src 'self' data: blob: https://*.public.blob.vercel-storage.com https://server.arcgisonline.com https://*.googleapis.com https://*.gstatic.com https://*.google.com",
  "connect-src 'self' https://maps.googleapis.com",
  "frame-ancestors 'none'", "base-uri 'self'", "form-action 'self'", "object-src 'none'"
].join("; ");

function escAttr(s) { return String(s).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;"); }

/* ---------- Request handling ---------- */

async function sessionOf(db, req) {
  const token = parseCookies(req)[auth.COOKIE];
  const s = token ? await auth.readSession(db, token) : null;
  return s ? { ...s, token } : null;
}

function redirect(res, to) {
  res.writeHead(302, { Location: to, "Cache-Control": "no-store" });
  res.end();
}

async function serveStatic(db, req, res, p) {
  const ext = path.extname(p).toLowerCase();

  // Admin pages: the dashboard shell is only served to a signed-in admin.
  if (p === "/admin") return redirect(res, "/admin/");
  if (p.startsWith("/admin/")) {
    res.setHeader("Content-Security-Policy", ADMIN_CSP);
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("X-Robots-Tag", "noindex, nofollow");
    if (p === "/admin/" || p === "/admin/index.html") {
      if (!(await sessionOf(db, req))) return redirect(res, "/admin/login");
      return serveFile(req, res, path.join(config.siteDir, "admin/index.html"), "no-store");
    }
    if (p === "/admin/login" || p === "/admin/login.html") {
      const s = await sessionOf(db, req);
      if (s && !s.admin.must_change) return redirect(res, "/admin/");
      return serveFile(req, res, path.join(config.siteDir, "admin/login.html"), "no-store");
    }
  }

  // The homepage gets its search description from the admin panel.
  if (p === "/" || p === "/index.html") {
    const site = await getSite(db);
    const d = escAttr(site.seo.description);
    const transform = (txt) => txt
      .replace(/(<meta name="description" content=")[^"]*(")/, `$1${d}$2`)
      .replace(/(<meta property="og:description" content=")[^"]*(")/, `$1${d}$2`);
    return serveFile(req, res, path.join(config.siteDir, "index.html"), "no-cache", transform);
  }

  if (!config.serveAllStatic) return notFound(res);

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
  if (ext === "" || ext === ".html") cache = "no-cache";
  else if (/\.(js|css|json|webmanifest|xml|txt)$/.test(p)) cache = "no-cache"; // always revalidate, so changes show at once
  else if (/\.pdf$/.test(p)) cache = "public, max-age=86400";
  return serveFile(req, res, f, cache);
}

export async function handle(req, res) {
  for (const [k, val] of Object.entries(BASE_HEADERS)) res.setHeader(k, val);
  let url;
  try {
    url = new URL(req.url, "http://localhost");
  } catch {
    res.writeHead(400);
    return res.end();
  }
  // Vercel rewrites pass the original path as ?__p= (see vercel.json).
  let p = url.pathname;
  const forwarded = url.searchParams.get("__p");
  if (onVercel && forwarded && forwarded.startsWith("/")) {
    p = forwarded;
    url.searchParams.delete("__p");
    url = new URL(p + (url.search || ""), "http://localhost");
  }
  const ip = clientIp(req, config.trustProxy);
  try {
    const db = await getDb();
    if (p.startsWith("/api/")) {
      // Changes must come from this site's own pages.
      if (!["GET", "HEAD", "OPTIONS"].includes(req.method)) {
        const origin = req.headers.origin;
        const host = req.headers["x-forwarded-host"] || req.headers.host;
        if (origin && host && new URL(origin).host !== host) throw new HttpError(403, "Cross-site request refused.");
      }
      const ctx = { req, res, db, url, ip, config, plotsChanged: plotsChanged(db), siteChanged: siteChanged(db) };
      if (p.startsWith("/api/public/")) return await handlePublic(ctx);
      if (p.startsWith("/api/admin/")) {
        const s = await sessionOf(db, req);
        if (s) Object.assign(ctx, { admin: s.admin, session: s.session, token: s.token });
        const out = await handleAdmin(ctx);
        // Once the first owner picks a password, the local note with the temporary one is removed.
        if (!onVercel && p === "/api/admin/password" && res.statusCode === 200) fs.rm(path.join(config.dataDir, "FIRST-LOGIN.txt"), { force: true }, () => {});
        return out;
      }
      throw new HttpError(404, "Not found.");
    }
    if (req.method !== "GET" && req.method !== "HEAD") throw new HttpError(405, "Method not allowed.");
    return await serveStatic(db, req, res, p);
  } catch (err) {
    if (res.headersSent) return res.end();
    if (err instanceof HttpError) {
      const extra = { ...err.extra };
      const headers = extra.retryAfter ? { "Retry-After": String(extra.retryAfter) } : {};
      return sendJson(res, err.status, { error: err.message, ...extra }, headers);
    }
    console.error(new Date().toISOString(), req.method, p, err);
    return sendJson(res, 500, { error: "Something went wrong on the server. Please try again." });
  }
}
