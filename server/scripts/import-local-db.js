/**
 * Copy the local database (server/data/bullassets.db) into the Turso database, replacing what is there.
 * Run once when moving to Vercel, so plots, prices, enquiries, content and admin accounts carry over.
 *
 *   npm run db:import-local -- --yes
 *
 * Needs TURSO_DATABASE_URL and TURSO_AUTH_TOKEN (in .env or the environment). Sign-in sessions are
 * not copied: everyone signs in again. Images uploaded locally are copied to Vercel Blob when
 * BLOB_READ_WRITE_TOKEN is set too.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { connect } from "../src/sql.js";
import { SCHEMA } from "../src/db.js";
import { saveUpload } from "../src/storage.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.resolve(here, "..", process.env.DATA_DIR || "data");
const file = path.join(dataDir, "bullassets.db");
const url = process.env.TURSO_DATABASE_URL;

if (!url || url.startsWith("file:")) { console.error("Set TURSO_DATABASE_URL (libsql://…) and TURSO_AUTH_TOKEN first, e.g. in .env."); process.exit(1); }
if (!fs.existsSync(file)) { console.error("No local database at " + file); process.exit(1); }

// Parents before children, so foreign keys hold while inserting.
const local = new DatabaseSync(file, { readOnly: true });
const present = new Set(local.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((r) => r.name));
const TABLES = ["meta", "admins", "categories", "blocks", "plots", "enquiries", "enquiry_notes", "activity", "settings", "places"].filter((t) => present.has(t));
const data = Object.fromEntries(TABLES.map((t) => [t, local.prepare(`SELECT * FROM ${t}`).all().map((r) => ({ ...r }))]));
local.close();

console.log("Local database:");
for (const t of TABLES) console.log(`  ${t.padEnd(14)} ${data[t].length}`);
if (!process.argv.includes("--yes")) {
  console.log(`\nThis REPLACES everything in ${url.replace(/\?.*/, "")}.\nRun again with --yes to go ahead:  npm run db:import-local -- --yes`);
  process.exit(0);
}

// Locally uploaded images: copy to Vercel Blob and point the database at the new addresses.
const moved = new Map();
const uploads = path.join(dataDir, "uploads");
let json = JSON.stringify({ plots: data.plots.map((p) => p.images), settings: data.settings.map((s) => s.value) });
const used = [...new Set(json.match(/\/uploads\/[a-z0-9]+\.(?:webp|jpg|png)/g) || [])];
if (used.length) {
  if (!process.env.BLOB_READ_WRITE_TOKEN) {
    console.error(`\n${used.length} uploaded images need BLOB_READ_WRITE_TOKEN to be copied to Vercel Blob. Add it to .env and run again.`);
    process.exit(1);
  }
  for (const u of used) {
    const f = path.join(uploads, path.basename(u));
    if (!fs.existsSync(f)) { console.warn("  missing image, skipped: " + u); continue; }
    moved.set(u, await saveUpload(fs.readFileSync(f), path.extname(f).slice(1), uploads));
  }
  console.log(`Copied ${moved.size} images to Vercel Blob.`);
}
const swap = (s) => (typeof s === "string" ? s.replace(/\/uploads\/[a-z0-9]+\.(?:webp|jpg|png)/g, (u) => moved.get(u) || u) : s);
data.plots.forEach((p) => { p.images = swap(p.images); });
data.settings.forEach((s) => { s.value = swap(s.value); });

const db = connect({ url, authToken: process.env.TURSO_AUTH_TOKEN });
await db.exec(SCHEMA);
const writes = [["DELETE FROM sessions"], ["DELETE FROM rate_limits"]];
for (const t of [...TABLES].reverse()) writes.push([`DELETE FROM ${t}`]);
for (const t of TABLES) {
  for (const row of data[t]) {
    const cols = Object.keys(row);
    writes.push([`INSERT INTO ${t} (${cols.join(", ")}) VALUES (${cols.map(() => "?").join(", ")})`, ...cols.map((c) => row[c])]);
  }
}
await db.batch(writes); // all or nothing
console.log(`\nDone: ${writes.length} statements written to Turso. Admins sign in with their existing passwords.`);
db.close();
