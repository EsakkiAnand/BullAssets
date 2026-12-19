/**
 * Admin authentication: PBKDF2 password hashes with a secret pepper, server-side sessions in an HttpOnly cookie,
 * a CSRF token per session, login lockout and rate limiting, and role-based permissions.
 */
import crypto from "node:crypto";
import { promisify } from "node:util";
import { platform } from "./platform.js";

const scrypt = promisify(crypto.scrypt);
const SCRYPT_MAXMEM = 64 * 1024 * 1024;

export const COOKIE = "ba_admin";
export const IDLE_MS = 2 * 60 * 60 * 1000; // sign out after 2 hours without activity
export const ABSOLUTE_MS = 12 * 60 * 60 * 1000; // and always after 12 hours
const LOCK_AFTER = 5; // failed attempts on one account
const LOCK_MS = 15 * 60 * 1000;

export const ROLES = {
  owner: { label: "Owner", desc: "Full access, including admin users." },
  manager: { label: "Manager", desc: "Plots, prices, map, enquiries, website content and the activity log." },
  sales: { label: "Sales", desc: "Dashboard, plot status and enquiries. Cannot change prices, content or delete." }
};

const PERMS = {
  owner: ["*"],
  manager: [
    "dashboard", "plots.read", "plots.write", "plots.delete", "plots.status", "prices.write", "geometry.write",
    "enquiries.read", "enquiries.write", "enquiries.delete", "content.write", "activity.read"
  ],
  sales: ["dashboard", "plots.read", "plots.status", "enquiries.read", "enquiries.write"]
};

export function can(admin, perm) {
  if (!admin) return false;
  const list = PERMS[admin.role] || [];
  return list.includes("*") || list.includes(perm);
}
export function permsOf(role) {
  const all = [...new Set(Object.values(PERMS).flat().filter((p) => p !== "*")), "users.manage"];
  return all.filter((p) => can({ role }, p));
}

/* ---------- Passwords ----------
 * PBKDF2-SHA256 through Web Crypto, which runs as native code on Node and on Cloudflare Workers.
 * Cloudflare's free plan allows 10 ms of CPU per request, and a sign-in or password change can need
 * two hashes (check the old one, store the new one), so each is kept to about 2 ms. To make up for that, the password is first mixed with PASSWORD_PEPPER, a secret
 * kept outside the database (a Cloudflare secret): a stolen copy of the database alone can't be
 * cracked offline. Stored as  pbkdf2$<iterations>$<p = peppered | n = not>$<salt>$<hash>.
 * Older scrypt hashes are still accepted on Node and are replaced at the next sign-in. */

const ITERATIONS = 5000;
const subtle = globalThis.crypto.subtle;
const utf8 = (s) => new TextEncoder().encode(s);
const pepper = () => process.env.PASSWORD_PEPPER || "";

async function pbkdf2(pw, salt, iterations, peppered) {
  let input = utf8(pw);
  if (peppered) {
    const k = await subtle.importKey("raw", utf8(pepper()), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    input = new Uint8Array(await subtle.sign("HMAC", k, input));
  }
  const key = await subtle.importKey("raw", input, "PBKDF2", false, ["deriveBits"]);
  return Buffer.from(await subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations }, key, 256));
}

export async function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const peppered = !!pepper();
  const key = await pbkdf2(pw, salt, ITERATIONS, peppered);
  return `pbkdf2$${ITERATIONS}$${peppered ? "p" : "n"}$${salt.toString("base64")}$${key.toString("base64")}`;
}

export async function verifyPassword(pw, stored) {
  try {
    const parts = String(stored).split("$");
    if (parts[0] === "pbkdf2") {
      const [, iter, flag, salt, key] = parts;
      if (flag === "p" && !pepper()) {
        console.error("A password hash needs PASSWORD_PEPPER, which isn't set.");
        return false;
      }
      const n = Number(iter);
      if (!(n >= 1000 && n <= 100000)) return false;
      const expect = Buffer.from(key, "base64");
      const got = await pbkdf2(pw, Buffer.from(salt, "base64"), n, flag === "p");
      return expect.length === got.length && crypto.timingSafeEqual(expect, got);
    }
    if (parts[0] === "scrypt") {
      // Far over the Workers free plan's CPU limit, so only checked on Node (before moving to Cloudflare).
      if (platform().name !== "node") return false;
      const [, N, r, p, salt, key] = parts;
      const expect = Buffer.from(key, "base64");
      const got = await scrypt(pw, Buffer.from(salt, "base64"), expect.length, { N: +N, r: +r, p: +p, maxmem: SCRYPT_MAXMEM });
      return crypto.timingSafeEqual(expect, got);
    }
    return false;
  } catch {
    return false;
  }
}

/** True when a hash should be replaced: an older method, another strength, or the pepper changed. */
export function needsRehash(stored) {
  const [alg, iter, flag] = String(stored).split("$");
  return alg !== "pbkdf2" || Number(iter) !== ITERATIONS || flag !== (pepper() ? "p" : "n");
}
// Same cost as a real check, so an unknown e-mail takes as long as a wrong password.
let dummyHash = null;
export async function burnTime(pw) {
  if (!dummyHash) dummyHash = await hashPassword("not-a-real-password");
  await verifyPassword(pw, dummyHash);
}

export function passwordProblem(pw, email) {
  if (typeof pw !== "string" || pw.length < 10) return "Use at least 10 characters.";
  if (pw.length > 200) return "Use at most 200 characters.";
  if (!/[a-zA-Z]/.test(pw) || !/[0-9]/.test(pw)) return "Use letters and at least one number.";
  if (email && pw.toLowerCase().includes(String(email).split("@")[0].toLowerCase())) return "Don't include your e-mail name in the password.";
  return null;
}

export function randomPassword() {
  // 16 characters from an unambiguous alphabet, with at least one digit.
  const abc = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
  let s = "";
  const bytes = crypto.randomBytes(32);
  for (let i = 0; s.length < 15; i++) s += abc[bytes[i] % abc.length];
  return s + "23456789"[bytes[31] % 8];
}

/* ---------- Sessions ---------- */

const sha = (t) => crypto.createHash("sha256").update(t).digest("hex");

export async function createSession(db, adminId, ip, ua) {
  const token = crypto.randomBytes(32).toString("base64url");
  const csrf = crypto.randomBytes(24).toString("base64url");
  const now = Date.now();
  await db.run("INSERT INTO sessions (token_hash, admin_id, csrf, created_at, last_seen, expires_at, ip, ua) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    sha(token), adminId, csrf, now, now, now + ABSOLUTE_MS, ip || "", String(ua || "").slice(0, 300));
  return { token, csrf };
}

/** Returns { admin, session } for a valid cookie token, or null. Slides the idle timer. */
export async function readSession(db, token) {
  if (!token || token.length > 100) return null;
  const s = await db.get("SELECT * FROM sessions WHERE token_hash = ?", sha(token));
  if (!s) return null;
  const now = Date.now();
  if (s.expires_at < now || s.last_seen + IDLE_MS < now) {
    await db.run("DELETE FROM sessions WHERE token_hash = ?", s.token_hash);
    return null;
  }
  const a = await db.get("SELECT id, email, name, role, must_change, active FROM admins WHERE id = ?", s.admin_id);
  if (!a || !a.active) return null;
  if (now - s.last_seen > 60 * 1000) await db.run("UPDATE sessions SET last_seen = ? WHERE token_hash = ?", now, s.token_hash);
  return { admin: { ...a, must_change: !!a.must_change }, session: s };
}

export async function destroySession(db, token) {
  if (token) await db.run("DELETE FROM sessions WHERE token_hash = ?", sha(token));
}
export async function destroyOtherSessions(db, adminId, keepToken) {
  await db.run("DELETE FROM sessions WHERE admin_id = ? AND token_hash != ?", adminId, keepToken ? sha(keepToken) : "");
}
export async function purgeSessions(db) {
  const now = Date.now();
  await db.run("DELETE FROM sessions WHERE expires_at < ? OR last_seen < ?", now, now - IDLE_MS);
  await db.run("DELETE FROM rate_limits WHERE reset < ?", now);
}

export function checkCsrf(session, header) {
  if (!session || typeof header !== "string" || header.length !== session.csrf.length) return false;
  return crypto.timingSafeEqual(Buffer.from(header), Buffer.from(session.csrf));
}

/* ---------- Login attempts ---------- */

export function isLocked(row) {
  return row && row.locked_until && row.locked_until > Date.now();
}
export async function recordFailure(db, row) {
  if (!row) return;
  const n = row.failed_logins + 1;
  const lock = n >= LOCK_AFTER ? Date.now() + LOCK_MS : null;
  await db.run("UPDATE admins SET failed_logins = ?, locked_until = ? WHERE id = ?", lock ? 0 : n, lock, row.id);
}
export async function recordSuccess(db, row) {
  await db.run("UPDATE admins SET failed_logins = 0, locked_until = NULL, last_login = ? WHERE id = ?", Date.now(), row.id);
}

/**
 * Fixed-window rate limiter kept in the database, so it holds across serverless instances.
 *   const hit = rateLimiter("login", 20, 15 * 60 * 1000);  await hit(db, ip) -> { ok, retryAfter }
 */
export function rateLimiter(name, limit, windowMs) {
  return async function hit(db, key) {
    const now = Date.now();
    const r = await db.get(
      `INSERT INTO rate_limits (key, n, reset) VALUES (?, 1, ?)
       ON CONFLICT(key) DO UPDATE SET
         n = CASE WHEN reset < ? THEN 1 ELSE n + 1 END,
         reset = CASE WHEN reset < ? THEN excluded.reset ELSE reset END
       RETURNING n, reset`,
      `${name}:${key}`, now + windowMs, now, now);
    return { ok: r.n <= limit, retryAfter: Math.max(1, Math.ceil((r.reset - now) / 1000)) };
  };
}
