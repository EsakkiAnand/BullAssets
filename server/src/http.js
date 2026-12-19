/**
 * Small HTTP toolkit: JSON bodies with size limits, cookies, errors. Works on Node and on Cloudflare Workers.
 */

export class HttpError extends Error {
  constructor(status, message, extra) {
    super(message);
    this.status = status;
    this.extra = extra || {};
  }
}
export const bad = (msg, fields) => new HttpError(400, msg, fields ? { fields } : undefined);

/** A response body that is already JSON text (built by the database), sent as is. */
export class RawJson {
  constructor(text) { this.text = text; }
}

export function sendJson(res, status, body, headers = {}) {
  const data = body instanceof RawJson ? body.text : JSON.stringify(body);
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


/* ---------- Not found ---------- */

let notFoundHtml = null;
/** The page shown for a missing page (site/404.html), set once at start-up. */
export function setNotFoundPage(html) { notFoundHtml = html; }
export function notFound(res) {
  if (notFoundHtml) {
    res.writeHead(404, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-cache" });
    return res.end(notFoundHtml);
  }
  res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
  res.end("Not found");
}
