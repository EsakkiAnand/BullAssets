/**
 * The Node platform: the local server (npm start) and the scripts in server/scripts.
 * Database: a SQLite file in server/data.
 * Uploads: files in server/data/uploads. Static files: straight from site/.
 *
 * Settings (environment variables, or a .env file):
 *   DATA_DIR            folder for the database and uploads, relative to server/ (default: data)
 *   COOKIE_SECURE       "true" to mark the session cookie Secure (default: true when NODE_ENV=production)
 *   TRUST_PROXY         "true" behind a reverse proxy, to read the visitor's IP from X-Forwarded-For
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { connect } from "./sql.js";
import { setPlatform, UPLOAD_NAME, UPLOAD_TYPES } from "./platform.js";
import { notFound } from "./http.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const prod = process.env.NODE_ENV === "production";

export const nodeConfig = {
  siteDir: path.join(root, "site"),
  dataDir: path.resolve(root, "server", process.env.DATA_DIR || "data")
};
nodeConfig.uploadsDir = path.join(nodeConfig.dataDir, "uploads");
nodeConfig.dbUrl = "file:" + path.join(nodeConfig.dataDir, "bullassets.db").replace(/\\/g, "/");

const trustProxy = process.env.TRUST_PROXY === "true";
const noteFile = path.join(nodeConfig.dataDir, "FIRST-LOGIN.txt");

const TYPES = {
  ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8", ".json": "application/json; charset=utf-8", ".svg": "image/svg+xml",
  ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif",
  ".ico": "image/x-icon", ".pdf": "application/pdf", ".txt": "text/plain; charset=utf-8", ".xml": "application/xml; charset=utf-8",
  ".webmanifest": "application/manifest+json", ".woff2": "font/woff2"
};

/** Resolve a URL path inside root, refusing anything that escapes it. */
function safeJoin(root, urlPath) {
  let p;
  try { p = decodeURIComponent(urlPath); } catch { return null; }
  if (p.includes("\0")) return null;
  const full = path.resolve(root, "." + path.posix.normalize("/" + p));
  if (full !== root && !full.startsWith(root + path.sep)) return null;
  return full;
}

function serveFile(req, res, file, cacheControl, transform) {
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) return notFound(res);
    const ext = path.extname(file).toLowerCase();
    const type = TYPES[ext] || "application/octet-stream";
    const etag = `W/"${st.size.toString(16)}-${Math.floor(st.mtimeMs).toString(16)}"`;
    const headers = { "Content-Type": type, "Cache-Control": cacheControl, "Last-Modified": st.mtime.toUTCString() };
    if (transform) {
      fs.readFile(file, "utf8", (e, txt) => {
        if (e) return notFound(res);
        const out = transform(txt);
        res.writeHead(200, { ...headers, "Content-Length": Buffer.byteLength(out) });
        res.end(req.method === "HEAD" ? undefined : out);
      });
      return;
    }
    headers.ETag = etag;
    if (req.headers["if-none-match"] === etag) { res.writeHead(304, headers); return res.end(); }
    headers["Content-Length"] = st.size;
    res.writeHead(200, headers);
    if (req.method === "HEAD") return res.end();
    fs.createReadStream(file).pipe(res);
  });
}

function serveStatic(req, res, p) {
  if (p.endsWith("/")) p += "index.html";
  // Never serve dotfiles, the server's own notes, or editor backups.
  if (/\/\.|\.md$|~$/.test(p)) return notFound(res);
  const f = safeJoin(nodeConfig.siteDir, p);
  if (!f) return notFound(res);
  let cache = "public, max-age=604800";
  if (/(\/[^./]*|\.html)$/.test(p)) cache = "no-cache";
  else if (/\.(js|css|json|webmanifest|xml|txt)$/.test(p)) cache = "no-cache"; // always revalidate, so changes show at once
  else if (/\.pdf$/.test(p)) cache = "public, max-age=86400";
  return serveFile(req, res, f, cache);
}

export const nodePlatform = {
  name: "node",
  async openSql() {
    const url = nodeConfig.dbUrl;
    if (url.startsWith("file:")) fs.mkdirSync(path.dirname(path.resolve(url.slice(5))), { recursive: true });
    const db = connect({ url });
    if (url.startsWith("file:")) await db.exec("PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;");
    return db;
  },
  async readSiteFile(rel) {
    try { return fs.readFileSync(path.join(nodeConfig.siteDir, rel), "utf8"); } catch { return null; }
  },
  serveStatic,
  uploads: {
    async save(buf, ext) {
      const name = crypto.randomBytes(12).toString("hex") + "." + ext;
      fs.mkdirSync(nodeConfig.uploadsDir, { recursive: true });
      fs.writeFileSync(path.join(nodeConfig.uploadsDir, name), buf);
      return "/uploads/" + name;
    },
    async remove(url) {
      const name = String(url || "").replace(/^\/uploads\//, "");
      if (UPLOAD_NAME.test(name)) fs.rmSync(path.join(nodeConfig.uploadsDir, name), { force: true });
    },
    async get(name) {
      if (!UPLOAD_NAME.test(name)) return null;
      try { return { body: fs.readFileSync(path.join(nodeConfig.uploadsDir, name)), type: UPLOAD_TYPES[name.split(".").pop()] }; } catch { return null; }
    }
  },
  clientIp(req) {
    if (trustProxy) {
      const f = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim();
      if (f) return f;
    }
    return (req.socket && req.socket.remoteAddress) || "";
  },
  secureCookies: process.env.COOKIE_SECURE ? process.env.COOKIE_SECURE === "true" : prod,
  firstLoginNote: {
    write(text) {
      fs.mkdirSync(nodeConfig.dataDir, { recursive: true });
      fs.writeFileSync(noteFile, text, { mode: 0o600 });
    },
    remove() { fs.rm(noteFile, { force: true }, () => {}); }
  }
};

/** Use the Node platform (call before getDb or handle). */
export function useNode() {
  setPlatform(nodePlatform);
  return nodeConfig;
}
