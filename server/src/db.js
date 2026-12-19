/**
 * Database: Turso (libSQL) in production, a local SQLite file in development. Same SQL either way.
 * Holds plots, categories, enquiries, website content, admin users, sessions, rate limits and the activity log.
 */
import fs from "node:fs";
import path from "node:path";
import { connect } from "./sql.js";
import { DEFAULT_CATEGORIES, DEFAULT_SITE } from "./defaults.js";

export const STATUSES = ["available", "reserved", "sold", "hidden"];

export const SCHEMA = `
    CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);

    CREATE TABLE IF NOT EXISTS admins (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT NOT NULL UNIQUE COLLATE NOCASE,
      name TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('owner','manager','sales')),
      pass_hash TEXT NOT NULL,
      must_change INTEGER NOT NULL DEFAULT 0,
      active INTEGER NOT NULL DEFAULT 1,
      failed_logins INTEGER NOT NULL DEFAULT 0,
      locked_until INTEGER,
      created_at INTEGER NOT NULL,
      last_login INTEGER
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      admin_id INTEGER NOT NULL REFERENCES admins(id) ON DELETE CASCADE,
      csrf TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      last_seen INTEGER NOT NULL,
      expires_at INTEGER NOT NULL,
      ip TEXT, ua TEXT
    );

    CREATE TABLE IF NOT EXISTS categories (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      color TEXT NOT NULL,
      pricing TEXT NOT NULL DEFAULT 'fixed' CHECK (pricing IN ('fixed','sqft')),
      base_price INTEGER NOT NULL,
      rate_sqft REAL,
      blurb TEXT NOT NULL DEFAULT '',
      sort INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS blocks (id TEXT PRIMARY KEY, label TEXT NOT NULL, sort INTEGER NOT NULL DEFAULT 0);

    CREATE TABLE IF NOT EXISTS plots (
      no INTEGER PRIMARY KEY,
      also TEXT NOT NULL DEFAULT '[]',
      type TEXT NOT NULL REFERENCES categories(id),
      block TEXT,
      w REAL, d REAL, area REAL,
      facing TEXT NOT NULL DEFAULT '[]',
      poly TEXT NOT NULL,
      c TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'available' CHECK (status IN ('available','reserved','sold','hidden')),
      price_mode TEXT NOT NULL DEFAULT 'category' CHECK (price_mode IN ('category','sqft','custom')),
      rate_sqft REAL,
      custom_price INTEGER,
      description TEXT NOT NULL DEFAULT '',
      location TEXT NOT NULL DEFAULT '',
      images TEXT NOT NULL DEFAULT '[]',
      sold_price INTEGER,
      sold_at INTEGER,
      status_changed_at INTEGER,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS plots_status ON plots(status);

    CREATE TABLE IF NOT EXISTS enquiries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      name TEXT NOT NULL,
      phone TEXT NOT NULL,
      email TEXT NOT NULL DEFAULT '',
      plot_no INTEGER,
      plot_label TEXT NOT NULL DEFAULT '',
      interest TEXT NOT NULL DEFAULT '',
      kind TEXT NOT NULL DEFAULT 'visit',
      visit_date TEXT NOT NULL DEFAULT '',
      call_time TEXT NOT NULL DEFAULT '',
      message TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new','contacted','negotiating','closed')),
      ip TEXT, ua TEXT
    );
    CREATE INDEX IF NOT EXISTS enquiries_created ON enquiries(created_at);

    CREATE TABLE IF NOT EXISTS enquiry_notes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      enquiry_id INTEGER NOT NULL REFERENCES enquiries(id) ON DELETE CASCADE,
      admin_id INTEGER,
      admin_name TEXT NOT NULL,
      text TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS activity (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      at INTEGER NOT NULL,
      admin_id INTEGER,
      admin_email TEXT NOT NULL,
      action TEXT NOT NULL,
      entity TEXT, entity_id TEXT,
      summary TEXT NOT NULL,
      details TEXT
    );
    CREATE INDEX IF NOT EXISTS activity_at ON activity(at);

    CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at INTEGER NOT NULL);

    CREATE TABLE IF NOT EXISTS rate_limits (key TEXT PRIMARY KEY, n INTEGER NOT NULL, reset INTEGER NOT NULL);

    CREATE TABLE IF NOT EXISTS places (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      display_name TEXT NOT NULL DEFAULT '',
      category TEXT NOT NULL,
      lat REAL NOT NULL,
      lng REAL NOT NULL,
      enabled INTEGER NOT NULL DEFAULT 1,
      sort INTEGER NOT NULL DEFAULT 0,
      badge TEXT NOT NULL DEFAULT 'distance' CHECK (badge IN ('distance','time')),
      routes TEXT,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
  `;

/** Connect, create the tables if needed and load the first plots. Safe to run on every cold start. */
export async function openDb({ url, authToken, siteDir }) {
  if (url.startsWith("file:")) fs.mkdirSync(path.dirname(path.resolve(url.slice(5))), { recursive: true });
  const db = connect({ url, authToken });
  if (url.startsWith("file:")) await db.exec("PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;");
  await db.exec(SCHEMA);
  await seed(db, siteDir);
  return db;
}

async function seed(db, siteDir) {
  if (await db.get("SELECT value FROM meta WHERE key = 'seeded'")) return;
  const now = Date.now();
  const src = JSON.parse(fs.readFileSync(path.join(siteDir, "assets/data/plots.json"), "utf8"));
  const list = [];
  DEFAULT_CATEGORIES.forEach((c, i) => list.push(["INSERT OR IGNORE INTO categories (id, name, color, base_price, blurb, sort) VALUES (?, ?, ?, ?, ?, ?)", c.id, c.name, c.color, c.base_price, c.blurb, i]));
  src.blocks.forEach((b, i) => list.push(["INSERT OR IGNORE INTO blocks (id, label, sort) VALUES (?, ?, ?)", b.id, b.label, i]));
  src.plots.forEach((p) => list.push([
    `INSERT OR IGNORE INTO plots (no, also, type, block, w, d, area, facing, poly, c, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    p.no, JSON.stringify(p.also || []), p.type, p.block || null, p.w ?? null, p.d ?? null, p.area ?? null,
    JSON.stringify(p.facing || []), JSON.stringify(p.poly), JSON.stringify(p.c), now, now
  ]));
  const meta = "INSERT OR IGNORE INTO meta (key, value) VALUES (?, ?)";
  list.push([meta, "layout", JSON.stringify({ source: src.source, page: src.page, ftPerPt: src.ftPerPt, reserved: src.reserved || [] })]);
  list.push([meta, "plotsVersion", String(now)]);
  list.push([meta, "geomVersion", String(now)]);
  list.push(["INSERT OR IGNORE INTO settings (key, value, updated_at) VALUES ('site', ?, ?)", JSON.stringify(DEFAULT_SITE), now]);
  list.push([meta, "seeded", new Date(now).toISOString()]);
  await db.batch(list); // one atomic write; OR IGNORE makes a second cold start racing this one harmless
}

/* ---------- Helpers shared by the routes ---------- */

export async function getMeta(db, key) {
  const r = await db.get("SELECT value FROM meta WHERE key = ?", key);
  return r ? r.value : null;
}
export async function setMeta(db, key, value) {
  await db.run("INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)", key, String(value));
}
/** Bump the version the public site watches. geometry=true when outlines or the plot list changed. */
export async function bumpPlots(db, geometry) {
  const v = Date.now();
  await setMeta(db, "plotsVersion", v);
  if (geometry) await setMeta(db, "geomVersion", v);
  return v;
}

export async function getSite(db) {
  const r = await db.get("SELECT value FROM settings WHERE key = 'site'");
  const site = r ? JSON.parse(r.value) : {};
  // Fill in any section added after the database was created.
  for (const k of Object.keys(DEFAULT_SITE)) if (site[k] === undefined) site[k] = structuredClone(DEFAULT_SITE[k]);
  return site;
}

export async function categories(db) {
  return db.all("SELECT * FROM categories ORDER BY sort, id");
}

/** The plot's selling price in rupees, from its pricing mode. */
export function priceOf(p, cat) {
  if (p.price_mode === "custom" && p.custom_price > 0) return p.custom_price;
  if (p.price_mode === "sqft" && p.rate_sqft > 0 && p.area > 0) return Math.round(p.area * p.rate_sqft);
  if (cat) {
    if (cat.pricing === "sqft" && cat.rate_sqft > 0 && p.area > 0) return Math.round(p.area * cat.rate_sqft);
    return cat.base_price;
  }
  return null;
}

export function rowToPlot(r) {
  return {
    no: r.no,
    also: JSON.parse(r.also || "[]"),
    type: r.type,
    block: r.block,
    w: r.w, d: r.d, area: r.area,
    facing: JSON.parse(r.facing || "[]"),
    poly: JSON.parse(r.poly),
    c: JSON.parse(r.c),
    status: r.status,
    price_mode: r.price_mode,
    rate_sqft: r.rate_sqft,
    custom_price: r.custom_price,
    description: r.description,
    location: r.location,
    images: JSON.parse(r.images || "[]"),
    sold_price: r.sold_price,
    sold_at: r.sold_at,
    status_changed_at: r.status_changed_at,
    created_at: r.created_at,
    updated_at: r.updated_at
  };
}

export async function allPlots(db) {
  const cats = Object.fromEntries((await categories(db)).map((c) => [c.id, c]));
  return (await db.all("SELECT * FROM plots ORDER BY no")).map((r) => {
    const p = rowToPlot(r);
    p.price = priceOf(p, cats[p.type]);
    return p;
  });
}

export async function getPlot(db, no) {
  const r = await db.get("SELECT * FROM plots WHERE no = ?", no);
  if (!r) return null;
  const p = rowToPlot(r);
  const cat = await db.get("SELECT * FROM categories WHERE id = ?", p.type);
  p.price = priceOf(p, cat);
  return p;
}

export async function logActivity(db, admin, action, summary, opts = {}) {
  await db.run("INSERT INTO activity (at, admin_id, admin_email, action, entity, entity_id, summary, details) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    Date.now(), admin ? admin.id : null, admin ? admin.email : opts.email || "system", action,
      opts.entity || null, opts.entityId != null ? String(opts.entityId) : null, summary,
      opts.details ? JSON.stringify(opts.details) : null);
}
