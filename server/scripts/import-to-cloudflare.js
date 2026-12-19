/**
 * Copy the local database (server/data/bullassets.db) and uploaded images to Cloudflare, replacing
 * what is there. Run once when moving to Cloudflare, so plots, prices, enquiries, website content,
 * nearby places and admin accounts carry over.
 *
 *   npm run cf:import-local -- --yes            the live site (D1 database and KV, after `wrangler login`)
 *   npm run cf:import-local -- --yes --local    the local test copy used by `npm run cf:dev`
 *
 * Sign-in sessions are not copied: everyone signs in again. Admins whose password is stored with the
 * old method (scrypt, too slow for Cloudflare's free plan) get a temporary password, printed below.
 * Sign in once with `npm start` before importing to keep your own password instead.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { SCHEMA_STATEMENTS } from "../src/db.js";
import { hashPassword, randomPassword } from "../src/auth.js";
import { setPlatform } from "../src/platform.js";
import { wrangler, where } from "./wrangler.js";

setPlatform({ name: "script" });
delete process.env.PASSWORD_PEPPER; // temporary passwords are stored without the pepper; the Worker adds it at first sign-in

const here = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.resolve(here, "..", process.env.DATA_DIR || "data");
const file = path.join(dataDir, "bullassets.db");
if (!fs.existsSync(file)) { console.error("No local database at " + file); process.exit(1); }

// Parents before children, so foreign keys hold while inserting.
const local = new DatabaseSync(file, { readOnly: true });
const present = new Set(local.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((r) => r.name));
const TABLES = ["meta", "admins", "categories", "blocks", "plots", "enquiries", "enquiry_notes", "activity", "settings", "places"].filter((t) => present.has(t));
const data = Object.fromEntries(TABLES.map((t) => [t, local.prepare(`SELECT * FROM ${t}`).all().map((r) => ({ ...r }))]));
local.close();

const target = where === "--local" ? "the local test copy (npm run cf:dev)" : "the LIVE Cloudflare database";
console.log("Local database:");
for (const t of TABLES) console.log(`  ${t.padEnd(14)} ${data[t].length}`);
if (!process.argv.includes("--yes")) {
  console.log(`\nThis REPLACES everything in ${target}.\nRun again with --yes to go ahead:  npm run cf:import-local -- --yes${where === "--local" ? " --local" : ""}`);
  process.exit(0);
}

// Admins with old scrypt hashes get a temporary password they must change at sign-in.
const temps = [];
for (const a of data.admins || []) {
  if (String(a.pass_hash).startsWith("scrypt$")) {
    const pw = randomPassword();
    a.pass_hash = await hashPassword(pw);
    a.must_change = 1;
    temps.push([a.email, pw]);
  }
}

// One SQL file: create the tables, empty them, insert everything.
const q = (v) => (v == null ? "NULL" : typeof v === "number" || typeof v === "bigint" ? String(v) : "'" + String(v).replace(/'/g, "''") + "'");
const lines = ["PRAGMA defer_foreign_keys = true;"];
for (const s of SCHEMA_STATEMENTS) lines.push(s + ";");
lines.push("DELETE FROM sessions;", "DELETE FROM rate_limits;");
for (const t of [...TABLES].reverse()) lines.push(`DELETE FROM ${t};`);
for (const t of TABLES) {
  for (const row of data[t]) {
    const cols = Object.keys(row);
    lines.push(`INSERT INTO ${t} (${cols.join(", ")}) VALUES (${cols.map((c) => q(row[c])).join(", ")});`);
  }
}
const sqlFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "bullassets-")), "import.sql");
fs.writeFileSync(sqlFile, lines.join("\n") + "\n");

console.log(`\nWriting to ${target}…`);
const r = wrangler(["d1", "execute", "DB", where, "--yes", "--file", sqlFile]);
fs.rmSync(path.dirname(sqlFile), { recursive: true, force: true });
if (!r.ok) { console.error("\nThe database import failed (see above). Nothing was changed if the error came from the database."); process.exit(1); }

// Uploaded images go to the KV namespace.
const uploads = path.join(dataDir, "uploads");
const used = [...new Set(JSON.stringify(data).match(/\/uploads\/[a-z0-9]+\.(?:webp|jpg|png)/g) || [])];
let copied = 0;
for (const u of used) {
  const name = path.basename(u);
  const f = path.join(uploads, name);
  if (!fs.existsSync(f)) { console.warn("  missing image, skipped: " + u); continue; }
  const k = wrangler(["kv", "key", "put", name, "--binding", "UPLOADS", where, "--path", f], { quiet: true });
  if (k.ok) copied++; else console.warn("  couldn't copy " + name + ": " + k.out.trim().split("\n").pop());
}
if (used.length) console.log(`Copied ${copied} of ${used.length} images.`);

console.log("\nDone. Everyone signs in again.");
if (temps.length) {
  console.log("These admins have a temporary password (they'll choose a new one at sign-in):");
  for (const [e, pw] of temps) console.log(`  ${e}   ${pw}`);
}
