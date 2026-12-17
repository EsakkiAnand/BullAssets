/**
 * Admin authentication: scrypt password hashes, server-side sessions in an HttpOnly cookie,
 * a CSRF token per session, login lockout and rate limiting, and role-based permissions.
 */
import crypto from "node:crypto";
import { promisify } from "node:util";

const scrypt = promisify(crypto.scrypt);
const KEYLEN = 64;
const SCRYPT = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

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

/* ---------- Passwords ---------- */

export async function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(pw, salt, KEYLEN, SCRYPT);
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString("base64")}$${key.toString("base64")}`;
}
export async function verifyPassword(pw, stored) {
  try {
    const [alg, N, r, p, salt, key] = stored.split("$");
    if (alg !== "scrypt") return false;
    const expect = Buffer.from(key, "base64");
    const got = await scrypt(pw, Buffer.from(salt, "base64"), expect.length, { N: +N, r: +r, p: +p, maxmem: SCRYPT.maxmem });
    return crypto.timingSafeEqual(expect, got);
  } catch {
    return false;
  }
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

export function createSession(db, adminId, ip, ua) {
  const token = crypto.randomBytes(32).toString("base64url");
  const csrf = crypto.randomBytes(24).toString("base64url");
  const now = Date.now();
  db.prepare("INSERT INTO sessions (token_hash, admin_id, csrf, created_at, last_seen, expires_at, ip, ua) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
    .run(sha(token), adminId, csrf, now, now, now + ABSOLUTE_MS, ip || "", String(ua || "").slice(0, 300));
  return { token, csrf };
}

/** Returns { admin, session } for a valid cookie token, or null. Slides the idle timer. */
export function readSession(db, token) {
  if (!token || token.length > 100) return null;
  const s = db.prepare("SELECT * FROM sessions WHERE token_hash = ?").get(sha(token));
  if (!s) return null;
  const now = Date.now();
  if (s.expires_at < now || s.last_seen + IDLE_MS < now) {
    db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(s.token_hash);
    return null;
  }
  const a = db.prepare("SELECT id, email, name, role, must_change, active FROM admins WHERE id = ?").get(s.admin_id);
  if (!a || !a.active) return null;
  if (now - s.last_seen > 60 * 1000) db.prepare("UPDATE sessions SET last_seen = ? WHERE token_hash = ?").run(now, s.token_hash);
  return { admin: { ...a, must_change: !!a.must_change }, session: { ...s } };
}

export function destroySession(db, token) {
  if (token) db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(sha(token));
}
export function destroyOtherSessions(db, adminId, keepToken) {
  db.prepare("DELETE FROM sessions WHERE admin_id = ? AND token_hash != ?").run(adminId, keepToken ? sha(keepToken) : "");
}
export function purgeSessions(db) {
  const now = Date.now();
  db.prepare("DELETE FROM sessions WHERE expires_at < ? OR last_seen < ?").run(now, now - IDLE_MS);
}

export function checkCsrf(session, header) {
  if (!session || typeof header !== "string" || header.length !== session.csrf.length) return false;
  return crypto.timingSafeEqual(Buffer.from(header), Buffer.from(session.csrf));
}

/* ---------- Login attempts ---------- */

export function isLocked(row) {
  return row && row.locked_until && row.locked_until > Date.now();
}
export function recordFailure(db, row) {
  if (!row) return;
  const n = row.failed_logins + 1;
  const lock = n >= LOCK_AFTER ? Date.now() + LOCK_MS : null;
  db.prepare("UPDATE admins SET failed_logins = ?, locked_until = ? WHERE id = ?").run(lock ? 0 : n, lock, row.id);
}
export function recordSuccess(db, row) {
  db.prepare("UPDATE admins SET failed_logins = 0, locked_until = NULL, last_login = ? WHERE id = ?").run(Date.now(), row.id);
}

/** Simple fixed-window rate limiter kept in memory. */
export function rateLimiter(limit, windowMs) {
  const hits = new Map();
  setInterval(() => {
    const now = Date.now();
    for (const [k, v] of hits) if (v.reset < now) hits.delete(k);
  }, windowMs).unref();
  return function hit(key) {
    const now = Date.now();
    let v = hits.get(key);
    if (!v || v.reset < now) { v = { n: 0, reset: now + windowMs }; hits.set(key, v); }
    v.n++;
    return { ok: v.n <= limit, retryAfter: Math.ceil((v.reset - now) / 1000) };
  };
}
