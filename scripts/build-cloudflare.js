/**
 * Cloudflare build: copy site/ to public/ for the CDN, leaving out the pages the Worker renders
 * (the homepage, with its search description, the admin pages, which need a signed-in admin, and
 * the 404 page; they're bundled into the Worker) and files meant only for other hosts.
 * A request with no matching file in public/ goes to the Worker.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const src = path.join(root, "site");
const out = path.join(root, "public");

const SKIP = new Set(["index.html", "admin/index.html", "admin/login.html", "404.html", ".htaccess", "README.md"]);

fs.rmSync(out, { recursive: true, force: true });
fs.cpSync(src, out, {
  recursive: true,
  filter: (f) => !SKIP.has(path.relative(src, f).split(path.sep).join("/"))
});
console.log("Copied site/ to public/ (the homepage, admin pages and 404 page are served by the Worker).");
