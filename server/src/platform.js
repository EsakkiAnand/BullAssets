/**
 * What differs between the local Node server and Cloudflare Workers. The entry point sets it once:
 * server/server.js and the scripts use platform-node.js, worker/index.js its Cloudflare version.
 *
 *   name            "node" | "cloudflare"
 *   openSql()       the database client (see sql.js for the interface)
 *   readSiteFile(rel)          text of a file in site/ (only the pages the server renders), or null
 *   serveStatic(req, res, p)   serve any other site file (Node only; on Cloudflare the CDN does it)
 *   uploads         { save(buf, ext) -> url, remove(url), get(name) -> { body, type } | null }
 *   clientIp(req)   the visitor's IP address
 *   secureCookies   mark the session cookie Secure
 *   firstLoginNote  optional { write(text), remove() } for the first admin's temporary password
 */
let current = null;

export function setPlatform(p) { current = p; }

export function platform() {
  if (!current) throw new Error("No platform set: start the server through server/server.js or worker/index.js.");
  return current;
}

export const UPLOAD_NAME = /^[a-z0-9]+\.(webp|jpg|png)$/;
export const UPLOAD_TYPES = { webp: "image/webp", jpg: "image/jpeg", png: "image/png" };
