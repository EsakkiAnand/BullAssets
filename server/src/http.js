/**
 * Small HTTP toolkit: JSON bodies with size limits, cookies, errors, static files, live events.
 */
import fs from "node:fs";
import path from "node:path";

export class HttpError extends Error {
  constructor(status, message, extra) {
    super(message);
    this.status = status;
    this.extra = extra || {};
  }
}
export const bad = (msg, fields) => new HttpError(400, msg, fields ? { fields } : undefined);

export function sendJson(res, status, body, headers = {}) {
  const data = JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(data),
    "Cache-Control": "no-store",
    ...headers
  });
  res.end(data);
}

export function readBody(req, limit = 100 * 1024) {
  return new Promise((resolve, reject) => {
    const type = String(req.headers["content-type"] || "");
    if (!type.startsWith("application/json")) return reject(new HttpError(415, "Send JSON (Content-Type: application/json)."));
    const len = Number(req.headers["content-length"] || 0);
    if (len > limit) return reject(new HttpError(413, "The request is too large."));
    let size = 0;
    const chunks = [];
    req.on("data", (c) => {
      size += c.length;
      if (size > limit) { reject(new HttpError(413, "The request is too large.")); req.destroy(); return; }
      chunks.push(c);
    });
    req.on("end", () => {
      try {
        const txt = Buffer.concat(chunks).toString("utf8");
        const v = txt ? JSON.parse(txt) : {};
        if (!v || typeof v !== "object" || Array.isArray(v)) throw new Error("not an object");
        resolve(v);
      } catch {
        reject(new HttpError(400, "The request body isn't valid JSON."));
      }
    });
    req.on("error", reject);
  });
}

export function parseCookies(req) {
  const out = {};
  String(req.headers.cookie || "").split(";").forEach((part) => {
    const i = part.indexOf("=");
    if (i > 0) {
      const k = part.slice(0, i).trim();
      try { out[k] = decodeURIComponent(part.slice(i + 1).trim()); } catch { /* ignore a malformed cookie */ }
    }
  });
  return out;
}

export function cookie(name, value, opts) {
  const parts = [`${name}=${encodeURIComponent(value)}`, "Path=/", "HttpOnly", "SameSite=Strict"];
  if (opts.secure) parts.push("Secure");
  if (opts.maxAge != null) parts.push(`Max-Age=${Math.floor(opts.maxAge)}`);
  return parts.join("; ");
}

export function clientIp(req, trustProxy) {
  if (trustProxy) {
    const f = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim();
    if (f) return f;
  }
  return req.socket.remoteAddress || "";
}

/* ---------- Static files ---------- */

const TYPES = {
  ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8", ".json": "application/json; charset=utf-8", ".svg": "image/svg+xml",
  ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif",
  ".ico": "image/x-icon", ".pdf": "application/pdf", ".txt": "text/plain; charset=utf-8", ".xml": "application/xml; charset=utf-8",
  ".webmanifest": "application/manifest+json", ".woff2": "font/woff2"
};

/** Resolve a URL path inside root, refusing anything that escapes it. */
export function safeJoin(root, urlPath) {
  let p;
  try { p = decodeURIComponent(urlPath); } catch { return null; }
  if (p.includes("\0")) return null;
  const full = path.resolve(root, "." + path.posix.normalize("/" + p));
  if (full !== root && !full.startsWith(root + path.sep)) return null;
  return full;
}

export function serveFile(req, res, file, cacheControl, transform) {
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

let notFoundPage = null;
export function setNotFoundPage(file) { notFoundPage = file; }
export function notFound(res) {
  if (notFoundPage && fs.existsSync(notFoundPage)) {
    const html = fs.readFileSync(notFoundPage);
    res.writeHead(404, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-cache" });
    return res.end(html);
  }
  res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
  res.end("Not found");
}

/* ---------- Live events (Server-Sent Events) ---------- */

const channels = { public: new Set(), admin: new Set() };
export function sseConnect(req, res, channel = "public") {
  const clients = channels[channel];
  if (clients.size > 2000) { res.writeHead(503); return res.end(); }
  res.writeHead(200, {
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-store",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no"
  });
  res.write("retry: 5000\n\n");
  clients.add(res);
  req.on("close", () => clients.delete(res));
}
export function broadcast(channel, event, data) {
  const msg = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const c of channels[channel]) c.write(msg);
}
setInterval(() => { for (const set of Object.values(channels)) for (const c of set) c.write(": ping\n\n"); }, 25000).unref();
