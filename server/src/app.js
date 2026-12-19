/**
 * The request handler shared by the local Node server (server/server.js) and the Cloudflare Worker
 * (worker/index.js). It serves the JSON API, uploaded images, the admin pages (only to a signed-in
 * admin) and the homepage with its search description from the admin panel. Locally it also serves
 * every other file in site/; on Cloudflare those come straight from the CDN.
 *
 * Settings common to both (environment variables; Cloudflare: wrangler.jsonc vars and secrets):
 *   PASSWORD_PEPPER  secret mixed into every password hash; set it once and never change it
 *   ADMIN_EMAIL      e-mail of the first owner account, created when the database has no admins
 *   ADMIN_PASSWORD   its first password (otherwise one is generated and printed in the log)
 * The platform-specific ones are listed in platform-node.js and worker/index.js.
 */
import { openDb, bumpPlots, setMeta, getSite, logActivity } from "./db.js";
import * as auth from "./auth.js";
import { BRAND, DEFAULT_SITE } from "./defaults.js";
import { HttpError, sendJson, parseCookies, notFound, setNotFoundPage } from "./http.js";
import { showPrices } from "./routes-public.js";
import { handlePublic } from "./routes-public.js";
import { handleAdmin } from "./routes-admin.js";
import { platform, UPLOAD_NAME } from "./platform.js";

/* ---------- Start-up (once per server, or once per Worker instance) ---------- */

let ready = null;
export function getDb() {
  if (!ready) {
    ready = (async () => {
      const db = await openDb();
      await ensureFirstAdmin(db);
      setNotFoundPage(await platform().readSiteFile("404.html"));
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
  const note = platform().firstLoginNote;
  if (note) note.write(`Admin panel first sign-in\n\nE-mail:    ${email}\nPassword:  ${password}\n\nYou will be asked to choose a new password. This file is deleted once you do.\n`);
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
  "img-src 'self' data: blob: https://server.arcgisonline.com https://*.googleapis.com https://*.gstatic.com https://*.google.com",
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

async function sendPage(req, res, rel, transform) {
  const txt = await platform().readSiteFile(rel);
  if (txt == null) return notFound(res);
  const out = transform ? transform(txt) : txt;
  res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
  res.end(req.method === "HEAD" ? undefined : out);
}

async function serveUpload(req, res, p) {
  const name = p.slice("/uploads/".length);
  const f = UPLOAD_NAME.test(name) ? await platform().uploads.get(name) : null;
  if (!f) return notFound(res);
  res.writeHead(200, { "Content-Type": f.type, "Cache-Control": "public, max-age=2592000, immutable", "Content-Length": f.body.length });
  res.end(req.method === "HEAD" ? undefined : f.body);
}

async function serveStatic(db, req, res, p) {
  // Admin pages: the dashboard shell is only served to a signed-in admin.
  if (p === "/admin") return redirect(res, "/admin/");
  if (p.startsWith("/admin/")) {
    res.setHeader("Content-Security-Policy", ADMIN_CSP);
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("X-Robots-Tag", "noindex, nofollow");
    if (p === "/admin/" || p === "/admin/index.html") {
      if (!(await sessionOf(db, req))) return redirect(res, "/admin/login");
      return sendPage(req, res, "admin/index.html");
    }
    if (p === "/admin/login" || p === "/admin/login.html") {
      const s = await sessionOf(db, req);
      if (s && !s.admin.must_change) return redirect(res, "/admin/");
      return sendPage(req, res, "admin/login.html");
    }
  }

  // The homepage gets its search description from the admin panel.
  if (p === "/" || p === "/index.html") {
    const site = await getSite(db);
    const d = escAttr(site.seo.description);
    const hidePrices = !showPrices(site);
    return sendPage(req, res, "index.html", (txt) => {
      txt = txt
        .replace(/(<meta name="description" content=")[^"]*(")/, `$1${d}$2`)
        .replace(/(<meta property="og:description" content=")[^"]*(")/, `$1${d}$2`);
      // Prices switched off: no price anywhere in the page, even before its script runs.
      if (hidePrices) {
        txt = txt
          .replace(/<html([^>]*)>/, '<html$1 class="no-prices">')
          .replace(/<div data-price-only><dt>Plots from<\/dt>[\s\S]*?<\/div>/, "")
          .replace(/(<p id="faq-prices">)[\s\S]*?(<\/p>)/, `$1${"Prices are shared on request: call or WhatsApp us and our team will send you the latest price for the plot you're interested in. Registration and stamp duty are paid separately as per government rates."}$2`);
      }
      return txt;
    });
  }

  if (p.startsWith("/uploads/")) return serveUpload(req, res, p);
  const pf = platform();
  if (pf.serveStatic) return pf.serveStatic(req, res, p);
  return notFound(res);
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
  const p = url.pathname;
  const ip = platform().clientIp(req);
  try {
    const db = await getDb();
    if (p.startsWith("/api/")) {
      // Changes must come from this site's own pages.
      if (!["GET", "HEAD", "OPTIONS"].includes(req.method)) {
        const origin = req.headers.origin;
        const host = req.headers["x-forwarded-host"] || req.headers.host;
        let from = null;
        try { from = origin ? new URL(origin).host : null; } catch { from = "invalid"; }
        if (from && host && from !== host) throw new HttpError(403, "Cross-site request refused.");
      }
      const ctx = { req, res, db, url, ip, plotsChanged: plotsChanged(db), siteChanged: siteChanged(db) };
      if (p.startsWith("/api/public/")) return await handlePublic(ctx);
      if (p.startsWith("/api/admin/")) {
        const s = await sessionOf(db, req);
        if (s) Object.assign(ctx, { admin: s.admin, session: s.session, token: s.token });
        const out = await handleAdmin(ctx);
        // Once the first owner picks a password, the local note with the temporary one is removed.
        if (p === "/api/admin/password" && res.statusCode === 200 && platform().firstLoginNote) platform().firstLoginNote.remove();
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
