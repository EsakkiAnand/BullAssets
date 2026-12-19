/**
 * Admin API. Every route except /login needs a valid session; every change needs the session's
 * CSRF token and the right permission for the admin's role. Every change is written to the activity log.
 */
import {
  plotSummaries, plotsJson, getPlot, categories, getMeta, setMeta, getSite, logActivity, bumpPlots, priceOf, STATUSES
} from "./db.js";
import { sendJson, readBody, HttpError, cookie, bad, RawJson } from "./http.js";
import { saveUpload, removeUpload as deleteUpload } from "./storage.js";
import { platform } from "./platform.js";
import * as auth from "./auth.js";
import * as v from "./validate.js";
import { AMENITY_ICONS } from "./defaults.js";
import { handlePlacesAdmin } from "./places.js";

const loginIpLimit = auth.rateLimiter("login", 20, 15 * 60 * 1000);
const STATUS_LABEL = { available: "Available", reserved: "Reserved", sold: "Sold", hidden: "Hidden" };
const ENQ_STATUS = ["new", "contacted", "negotiating", "closed"];
const lakhs = (n) => (n == null ? "–" : "₹" + (n / 100000).toFixed(2).replace(/\.?0+$/, "") + " L");

function need(ctx, perm) {
  if (!auth.can(ctx.admin, perm)) throw new HttpError(403, "Your role doesn't allow this.", { code: "forbidden" });
}
function intParam(s, name) {
  const n = Number(s);
  if (!Number.isInteger(n) || n <= 0) throw new HttpError(404, `No such ${name}.`);
  return n;
}
function adminView(a) {
  return { id: a.id, email: a.email, name: a.name, role: a.role, mustChange: !!a.must_change, perms: auth.permsOf(a.role) };
}
function centroid(poly) {
  let x = 0, y = 0;
  poly.forEach((q) => { x += q[0]; y += q[1]; });
  return [Math.round((x / poly.length) * 10) / 10, Math.round((y / poly.length) * 10) / 10];
}
function polyAreaSqft(poly, ftPerPt) {
  let s = 0;
  for (let i = 0; i < poly.length; i++) {
    const [x1, y1] = poly[i], [x2, y2] = poly[(i + 1) % poly.length];
    s += x1 * y2 - x2 * y1;
  }
  return Math.round((Math.abs(s) / 2) * ftPerPt * ftPerPt);
}
async function layout(db) { return JSON.parse(await getMeta(db, "layout")); }

/** Is this plot number (or one of its extra numbers) already used by another plot? */
async function numberTaken(db, n, exceptNo) {
  return await db.get("SELECT no FROM plots WHERE (no = ? OR EXISTS (SELECT 1 FROM json_each(plots.also) WHERE value = ?)) AND no != ?", n, n, exceptNo ?? -1);
}

/* ---------- Image uploads (sent as data URLs, resized in the browser first) ---------- */

async function saveImage(ctx, dataUrl) {
  if (typeof dataUrl !== "string") throw bad("Choose an image.");
  const m = /^data:image\/(webp|jpeg|png);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
  if (!m) throw bad("Use a JPEG, PNG or WebP image.");
  const buf = Buffer.from(m[2], "base64");
  if (buf.length > 3 * 1024 * 1024) throw bad("The image is larger than 3 MB.");
  const isJpeg = buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  const isPng = buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  const isWebp = buf.subarray(0, 4).toString("latin1") === "RIFF" && buf.subarray(8, 12).toString("latin1") === "WEBP";
  const ext = isWebp ? "webp" : isJpeg ? "jpg" : isPng ? "png" : null;
  if (!ext) throw bad("That file isn't a valid image.");
  return saveUpload(buf, ext);
}
async function removeUpload(ctx, url) {
  await deleteUpload(url);
}

/* ---------- Plot changes ---------- */

const PLOT_FIELDS = {
  details: ["type", "block", "w", "d", "area", "facing", "also", "description", "location", "images", "new_no"],
  status: ["status", "sold_price"],
  price: ["price_mode", "rate_sqft", "custom_price"],
  geometry: ["poly"]
};

async function readPlotInput(db, b, current, page) {
  const out = {};
  const cats = (await categories(db)).map((c) => c.id);
  const blocks = (await db.all("SELECT id FROM blocks")).map((r) => r.id);
  if ("type" in b) out.type = v.oneOf(b.type, "type", cats);
  if ("block" in b) out.block = b.block ? v.oneOf(b.block, "block", blocks) : null;
  if ("w" in b) out.w = v.num(b.w, "w", { min: 1, max: 1000 });
  if ("d" in b) out.d = v.num(b.d, "d", { min: 1, max: 1000 });
  if ("area" in b) out.area = v.num(b.area, "area", { min: 1, max: 500000 });
  if ("facing" in b) out.facing = v.list(b.facing, "facing", { max: 4 }).map((f) => v.oneOf(f, "facing", v.FACINGS));
  if ("also" in b) {
    out.also = [...new Set(v.list(b.also, "also", { max: 3 }).map((n) => v.num(n, "also", { min: 1, max: 99999, integer: true })))];
  }
  if ("description" in b) out.description = v.text(b.description, "description", { max: 2000, multiline: true });
  if ("location" in b) out.location = v.text(b.location, "location", { max: 300 });
  if ("images" in b) {
    const imgs = v.list(b.images, "images", { max: 12 }).map((u) => v.uploadUrl(u, "images"));
    const have = new Set(current ? current.images : []);
    if (imgs.some((u) => !have.has(u))) throw bad("Upload images with the Upload button.");
    out.images = imgs;
  }
  if ("new_no" in b && b.new_no != null && b.new_no !== "") out.new_no = v.num(b.new_no, "new_no", { min: 1, max: 99999, integer: true });
  if ("status" in b) out.status = v.oneOf(b.status, "status", STATUSES);
  if ("sold_price" in b) out.sold_price = v.num(b.sold_price, "sold_price", { min: 0, max: 1e10, integer: true });
  if ("price_mode" in b) out.price_mode = v.oneOf(b.price_mode, "price_mode", ["category", "sqft", "custom"]);
  if ("rate_sqft" in b) out.rate_sqft = v.num(b.rate_sqft, "rate_sqft", { min: 1, max: 1000000 });
  if ("custom_price" in b) out.custom_price = v.num(b.custom_price, "custom_price", { min: 1000, max: 1e10, integer: true });
  if ("poly" in b) out.poly = v.polygon(b.poly, "poly", page);

  const mode = out.price_mode || (current && current.price_mode);
  const rate = "rate_sqft" in out ? out.rate_sqft : current && current.rate_sqft;
  const custom = "custom_price" in out ? out.custom_price : current && current.custom_price;
  if (mode === "sqft" && !(rate > 0)) throw bad("Enter the price per sq ft.", { rate_sqft: "Enter the price per sq ft." });
  if (mode === "custom" && !(custom > 0)) throw bad("Enter the plot price.", { custom_price: "Enter the plot price." });
  return out;
}

function permsForChange(ctx, changes) {
  for (const [group, fields] of Object.entries(PLOT_FIELDS)) {
    if (!fields.some((f) => f in changes)) continue;
    need(ctx, { details: "plots.write", status: "plots.status", price: "prices.write", geometry: "geometry.write" }[group]);
  }
}

async function applyPlotUpdate(ctx, no, changes) {
  const { db } = ctx;
  const before = await getPlot(db, no);
  if (!before) throw new HttpError(404, `Plot ${no} doesn't exist.`);
  const now = Date.now();
  const set = {};
  for (const [k, val] of Object.entries(changes)) {
    if (k === "new_no") continue;
    set[k] = Array.isArray(val) ? JSON.stringify(val) : val;
  }
  if ("poly" in changes) set.c = JSON.stringify(centroid(changes.poly));
  if ("status" in changes && changes.status !== before.status) {
    set.status_changed_at = now;
    if (changes.status === "sold") {
      set.sold_at = now;
      if (!("sold_price" in changes) || changes.sold_price == null) set.sold_price = before.price;
    } else {
      set.sold_at = null;
      set.sold_price = null;
    }
  }
  if (changes.new_no && changes.new_no !== no) {
    if (await numberTaken(db, changes.new_no, no)) throw bad(`Plot number ${changes.new_no} is already used.`, { new_no: "Already used." });
    set.no = changes.new_no;
  }
  if ("also" in changes) {
    for (const n of changes.also) {
      if (n === (set.no || no) || await numberTaken(db, n, no)) throw bad(`Plot number ${n} is already used.`, { also: `${n} is already used.` });
    }
  }
  set.updated_at = now;
  const keys = Object.keys(set);
  const writes = [[`UPDATE plots SET ${keys.map((k) => k + " = ?").join(", ")} WHERE no = ?`, ...keys.map((k) => set[k]), no]];
  if (set.no) writes.push(["UPDATE enquiries SET plot_no = ? WHERE plot_no = ?", set.no, no]);
  await db.batch(writes);
  const after = await getPlot(db, set.no || no);
  await logPlotChanges(ctx, before, after, changes);
  const geometry = "poly" in changes || "new_no" in changes || "also" in changes || "type" in changes || "block" in changes ||
    ("status" in changes && (before.status === "hidden") !== (after.status === "hidden"));
  await ctx.plotsChanged(geometry);
  return after;
}

async function logPlotChanges(ctx, before, after, changes) {
  const { db, admin } = ctx;
  const id = after.no;
  const o = { entity: "plot", entityId: id };
  if (after.no !== before.no) await logActivity(db, admin, "plot.renumber", `Plot ${before.no} renumbered to ${after.no}`, { ...o, details: { from: before.no, to: after.no } });
  if (before.status !== after.status) {
    const action = after.status === "sold" ? "plot.sold" : "plot.status";
    await logActivity(db, admin, action, `Plot ${id} marked as ${STATUS_LABEL[after.status]}` + (after.status === "sold" ? ` (sale price ${lakhs(after.sold_price)})` : ""),
      { ...o, details: { from: before.status, to: after.status, sold_price: after.sold_price } });
  } else if (after.status === "sold" && before.sold_price !== after.sold_price) {
    await logActivity(db, admin, "plot.update", `Sale price of Plot ${id} set to ${lakhs(after.sold_price)}`, { ...o, details: { from: before.sold_price, to: after.sold_price } });
  }
  if (before.price !== after.price) {
    await logActivity(db, admin, "plot.price", `Price of Plot ${id} changed from ${lakhs(before.price)} to ${lakhs(after.price)}`,
      { ...o, details: { from: before.price, to: after.price, mode: after.price_mode, rate_sqft: after.rate_sqft } });
  }
  if ("poly" in changes) await logActivity(db, admin, "plot.geometry", `Outline of Plot ${id} edited on the map`, o);
  const detail = PLOT_FIELDS.details.filter((f) => f !== "new_no" && f in changes && JSON.stringify(before[f]) !== JSON.stringify(after[f]));
  if (detail.length) {
    const names = { type: "category", block: "block", w: "width", d: "depth", area: "area", facing: "facing", also: "extra numbers", description: "description", location: "location", images: "images" };
    await logActivity(db, admin, "plot.update", `Plot ${id} updated: ${detail.map((f) => names[f]).join(", ")}`,
      { ...o, details: Object.fromEntries(detail.filter((f) => f !== "description").map((f) => [f, { from: before[f], to: after[f] }])) });
  }
}

/* ---------- Website content ---------- */

async function validateSection(section, b, db) {
  const t = (val, f, o) => v.text(val, f, o);
  switch (section) {
    case "contact": {
      const phone = v.mobile(b.phone, "phone");
      const wa = v.mobile(b.whatsapp, "whatsapp");
      return {
        phone, phoneDisplay: t(b.phoneDisplay, "phoneDisplay", { max: 30 }) || phone.replace(/^\+91(\d{5})(\d{5})$/, "+91 $1 $2"),
        whatsapp: wa.slice(1), email: v.email(b.email, "email", { required: true }),
        officeAddress: t(b.officeAddress, "officeAddress", { min: 3, max: 200 }), hours: t(b.hours, "hours", { max: 80 })
      };
    }
    case "announcement":
      return { enabled: v.bool(b.enabled), text: t(b.text, "text", { max: 160, required: v.bool(b.enabled) }), link: v.link(b.link, "link") };
    case "hero":
      return {
        eyebrow: t(b.eyebrow, "eyebrow", { max: 80 }), title: t(b.title, "title", { min: 5, max: 120 }), lead: t(b.lead, "lead", { max: 400 }),
        images: v.list(b.images, "images", { max: 6 }).map((u) => v.uploadUrl(u, "images")),
        stats: v.list(b.stats, "stats", { max: 3 }).map((s, i) => ({
          label: t(s && s.label, `stats.${i}.label`, { min: 1, max: 24 }), value: t(s && s.value, `stats.${i}.value`, { min: 1, max: 10 }), small: t(s && s.small, `stats.${i}.small`, { max: 16 })
        }))
      };
    case "project":
      return {
        eyebrow: t(b.eyebrow, "eyebrow", { max: 60 }), heading: t(b.heading, "heading", { min: 3, max: 120 }),
        intro: t(b.intro, "intro", { max: 400 }), about: t(b.about, "about", { max: 300 })
      };
    case "amenities":
      return v.list(b.items, "items", { max: 12 }).map((a, i) => ({
        icon: v.oneOf(a && a.icon, `items.${i}.icon`, Object.keys(AMENITY_ICONS)),
        title: t(a && a.title, `items.${i}.title`, { min: 2, max: 60 }), text: t(a && a.text, `items.${i}.text`, { max: 240 })
      }));
    case "location": {
      const lat = v.num(b.lat, "lat", { min: -90, max: 90, required: true }), lng = v.num(b.lng, "lng", { min: -180, max: 180, required: true });
      return {
        heading: t(b.heading, "heading", { min: 3, max: 100 }), siteAddress: t(b.siteAddress, "siteAddress", { min: 5, max: 250 }), lat, lng,
        facts: v.list(b.facts, "facts", { max: 8 }).map((f, i) => ({ label: t(f && f.label, `facts.${i}.label`, { min: 1, max: 30 }), value: t(f && f.value, `facts.${i}.value`, { min: 1, max: 60 }) })),
        surveyNumbers: t(b.surveyNumbers, "surveyNumbers", { max: 600 })
      };
    }
    case "gallery":
      return v.list(b.items, "items", { max: 40 }).map((g, i) => ({ url: v.uploadUrl(g && g.url, `items.${i}.url`), caption: t(g && g.caption, `items.${i}.caption`, { max: 140 }) }));
    case "featuredPlots": {
      const nos = [...new Set(v.list(b.nos, "nos", { max: 8 }).map((n) => v.num(n, "nos", { min: 1, integer: true })))];
      for (const n of nos) if (!await db.get("SELECT 1 FROM plots WHERE no = ?", n)) throw bad(`Plot ${n} doesn't exist.`, { nos: `Plot ${n} doesn't exist.` });
      return nos;
    }
    case "emi":
      return {
        interestRate: v.num(b.interestRate, "interestRate", { min: 6, max: 16, required: true }),
        tenureYears: v.num(b.tenureYears, "tenureYears", { min: 1, max: 20, integer: true, required: true }),
        downPaymentPercent: v.num(b.downPaymentPercent, "downPaymentPercent", { min: 0, max: 90, integer: true, required: true })
      };
    case "seo":
      return { description: t(b.description, "description", { min: 50, max: 300 }) };
    case "pricing":
      if (typeof b.showPrices !== "boolean") throw bad("Choose whether to show prices.", { showPrices: "Required." });
      return { showPrices: b.showPrices };
    default:
      throw new HttpError(404, "No such section.");
  }
}
const SECTION_NAMES = {
  contact: "Contact information", announcement: "Announcement banner", hero: "Homepage banner", project: "Project description",
  amenities: "Amenities", location: "Location details", gallery: "Gallery", featuredPlots: "Featured plots", emi: "EMI defaults", seo: "Search description",
  pricing: "Price display"
};

/* ---------- Dashboard ---------- */

async function stats(db) {
  const plots = await plotSummaries(db);
  const by = (s) => plots.filter((p) => p.status === s);
  const sum = (list, f) => list.reduce((t, p) => t + (f(p) || 0), 0);
  const cats = (await categories(db)).map((c) => {
    const mine = plots.filter((p) => p.type === c.id);
    const n = (s) => mine.filter((p) => p.status === s).length;
    return { id: c.id, name: c.name, color: c.color, total: mine.length, available: n("available"), reserved: n("reserved"), sold: n("sold"), hidden: n("hidden") };
  });
  const day = 24 * 3600 * 1000;
  const since = Date.now() - 30 * day;
  const enq = await db.all("SELECT created_at, status FROM enquiries");
  const start = new Date(); start.setHours(0, 0, 0, 0);
  const days = [];
  for (let i = 29; i >= 0; i--) {
    const d0 = start.getTime() - i * day;
    days.push({ date: new Date(d0).toISOString().slice(0, 10), count: enq.filter((e) => e.created_at >= d0 && e.created_at < d0 + day).length });
  }
  return {
    plots: { total: plots.length, available: by("available").length, reserved: by("reserved").length, sold: by("sold").length, hidden: by("hidden").length },
    revenue: { sold: sum(by("sold"), (p) => p.sold_price ?? p.price), soldCount: by("sold").length, reservedValue: sum(by("reserved"), (p) => p.price), availableValue: sum(by("available"), (p) => p.price) },
    categories: cats,
    enquiries: {
      total: enq.length, last30: enq.filter((e) => e.created_at >= since).length,
      byStatus: Object.fromEntries(ENQ_STATUS.map((s) => [s, enq.filter((e) => e.status === s).length])), days
    },
    recentActivity: await db.all("SELECT id, at, admin_email, action, summary FROM activity ORDER BY id DESC LIMIT 12"),
    recentEnquiries: await db.all("SELECT id, created_at, name, plot_no, plot_label, kind, status FROM enquiries ORDER BY id DESC LIMIT 6")
  };
}

/* ---------- Router ---------- */

export async function handleAdmin(ctx) {
  const { req, res, db, url, ip } = ctx;
  const p = url.pathname.replace(/\/+$/, "");
  const M = req.method;
  let m;

  // Login: the one route that needs no session.
  if (p === "/api/admin/login" && M === "POST") {
    const lim = await loginIpLimit(db, ip);
    if (!lim.ok) throw new HttpError(429, `Too many sign-in attempts. Try again in ${Math.ceil(lim.retryAfter / 60)} minutes.`);
    const b = await readBody(req, 4 * 1024);
    const email = String(b.email || "").trim().toLowerCase().slice(0, 120);
    const password = String(b.password || "").slice(0, 200);
    const row = await db.get("SELECT * FROM admins WHERE email = ?", email);
    if (row && auth.isLocked(row)) {
      throw new HttpError(429, "This account is locked for 15 minutes after too many failed attempts.");
    }
    const ok = row && row.active ? await auth.verifyPassword(password, row.pass_hash) : (await auth.burnTime(password), false);
    if (!ok) {
      if (row) await auth.recordFailure(db, row);
      await logActivity(db, null, "auth.failed", `Failed sign-in for ${email || "(blank)"} from ${ip}`, { email: email || "unknown" });
      throw new HttpError(401, "The e-mail or password is incorrect.");
    }
    await auth.recordSuccess(db, row);
    if (auth.needsRehash(row.pass_hash)) await db.run("UPDATE admins SET pass_hash = ? WHERE id = ?", await auth.hashPassword(password), row.id);
    await auth.purgeSessions(db);
    const s = await auth.createSession(db, row.id, ip, req.headers["user-agent"]);
    await logActivity(db, row, "auth.login", `${row.name} signed in`, { entity: "admin", entityId: row.id });
    return sendJson(res, 200, { admin: adminView(row), csrf: s.csrf }, {
      "Set-Cookie": cookie(auth.COOKIE, s.token, { secure: platform().secureCookies, maxAge: auth.ABSOLUTE_MS / 1000 })
    });
  }

  if (!ctx.admin) throw new HttpError(401, "Please sign in.", { code: "signed_out" });
  const admin = ctx.admin;
  if (M !== "GET" && M !== "HEAD" && !auth.checkCsrf(ctx.session, req.headers["x-csrf-token"])) {
    throw new HttpError(403, "Your session expired. Reload the page and try again.", { code: "csrf" });
  }

  if (p === "/api/admin/me" && M === "GET") return sendJson(res, 200, { admin: adminView(admin), csrf: ctx.session.csrf, roles: auth.ROLES });
  if (p === "/api/admin/logout" && M === "POST") {
    await auth.destroySession(db, ctx.token);
    await logActivity(db, admin, "auth.logout", `${admin.name} signed out`, { entity: "admin", entityId: admin.id });
    return sendJson(res, 200, { ok: true }, { "Set-Cookie": cookie(auth.COOKIE, "", { secure: platform().secureCookies, maxAge: 0 }) });
  }
  if (p === "/api/admin/password" && M === "POST") {
    const b = await readBody(req, 4 * 1024);
    const row = await db.get("SELECT * FROM admins WHERE id = ?", admin.id);
    if (!(await auth.verifyPassword(String(b.current || ""), row.pass_hash))) throw bad("Your current password is incorrect.", { current: "Incorrect." });
    const problem = auth.passwordProblem(b.password, row.email);
    if (problem) throw bad(problem, { password: problem });
    if (b.password === b.current) throw bad("Choose a new password, different from the current one.", { password: "Must be different." });
    await db.run("UPDATE admins SET pass_hash = ?, must_change = 0 WHERE id = ?", await auth.hashPassword(b.password), admin.id);
    await auth.destroyOtherSessions(db, admin.id, ctx.token);
    await logActivity(db, admin, "auth.password", `${admin.name} changed their password`, { entity: "admin", entityId: admin.id });
    return sendJson(res, 200, { ok: true });
  }
  if (admin.must_change) throw new HttpError(403, "Please set a new password first.", { code: "password_change_required" });

  // Polled every few seconds by the panel so changes by other admins and new enquiries show up.
  if (p === "/api/admin/version" && M === "GET") {
    const rows = await db.all("SELECT key, value FROM meta WHERE key IN ('plotsVersion', 'geomVersion', 'siteVersion')");
    const meta = Object.fromEntries(rows.map((r) => [r.key, Number(r.value)]));
    const last = await db.get("SELECT MAX(id) id FROM enquiries");
    return sendJson(res, 200, { plots: meta.plotsVersion || 0, geom: meta.geomVersion || 0, site: meta.siteVersion || 0, enquiry: (last && last.id) || 0 });
  }

  if (p === "/api/admin/stats" && M === "GET") { need(ctx, "dashboard"); return sendJson(res, 200, await stats(db)); }

  /* ----- Plots ----- */
  if (p === "/api/admin/plots" && M === "GET") {
    need(ctx, "plots.read");
    const lay = await layout(db);
    const rest = JSON.stringify({
      categories: await categories(db),
      blocks: await db.all("SELECT id, label FROM blocks ORDER BY sort, id"),
      layout: { page: lay.page, ftPerPt: lay.ftPerPt, reserved: lay.reserved },
      facings: v.FACINGS,
      versions: { plots: Number(await getMeta(db, "plotsVersion")), geom: Number(await getMeta(db, "geomVersion")) }
    });
    return sendJson(res, 200, new RawJson('{"plots":' + (await plotsJson(db, "admin")) + "," + rest.slice(1)));
  }
  if (p === "/api/admin/plots" && M === "POST") {
    need(ctx, "plots.write");
    const b = await readBody(req, 50 * 1024);
    const lay = await layout(db);
    const no = v.num(b.no, "no", { min: 1, max: 99999, integer: true, required: true });
    if (await numberTaken(db, no)) throw bad(`Plot number ${no} is already used.`, { no: "Already used." });
    if (!b.type) throw bad("Choose a category.", { type: "Required." });
    if (!b.poly) throw bad("Place the plot on the map first.", { poly: "Required." });
    const input = await readPlotInput(db, b, null, lay.page);
    if (input.price_mode && input.price_mode !== "category") need(ctx, "prices.write");
    for (const n of input.also || []) if (n === no || await numberTaken(db, n)) throw bad(`Plot number ${n} is already used.`, { also: `${n} is already used.` });
    const now = Date.now();
    const area = input.area ?? (input.w && input.d ? Math.round(input.w * input.d) : polyAreaSqft(input.poly, lay.ftPerPt));
    const status = input.status || "available";
    await db.run(`INSERT INTO plots (no, also, type, block, w, d, area, facing, poly, c, status, price_mode, rate_sqft, custom_price, description, location, status_changed_at, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, 
      no, JSON.stringify(input.also || []), input.type, input.block ?? null, input.w ?? null, input.d ?? null, area,
      JSON.stringify(input.facing || []), JSON.stringify(input.poly), JSON.stringify(centroid(input.poly)), status,
      input.price_mode || "category", input.rate_sqft ?? null, input.custom_price ?? null, input.description || "", input.location || "", now, now, now);
    if (status === "sold") await db.run("UPDATE plots SET sold_at = ?, sold_price = ? WHERE no = ?", now, input.sold_price ?? (await getPlot(db, no)).price, no);
    const plot = await getPlot(db, no);
    await logActivity(db, admin, "plot.create", `Plot ${no} created (${plot.type}, ${STATUS_LABEL[status]}, ${lakhs(plot.price)})`, { entity: "plot", entityId: no });
    await ctx.plotsChanged(true);
    return sendJson(res, 201, { plot });
  }
  if (p === "/api/admin/plots/bulk-status" && M === "POST") {
    need(ctx, "plots.status");
    const b = await readBody(req, 50 * 1024);
    const status = v.oneOf(b.status, "status", STATUSES);
    const nos = [...new Set(v.list(b.nos, "nos", { max: 1000 }).map((n) => v.num(n, "nos", { min: 1, integer: true })))];
    if (!nos.length) throw bad("Select at least one plot.");
    const changed = [];
    const writes = [];
    const now = Date.now();
    const current = new Map((await plotSummaries(db)).map((x) => [x.no, x]));
    for (const no of nos) {
      const before = current.get(no);
      if (!before || before.status === status) continue;
      const sold = status === "sold";
      writes.push(["UPDATE plots SET status = ?, status_changed_at = ?, sold_at = ?, sold_price = ?, updated_at = ? WHERE no = ?", status, now, sold ? now : null, sold ? before.price : null, now, no]);
      changed.push({ no, from: before.status });
    }
    await db.batch(writes);
    if (changed.length) {
      const list = changed.map((c) => c.no);
      await logActivity(db, admin, status === "sold" ? "plot.sold" : "plot.status",
        `${changed.length === 1 ? "Plot " + list[0] : changed.length + " plots"} marked as ${STATUS_LABEL[status]}` + (changed.length > 1 ? `: ${list.slice(0, 20).join(", ")}${list.length > 20 ? "…" : ""}` : ""),
        { entity: "plot", entityId: list.length === 1 ? list[0] : null, details: { to: status, plots: changed } });
      await ctx.plotsChanged(changed.some((c) => (c.from === "hidden") !== (status === "hidden")));
    }
    return sendJson(res, 200, { changed: changed.length });
  }
  if ((m = /^\/api\/admin\/plots\/(\d+)$/.exec(p))) {
    need(ctx, "plots.read");
    const no = intParam(m[1], "plot");
    if (M === "GET") {
      const plot = await getPlot(db, no);
      if (!plot) throw new HttpError(404, `Plot ${no} doesn't exist.`);
      const enquiries = await db.all("SELECT id, created_at, name, phone, status FROM enquiries WHERE plot_no = ? ORDER BY id DESC", no);
      const history = await db.all("SELECT at, admin_email, summary FROM activity WHERE entity = 'plot' AND entity_id = ? ORDER BY id DESC LIMIT 30", String(no));
      return sendJson(res, 200, { plot, enquiries, history });
    }
    if (M === "PATCH") {
      const b = await readBody(req, 50 * 1024);
      const current = await getPlot(db, no);
      if (!current) throw new HttpError(404, `Plot ${no} doesn't exist.`);
      const changes = await readPlotInput(db, b, current, (await layout(db)).page);
      if (!Object.keys(changes).length) throw bad("Nothing to change.");
      permsForChange(ctx, changes);
      return sendJson(res, 200, { plot: await applyPlotUpdate(ctx, no, changes) });
    }
    if (M === "DELETE") {
      need(ctx, "plots.delete");
      const plot = await getPlot(db, no);
      if (!plot) throw new HttpError(404, `Plot ${no} doesn't exist.`);
      await db.run("DELETE FROM plots WHERE no = ?", no);
      for (const u of plot.images) await removeUpload(ctx, u);
      const site = await getSite(db);
      if (site.featuredPlots.includes(no)) {
        site.featuredPlots = site.featuredPlots.filter((n) => n !== no);
        await db.run("UPDATE settings SET value = ?, updated_at = ? WHERE key = 'site'", JSON.stringify(site), Date.now());
      }
      await logActivity(db, admin, "plot.delete", `Plot ${no} deleted (${plot.type}, was ${STATUS_LABEL[plot.status]})`, { entity: "plot", entityId: no, details: { plot: { ...plot, poly: undefined } } });
      await ctx.plotsChanged(true);
      return sendJson(res, 200, { ok: true });
    }
  }
  if ((m = /^\/api\/admin\/plots\/(\d+)\/images$/.exec(p)) && M === "POST") {
    need(ctx, "plots.write");
    const no = intParam(m[1], "plot");
    const plot = await getPlot(db, no);
    if (!plot) throw new HttpError(404, `Plot ${no} doesn't exist.`);
    if (plot.images.length >= 12) throw bad("A plot can have up to 12 images. Remove one first.");
    const b = await readBody(req, 4 * 1024 * 1024);
    const url2 = await saveImage(ctx, b.dataUrl);
    await db.run("UPDATE plots SET images = ?, updated_at = ? WHERE no = ?", JSON.stringify([...plot.images, url2]), Date.now(), no);
    await logActivity(db, admin, "plot.image", `Image added to Plot ${no}`, { entity: "plot", entityId: no });
    await ctx.plotsChanged(false);
    return sendJson(res, 201, { plot: await getPlot(db, no) });
  }
  if ((m = /^\/api\/admin\/plots\/(\d+)\/images\/remove$/.exec(p)) && M === "POST") {
    need(ctx, "plots.write");
    const no = intParam(m[1], "plot");
    const plot = await getPlot(db, no);
    if (!plot) throw new HttpError(404, `Plot ${no} doesn't exist.`);
    const b = await readBody(req, 4 * 1024);
    if (!plot.images.includes(b.url)) throw bad("That image isn't on this plot.");
    await db.run("UPDATE plots SET images = ?, updated_at = ? WHERE no = ?", JSON.stringify(plot.images.filter((u) => u !== b.url)), Date.now(), no);
    await removeUpload(ctx, b.url);
    await logActivity(db, admin, "plot.image", `Image removed from Plot ${no}`, { entity: "plot", entityId: no });
    await ctx.plotsChanged(false);
    return sendJson(res, 200, { plot: await getPlot(db, no) });
  }

  /* ----- Categories and pricing ----- */
  if ((m = /^\/api\/admin\/categories\/([a-z0-9-]+)$/.exec(p)) && M === "PATCH") {
    const cat = await db.get("SELECT * FROM categories WHERE id = ?", m[1]);
    if (!cat) throw new HttpError(404, "No such category.");
    const b = await readBody(req, 8 * 1024);
    const ch = {};
    if ("name" in b) ch.name = v.text(b.name, "name", { min: 2, max: 40 });
    if ("color" in b) ch.color = v.color(b.color, "color");
    if ("blurb" in b) ch.blurb = v.text(b.blurb, "blurb", { max: 300 });
    if ("pricing" in b) ch.pricing = v.oneOf(b.pricing, "pricing", ["fixed", "sqft"]);
    if ("base_price" in b) ch.base_price = v.num(b.base_price, "base_price", { min: 1000, max: 1e10, integer: true, required: true });
    if ("rate_sqft" in b) ch.rate_sqft = v.num(b.rate_sqft, "rate_sqft", { min: 1, max: 1000000 });
    if (["name", "color", "blurb"].some((k) => k in ch)) need(ctx, "content.write");
    if (["pricing", "base_price", "rate_sqft"].some((k) => k in ch)) need(ctx, "prices.write");
    const pricing = ch.pricing || cat.pricing;
    const rate = "rate_sqft" in ch ? ch.rate_sqft : cat.rate_sqft;
    if (pricing === "sqft" && !(rate > 0)) throw bad("Enter the price per sq ft.", { rate_sqft: "Required for per sq ft pricing." });
    if (!Object.keys(ch).length) throw bad("Nothing to change.");
    const before = (await plotSummaries(db)).filter((x) => x.type === cat.id);
    const keys = Object.keys(ch);
    await db.run(`UPDATE categories SET ${keys.map((k) => k + " = ?").join(", ")} WHERE id = ?`, ...keys.map((k) => ch[k]), cat.id);
    const after = (await plotSummaries(db)).filter((x) => x.type === cat.id);
    const moved = after.filter((x, i) => x.price !== before[i].price).length;
    const parts = [];
    if (ch.pricing && ch.pricing !== cat.pricing) parts.push(`pricing set to ${ch.pricing === "sqft" ? "per sq ft" : "fixed per plot"}`);
    if ("base_price" in ch && ch.base_price !== cat.base_price) parts.push(`plot price ${lakhs(cat.base_price)} → ${lakhs(ch.base_price)}`);
    if ("rate_sqft" in ch && ch.rate_sqft !== cat.rate_sqft) parts.push(`rate ₹${cat.rate_sqft || "–"} → ₹${ch.rate_sqft}/sq ft`);
    if (parts.length) await logActivity(db, admin, "plot.price", `${cat.name}: ${parts.join(", ")} (${moved} plot prices changed)`, { entity: "category", entityId: cat.id, details: { before: cat, changes: ch } });
    const other = keys.filter((k) => ["name", "color", "blurb"].includes(k));
    if (other.length) await logActivity(db, admin, "category.update", `${cat.name} updated: ${other.join(", ")}`, { entity: "category", entityId: cat.id });
    await ctx.plotsChanged(false);
    await ctx.siteChanged();
    return sendJson(res, 200, { category: { ...await db.get("SELECT * FROM categories WHERE id = ?", cat.id) }, changedPlots: moved });
  }
  if (p === "/api/admin/pricing/apply" && M === "POST") {
    need(ctx, "prices.write");
    const b = await readBody(req, 50 * 1024);
    const mode = v.oneOf(b.mode, "mode", ["category", "sqft"]);
    const rate = mode === "sqft" ? v.num(b.rate_sqft, "rate_sqft", { min: 1, max: 1000000, required: true }) : null;
    const nos = [...new Set(v.list(b.nos, "nos", { max: 2000 }).map((n) => v.num(n, "nos", { min: 1, integer: true })))];
    if (!nos.length) throw bad("Select at least one plot.");
    const before = Object.fromEntries((await plotSummaries(db)).map((x) => [x.no, x.price]));
    const now = Date.now();
    await db.batch(nos.map((n) => ["UPDATE plots SET price_mode = ?, rate_sqft = ?, custom_price = NULL, updated_at = ? WHERE no = ?", mode, rate, now, n]));
    const after = (await plotSummaries(db)).filter((x) => nos.includes(x.no));
    const moved = after.filter((x) => x.price !== before[x.no]);
    await logActivity(db, admin, "plot.price",
      `${nos.length} plots set to ${mode === "sqft" ? "₹" + rate + " per sq ft" : "their category price"} (${moved.length} prices changed)`,
      { entity: "plot", details: { mode, rate_sqft: rate, changes: moved.slice(0, 200).map((x) => ({ no: x.no, from: before[x.no], to: x.price })) } });
    await ctx.plotsChanged(false);
    return sendJson(res, 200, { changed: moved.length });
  }

  /* ----- Enquiries ----- */
  if (p === "/api/admin/enquiries" && M === "GET") {
    need(ctx, "enquiries.read");
    const rows = await db.all(`SELECT e.*, (SELECT COUNT(*) FROM enquiry_notes n WHERE n.enquiry_id = e.id) AS notes,
      (SELECT status FROM plots WHERE plots.no = e.plot_no) AS plot_status FROM enquiries e ORDER BY e.id DESC LIMIT 5000`);
    return sendJson(res, 200, { enquiries: rows.map((r) => ({ ...r, ip: undefined, ua: undefined })) });
  }
  if (p === "/api/admin/enquiries/bulk-delete" && M === "POST") {
    need(ctx, "enquiries.delete");
    const b = await readBody(req, 50 * 1024);
    const ids = [...new Set(v.list(b.ids, "ids", { max: 1000 }).map((n) => v.num(n, "ids", { min: 1, integer: true })))];
    const results = await db.batch(ids.flatMap((id) => [["DELETE FROM enquiry_notes WHERE enquiry_id = ?", id], ["DELETE FROM enquiries WHERE id = ?", id]]));
    const n = results.filter((_, i) => i % 2 === 1).reduce((t, rs) => t + rs.rowsAffected, 0);
    if (n) await logActivity(db, admin, "enquiry.delete", `${n} ${n === 1 ? "enquiry" : "enquiries"} deleted`, { entity: "enquiry", details: { ids } });
    return sendJson(res, 200, { deleted: n });
  }
  if ((m = /^\/api\/admin\/enquiries\/(\d+)$/.exec(p))) {
    need(ctx, "enquiries.read");
    const id = intParam(m[1], "enquiry");
    const e = await db.get("SELECT * FROM enquiries WHERE id = ?", id);
    if (!e) throw new HttpError(404, "That enquiry no longer exists.");
    if (M === "GET") {
      const notes = await db.all("SELECT id, admin_name, text, created_at FROM enquiry_notes WHERE enquiry_id = ? ORDER BY id", id);
      return sendJson(res, 200, { enquiry: { ...e, ip: undefined, ua: undefined }, notes });
    }
    if (M === "PATCH") {
      need(ctx, "enquiries.write");
      const b = await readBody(req, 4 * 1024);
      const status = v.oneOf(b.status, "status", ENQ_STATUS);
      if (status !== e.status) {
        await db.run("UPDATE enquiries SET status = ?, updated_at = ? WHERE id = ?", status, Date.now(), id);
        const cap = (s) => s[0].toUpperCase() + s.slice(1);
        await logActivity(db, admin, "enquiry.status", `Enquiry from ${e.name} moved from ${cap(e.status)} to ${cap(status)}`, { entity: "enquiry", entityId: id, details: { from: e.status, to: status } });
      }
      return sendJson(res, 200, { ok: true });
    }
    if (M === "DELETE") {
      need(ctx, "enquiries.delete");
      await db.batch([["DELETE FROM enquiry_notes WHERE enquiry_id = ?", id], ["DELETE FROM enquiries WHERE id = ?", id]]);
      await logActivity(db, admin, "enquiry.delete", `Enquiry from ${e.name} deleted`, { entity: "enquiry", entityId: id });
      return sendJson(res, 200, { ok: true });
    }
  }
  if ((m = /^\/api\/admin\/enquiries\/(\d+)\/notes$/.exec(p)) && M === "POST") {
    need(ctx, "enquiries.write");
    const id = intParam(m[1], "enquiry");
    const e = await db.get("SELECT id, name FROM enquiries WHERE id = ?", id);
    if (!e) throw new HttpError(404, "That enquiry no longer exists.");
    const b = await readBody(req, 8 * 1024);
    const txt = v.text(b.text, "text", { min: 1, max: 2000, multiline: true });
    const now = Date.now();
    await db.run("INSERT INTO enquiry_notes (enquiry_id, admin_id, admin_name, text, created_at) VALUES (?, ?, ?, ?, ?)", id, admin.id, admin.name, txt, now);
    await db.run("UPDATE enquiries SET updated_at = ? WHERE id = ?", now, id);
    await logActivity(db, admin, "enquiry.note", `Note added to the enquiry from ${e.name}`, { entity: "enquiry", entityId: id });
    return sendJson(res, 201, { ok: true });
  }

  /* ----- Website content ----- */
  if (p === "/api/admin/settings" && M === "GET") {
    need(ctx, "plots.read");
    return sendJson(res, 200, { site: await getSite(db), icons: AMENITY_ICONS, sections: SECTION_NAMES });
  }
  if ((m = /^\/api\/admin\/settings\/([a-zA-Z]+)$/.exec(p)) && M === "PUT") {
    const section = m[1];
    need(ctx, section === "pricing" ? "prices.write" : "content.write");
    if (!SECTION_NAMES[section]) throw new HttpError(404, "No such section.");
    const b = await readBody(req, 100 * 1024);
    const value = await validateSection(section, b, db);
    const site = await getSite(db);
    const old = site[section];
    site[section] = value;
    await db.run("UPDATE settings SET value = ?, updated_at = ? WHERE key = 'site'", JSON.stringify(site), Date.now());
    // Images taken out of the banner or gallery are deleted from storage.
    if (section === "hero" || section === "gallery") {
      const urls = (x) => (section === "hero" ? x.images : x.map((g) => g.url)) || [];
      const keep = new Set(urls(value));
      for (const u of urls(old || (section === "hero" ? { images: [] } : []))) if (!keep.has(u)) await removeUpload(ctx, u);
    }
    const what = section === "pricing" ? `Prices ${value.showPrices ? "shown" : "hidden"} on the website` : `${SECTION_NAMES[section]} updated`;
    await logActivity(db, admin, "settings.update", what, { entity: "settings", entityId: section, details: { from: old, to: value } });
    if (section === "pricing") await ctx.plotsChanged(false); // plot data carries prices too
    await ctx.siteChanged();
    return sendJson(res, 200, { site });
  }
  if (p === "/api/admin/uploads" && M === "POST") {
    if (!auth.can(admin, "content.write") && !auth.can(admin, "plots.write")) need(ctx, "content.write");
    const b = await readBody(req, 4 * 1024 * 1024);
    const url2 = await saveImage(ctx, b.dataUrl);
    return sendJson(res, 201, { url: url2 });
  }

  /* ----- Nearby places ----- */
  if (p === "/api/admin/places" || p.startsWith("/api/admin/places/")) return handlePlacesAdmin(ctx, p, M);

  /* ----- Activity log ----- */
  if (p === "/api/admin/activity" && M === "GET") {
    need(ctx, "activity.read");
    const where = [], args = [];
    const q = (url.searchParams.get("q") || "").trim().slice(0, 100);
    const action = url.searchParams.get("action") || "";
    const before = Number(url.searchParams.get("before")) || 0;
    if (q) { where.push("(summary LIKE ? OR admin_email LIKE ?)"); args.push(`%${q}%`, `%${q}%`); }
    if (action) { where.push("action LIKE ?"); args.push(action.replace(/[^a-z._]/g, "") + "%"); }
    if (before) { where.push("id < ?"); args.push(before); }
    const rows = await db.all(`SELECT id, at, admin_email, action, entity, entity_id, summary, details FROM activity ${where.length ? "WHERE " + where.join(" AND ") : ""} ORDER BY id DESC LIMIT 100`, ...args);
    return sendJson(res, 200, { items: rows.map((r) => ({ ...r, details: r.details ? JSON.parse(r.details) : null })) });
  }

  /* ----- Admin users (owner only) ----- */
  if (p === "/api/admin/users" && M === "GET") {
    need(ctx, "users.manage");
    return sendJson(res, 200, {
      users: await db.all("SELECT id, email, name, role, active, must_change, created_at, last_login, locked_until FROM admins ORDER BY id"),
      roles: auth.ROLES
    });
  }
  if (p === "/api/admin/users" && M === "POST") {
    need(ctx, "users.manage");
    const b = await readBody(req, 4 * 1024);
    const email = v.email(b.email, "email", { required: true });
    const name = v.text(b.name, "name", { min: 2, max: 60 });
    const role = v.oneOf(b.role, "role", Object.keys(auth.ROLES));
    if (await db.get("SELECT 1 FROM admins WHERE email = ?", email)) throw bad("An admin with this e-mail already exists.", { email: "Already exists." });
    const temp = auth.randomPassword();
    const r = await db.run("INSERT INTO admins (email, name, role, pass_hash, must_change, created_at) VALUES (?, ?, ?, ?, 1, ?)", email, name, role, await auth.hashPassword(temp), Date.now());
    await logActivity(db, admin, "user.create", `Admin ${email} added as ${auth.ROLES[role].label}`, { entity: "admin", entityId: r.lastInsertRowid });
    return sendJson(res, 201, { id: Number(r.lastInsertRowid), tempPassword: temp });
  }
  if ((m = /^\/api\/admin\/users\/(\d+)$/.exec(p))) {
    need(ctx, "users.manage");
    const id = intParam(m[1], "admin");
    const u = await db.get("SELECT * FROM admins WHERE id = ?", id);
    if (!u) throw new HttpError(404, "No such admin.");
    const owners = async () => (await db.get("SELECT COUNT(*) n FROM admins WHERE role = 'owner' AND active = 1")).n;
    if (M === "PATCH") {
      const b = await readBody(req, 4 * 1024);
      const ch = {};
      if ("name" in b) ch.name = v.text(b.name, "name", { min: 2, max: 60 });
      if ("role" in b) ch.role = v.oneOf(b.role, "role", Object.keys(auth.ROLES));
      if ("active" in b) ch.active = v.bool(b.active) ? 1 : 0;
      const losingOwner = u.role === "owner" && u.active && ((ch.role && ch.role !== "owner") || ch.active === 0);
      if (losingOwner && (await owners()) <= 1) throw bad("There must always be at least one active owner.");
      if (id === admin.id && (ch.active === 0 || (ch.role && ch.role !== u.role))) throw bad("You can't change your own role or deactivate yourself.");
      let temp = null;
      if (v.bool(b.resetPassword)) {
        temp = auth.randomPassword();
        ch.pass_hash = await auth.hashPassword(temp);
        ch.must_change = 1;
        ch.locked_until = null;
        ch.failed_logins = 0;
      }
      const keys = Object.keys(ch);
      if (!keys.length) throw bad("Nothing to change.");
      await db.run(`UPDATE admins SET ${keys.map((k) => k + " = ?").join(", ")} WHERE id = ?`, ...keys.map((k) => ch[k]), id);
      if (ch.active === 0 || temp || ch.role) await db.run("DELETE FROM sessions WHERE admin_id = ?", id);
      const what = [ch.role && `role ${auth.ROLES[ch.role].label}`, ch.active === 0 && "deactivated", ch.active === 1 && "activated", ch.name && "name", temp && "password reset"].filter(Boolean);
      await logActivity(db, admin, "user.update", `Admin ${u.email} updated: ${what.join(", ")}`, { entity: "admin", entityId: id });
      return sendJson(res, 200, { ok: true, tempPassword: temp });
    }
    if (M === "DELETE") {
      if (id === admin.id) throw bad("You can't delete your own account.");
      if (u.role === "owner" && (await owners()) <= 1) throw bad("There must always be at least one active owner.");
      await db.batch([["DELETE FROM sessions WHERE admin_id = ?", id], ["DELETE FROM admins WHERE id = ?", id]]);
      await logActivity(db, admin, "user.delete", `Admin ${u.email} removed`, { entity: "admin", entityId: id });
      return sendJson(res, 200, { ok: true });
    }
  }

  throw new HttpError(404, "Not found.");
}

export { priceOf, setMeta };
