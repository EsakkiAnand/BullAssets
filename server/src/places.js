/**
 * Nearby places: landmarks around the project (schools, hospitals, the town centre…) with real road
 * routes from the project. Managed in the admin panel; shown as cards on the website's satellite map.
 *
 * Each place stores the routes computed when it was last saved (see routing.js), so the website shows
 * real distances and travel times without calling the routing service for every visitor.
 */
import { getSite, logActivity, setMeta } from "./db.js";
import { sendJson, readBody, HttpError, bad } from "./http.js";
import * as auth from "./auth.js";
import * as v from "./validate.js";
import { computeRoutes, provider, sameOrigin, MODES } from "./routing.js";
import { BRAND } from "./defaults.js";

export const CATEGORIES = {
  school: "School", college: "College", hospital: "Hospital", bus: "Bus stand", railway: "Railway station",
  airport: "Airport", shopping: "Shopping", market: "Market", temple: "Temple", worship: "Place of worship",
  bank: "Bank / ATM", town: "Town centre", park: "Park", restaurant: "Restaurant", fuel: "Fuel station",
  office: "Government office", other: "Other"
};
const MAX_KM_FROM_PROJECT = 100;

function originOf(site) {
  const l = site.location || {};
  return l.lat != null && l.lng != null ? { lat: l.lat, lng: l.lng } : null;
}

function haversineKm(a, b) {
  const R = 6371, d = Math.PI / 180;
  const x = Math.sin(((b.lat - a.lat) * d) / 2) ** 2 + Math.cos(a.lat * d) * Math.cos(b.lat * d) * Math.sin(((b.lng - a.lng) * d) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}

function rowToPlace(r) {
  return {
    id: r.id, name: r.name, display_name: r.display_name, category: r.category, lat: r.lat, lng: r.lng,
    enabled: !!r.enabled, sort: r.sort, badge: r.badge, routes: r.routes ? JSON.parse(r.routes) : null,
    created_at: r.created_at, updated_at: r.updated_at
  };
}
async function allPlaces(db) {
  return (await db.all("SELECT * FROM places ORDER BY sort, id")).map(rowToPlace);
}

/** Bump the version the website polls, so open pages pick up the change. */
async function placesChanged(db) {
  await setMeta(db, "siteVersion", Date.now());
}

/* ---------- Public ---------- */

export async function publicPlaces(db) {
  const site = await getSite(db);
  const origin = originOf(site);
  const P = provider();
  const places = (await db.all("SELECT * FROM places WHERE enabled = 1 ORDER BY sort, id")).map(rowToPlace).map((p) => {
    // Routes from an old project location are wrong, so they're left out until an admin recalculates.
    const fresh = p.routes && sameOrigin(p.routes.origin, origin);
    const routes = {};
    if (fresh) {
      for (const [m, r] of Object.entries(p.routes.modes)) if (r && !r.error) routes[m] = { distance: r.distance, duration: r.duration, polyline: r.polyline };
    }
    return { id: p.id, name: p.display_name || p.name, fullName: p.name, category: p.category, categoryLabel: CATEGORIES[p.category] || "", lat: p.lat, lng: p.lng, badge: p.badge, routes };
  });
  const usedModes = new Set(places.flatMap((p) => Object.keys(p.routes)));
  return {
    origin: origin && { ...origin, label: BRAND.project },
    modes: Object.entries(MODES).filter(([id]) => usedModes.has(id)).map(([id, m]) => ({ id, label: m.label })),
    attribution: P.attribution,
    places
  };
}

/* ---------- Admin ---------- */

function need(ctx, perm) {
  if (!auth.can(ctx.admin, perm)) throw new HttpError(403, "Your role doesn't allow this.", { code: "forbidden" });
}

function readInput(b, origin, partial) {
  const out = {};
  if (!partial || "name" in b) out.name = v.text(b.name, "name", { min: 2, max: 80 });
  if (!partial || "display_name" in b) out.display_name = v.text(b.display_name, "display_name", { max: 40 });
  if (!partial || "category" in b) out.category = v.oneOf(b.category, "category", Object.keys(CATEGORIES));
  if (!partial || "lat" in b) out.lat = v.num(b.lat, "lat", { min: -90, max: 90, required: true });
  if (!partial || "lng" in b) out.lng = v.num(b.lng, "lng", { min: -180, max: 180, required: true });
  if (!partial || "badge" in b) out.badge = v.oneOf(b.badge || "distance", "badge", ["distance", "time"]);
  if ("enabled" in b) out.enabled = v.bool(b.enabled) ? 1 : 0;
  if (origin && out.lat != null && out.lng != null) {
    const km = haversineKm(origin, { lat: out.lat, lng: out.lng });
    if (km > MAX_KM_FROM_PROJECT) {
      const msg = `This point is ${Math.round(km)} km from the project. Check the latitude and longitude (are they swapped?).`;
      throw bad(msg, { lat: msg });
    }
  }
  return out;
}

function adminSummary(p, origin) {
  return { ...p, stale: !!p.routes && !sameOrigin(p.routes.origin, origin) };
}

export async function handlePlacesAdmin(ctx, p, M) {
  const { db, admin, req, res } = ctx;
  let m;
  const site = await getSite(db);
  const origin = originOf(site);

  if (p === "/api/admin/places" && M === "GET") {
    need(ctx, "plots.read");
    const P = provider();
    return sendJson(res, 200, {
      places: (await allPlaces(db)).map((x) => adminSummary(x, origin)),
      origin,
      categories: CATEGORIES,
      provider: { id: P.id, label: P.label, modes: P.modes.map((id) => ({ id, label: MODES[id].label })), attribution: P.attribution }
    });
  }

  if (p === "/api/admin/places" && M === "POST") {
    need(ctx, "content.write");
    if (!origin) throw bad("Set the project location (Website content → Location) first.");
    const b = await readBody(req, 8 * 1024);
    const input = readInput(b, origin, false);
    const routes = await computeRoutes(origin, input);
    const now = Date.now();
    const last = await db.get("SELECT MAX(sort) s FROM places");
    const r = await db.run(`INSERT INTO places (name, display_name, category, lat, lng, enabled, sort, badge, routes, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      input.name, input.display_name, input.category, input.lat, input.lng, input.enabled ?? 1, ((last && last.s) ?? -1) + 1, input.badge, JSON.stringify(routes), now, now);
    await logActivity(db, admin, "place.create", `Nearby place "${input.name}" added`, { entity: "place", entityId: r.lastInsertRowid });
    await placesChanged(db);
    const place = rowToPlace(await db.get("SELECT * FROM places WHERE id = ?", r.lastInsertRowid));
    return sendJson(res, 201, { place: adminSummary(place, origin) });
  }

  if (p === "/api/admin/places/reorder" && M === "POST") {
    need(ctx, "content.write");
    const b = await readBody(req, 16 * 1024);
    const ids = v.list(b.ids, "ids", { max: 500 }).map((n) => v.num(n, "ids", { min: 1, integer: true }));
    await db.batch(ids.map((id, i) => ["UPDATE places SET sort = ? WHERE id = ?", i, id]));
    await placesChanged(db);
    return sendJson(res, 200, { ok: true });
  }

  if ((m = /^\/api\/admin\/places\/(\d+)(\/recalculate)?$/.exec(p))) {
    const id = Number(m[1]);
    const row = await db.get("SELECT * FROM places WHERE id = ?", id);
    if (!row) throw new HttpError(404, "That place no longer exists.");
    const place = rowToPlace(row);

    if (m[2] && M === "POST") {
      need(ctx, "content.write");
      if (!origin) throw bad("Set the project location (Website content → Location) first.");
      const routes = await computeRoutes(origin, place);
      await db.run("UPDATE places SET routes = ?, updated_at = ? WHERE id = ?", JSON.stringify(routes), Date.now(), id);
      await placesChanged(db);
      return sendJson(res, 200, { place: adminSummary(rowToPlace(await db.get("SELECT * FROM places WHERE id = ?", id)), origin) });
    }
    if (m[2]) throw new HttpError(404, "Not found.");

    if (M === "PATCH") {
      need(ctx, "content.write");
      const b = await readBody(req, 8 * 1024);
      const ch = readInput(b, origin, true);
      if (!Object.keys(ch).length) throw bad("Nothing to change.");
      const moved = ("lat" in ch && ch.lat !== place.lat) || ("lng" in ch && ch.lng !== place.lng);
      if (moved && origin) ch.routes = JSON.stringify(await computeRoutes(origin, { lat: ch.lat ?? place.lat, lng: ch.lng ?? place.lng }));
      ch.updated_at = Date.now();
      const keys = Object.keys(ch);
      await db.run(`UPDATE places SET ${keys.map((k) => k + " = ?").join(", ")} WHERE id = ?`, ...keys.map((k) => ch[k]), id);
      const what = [];
      if ("enabled" in ch && !!ch.enabled !== place.enabled) what.push(ch.enabled ? "shown" : "hidden");
      if (moved) what.push("location moved, routes recalculated");
      if (["name", "display_name", "category", "badge"].some((k) => k in ch && ch[k] !== place[k])) what.push("details");
      if (what.length) await logActivity(db, admin, "place.update", `Nearby place "${ch.name || place.name}" updated: ${what.join(", ")}`, { entity: "place", entityId: id });
      await placesChanged(db);
      return sendJson(res, 200, { place: adminSummary(rowToPlace(await db.get("SELECT * FROM places WHERE id = ?", id)), origin) });
    }

    if (M === "DELETE") {
      need(ctx, "content.write");
      await db.run("DELETE FROM places WHERE id = ?", id);
      await logActivity(db, admin, "place.delete", `Nearby place "${place.name}" deleted`, { entity: "place", entityId: id });
      await placesChanged(db);
      return sendJson(res, 200, { ok: true });
    }
  }

  throw new HttpError(404, "Not found.");
}
