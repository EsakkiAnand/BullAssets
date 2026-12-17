/**
 * Give an admin a new temporary password (for a forgotten password, or a locked account).
 *   npm run admin:reset-password -- someone@example.com
 * Prints the temporary password; the admin must choose a new one at their next sign-in.
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { openDb, logActivity } from "../src/db.js";
import { hashPassword, randomPassword } from "../src/auth.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const email = (process.argv[2] || "").trim().toLowerCase();
if (!email) {
  console.error("Usage: npm run admin:reset-password -- <admin e-mail>");
  process.exit(1);
}
const db = openDb(path.resolve(here, "..", process.env.DATA_DIR || "data", "bullassets.db"), path.resolve(here, "../../site"));
const row = db.prepare("SELECT id FROM admins WHERE email = ?").get(email);
if (!row) {
  console.error("No admin with the e-mail " + email);
  process.exit(1);
}
const pw = randomPassword();
db.prepare("UPDATE admins SET pass_hash = ?, must_change = 1, failed_logins = 0, locked_until = NULL, active = 1 WHERE id = ?").run(await hashPassword(pw), row.id);
db.prepare("DELETE FROM sessions WHERE admin_id = ?").run(row.id);
logActivity(db, null, "auth.password", `Password of ${email} reset from the server console`, { entity: "admin", entityId: row.id, email: "console" });
console.log(`Temporary password for ${email}: ${pw}\nThey'll be asked to choose a new one when they sign in.`);
db.close();
