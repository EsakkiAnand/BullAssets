/**
 * Vercel build: copy site/ to public/ for the CDN, leaving out the pages the function must render
 * (the homepage, with its search description, and the admin pages, which need a signed-in admin)
 * and files meant only for other hosts. Vercel serves a static file before any rewrite, so those
 * pages must not exist in public/ for the rewrites in vercel.json to reach the function.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const src = path.join(root, "site");
const out = path.join(root, "public");

const SKIP = new Set(["index.html", "admin/index.html", "admin/login.html", ".htaccess", "_headers", "README.md"]);

fs.rmSync(out, { recursive: true, force: true });
fs.cpSync(src, out, {
  recursive: true,
  filter: (f) => !SKIP.has(path.relative(src, f).split(path.sep).join("/"))
});
console.log("Copied site/ to public/ (homepage and admin pages are served by the function).");
