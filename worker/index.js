/**
 * Cloudflare Worker: the API, the admin pages, the homepage and uploaded images.
 * Every other file is served by Cloudflare's CDN from public/ (built from site/ by
 * scripts/build-cloudflare.js) without running this code.
 *
 * Bindings (wrangler.jsonc):  DB = D1 database,  UPLOADS = KV namespace for uploaded images.
 * Secrets (npx wrangler secret put NAME):  PASSWORD_PEPPER (required), optional GOOGLE_ROUTES_API_KEY,
 * ORS_API_KEY. Vars: ROUTING_PROVIDER, ADMIN_EMAIL (see server/src/app.js and routing.js).
 */
import { createServer } from "node:http";
import { handleAsNodeRequest } from "cloudflare:node";
import { env } from "cloudflare:workers";
import { setPlatform, UPLOAD_NAME, UPLOAD_TYPES } from "../server/src/platform.js";
import { connectD1 } from "../server/src/sql-d1.js";
import { handle } from "../server/src/app.js";

// The pages the server renders are bundled into the Worker (they are left out of public/).
import indexHtml from "../site/index.html";
import adminHtml from "../site/admin/index.html";
import loginHtml from "../site/admin/login.html";
import notFoundHtml from "../site/404.html";
import plotsJson from "../site/assets/data/plots.json";

const FILES = {
  "index.html": indexHtml,
  "admin/index.html": adminHtml,
  "admin/login.html": loginHtml,
  "404.html": notFoundHtml,
  // Only read to create the first plots in an empty database.
  "assets/data/plots.json": () => JSON.stringify(plotsJson)
};

setPlatform({
  name: "cloudflare",
  async openSql() { return connectD1(env.DB); },
  async readSiteFile(rel) {
    const f = FILES[rel];
    return typeof f === "function" ? f() : f ?? null;
  },
  serveStatic: null,
  uploads: {
    async save(buf, ext) {
      const name = crypto.randomUUID().replace(/-/g, "").slice(0, 24) + "." + ext;
      await env.UPLOADS.put(name, buf, { metadata: { type: UPLOAD_TYPES[ext] } });
      return "/uploads/" + name;
    },
    async remove(url) {
      const name = String(url || "").replace(/^\/uploads\//, "");
      if (UPLOAD_NAME.test(name)) await env.UPLOADS.delete(name);
    },
    async get(name) {
      const { value, metadata } = await env.UPLOADS.getWithMetadata(name, "arrayBuffer");
      return value ? { body: Buffer.from(value), type: (metadata && metadata.type) || UPLOAD_TYPES[name.split(".").pop()] } : null;
    }
  },
  clientIp: (req) => String(req.headers["cf-connecting-ip"] || ""),
  secureCookies: true,
  firstLoginNote: null
});

const PORT = 8080; // only a routing key inside the Worker, not a real port
createServer(handle).listen(PORT);

/** Responses the server marks as shareable (s-maxage, or immutable images) are kept in the edge cache. */
const shareable = (res) => res.status === 200 && /s-maxage=\d+|immutable/.test(res.headers.get("Cache-Control") || "");

export default {
  async fetch(request, _env, ctx) {
    const path = new URL(request.url).pathname;
    const cacheable = request.method === "GET" && (path.startsWith("/api/public/") || path.startsWith("/uploads/"));
    if (cacheable) {
      const hit = await caches.default.match(request);
      if (hit) return hit;
    }
    const res = await handleAsNodeRequest(PORT, request);
    if (cacheable && shareable(res)) ctx.waitUntil(caches.default.put(request, res.clone()));
    return res;
  }
};
