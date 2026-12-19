/**
 * Give an admin a new temporary password (for a forgotten password, or a locked account).
 *   npm run admin:reset-password -- someone@example.com
 * This resets an admin in the LOCAL database (server/data). For the live site on Cloudflare use
 *   npm run cf:reset-password -- someone@example.com
 * Prints the temporary password; the admin must choose a new one at their next sign-in.
 */
import { useNode } from "../src/platform-node.js";
import { getDb } from "../src/app.js";

useNode();
import { logActivity } from "../src/db.js";
import { hashPassword, randomPassword } from "../src/auth.js";

const email = (process.argv[2] || "").trim().toLowerCase();
if (!email) {
  console.error("Usage: npm run admin:reset-password -- <admin e-mail>");
  process.exit(1);
}
const db = await getDb();
const row = await db.get("SELECT id FROM admins WHERE email = ?", email);
if (!row) {
  console.error("No admin with the e-mail " + email);
  process.exit(1);
}
const pw = randomPassword();
await db.run("UPDATE admins SET pass_hash = ?, must_change = 1, failed_logins = 0, locked_until = NULL, active = 1 WHERE id = ?", await hashPassword(pw), row.id);
await db.run("DELETE FROM sessions WHERE admin_id = ?", row.id);
await logActivity(db, null, "auth.password", `Password of ${email} reset from the server console`, { entity: "admin", entityId: row.id, email: "console" });
console.log(`Temporary password for ${email}: ${pw}\nThey'll be asked to choose a new one when they sign in.`);
db.close();
