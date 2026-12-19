/**
 * Give an admin of the live Cloudflare site a new temporary password (forgotten password, locked account).
 *   npm run cf:reset-password -- someone@example.com            (add --local for `npm run cf:dev`)
 * Needs `npx wrangler login` first. Prints the temporary password; the admin must choose a new one at sign-in.
 */
import { hashPassword, randomPassword } from "../src/auth.js";
import { setPlatform } from "../src/platform.js";
import { wrangler, where } from "./wrangler.js";

setPlatform({ name: "script" });
delete process.env.PASSWORD_PEPPER; // stored without the pepper; the Worker adds it at the next sign-in

const email = (process.argv.slice(2).find((a) => !a.startsWith("--")) || "").trim().toLowerCase();
if (!/^[^\s@'"]+@[^\s@'"]+$/.test(email)) {
  console.error("Usage: npm run cf:reset-password -- <admin e-mail>");
  process.exit(1);
}
// The e-mail is checked above to contain no quotes, and the hash is base64 and $ only: both safe in SQL strings.
const who = `WHERE email = '${email}' COLLATE NOCASE`;
const look = wrangler(["d1", "execute", "DB", where, "--json", "--command", `SELECT id FROM admins ${who}`], { quiet: true });
if (!look.ok) { console.error(look.out); process.exit(1); }
if (!/"id"\s*:\s*\d+/.test(look.out)) { console.error("No admin with the e-mail " + email); process.exit(1); }

const pw = randomPassword();
const hash = await hashPassword(pw);
const sql = `UPDATE admins SET pass_hash = '${hash}', must_change = 1, failed_logins = 0, locked_until = NULL, active = 1 ${who};
DELETE FROM sessions WHERE admin_id IN (SELECT id FROM admins ${who});`;
const r = wrangler(["d1", "execute", "DB", where, "--yes", "--command", sql], { quiet: true });
if (!r.ok) { console.error(r.out); process.exit(1); }
console.log(`Temporary password for ${email}: ${pw}\nThey'll be asked to choose a new one when they sign in.`);
