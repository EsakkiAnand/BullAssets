/**
 * Road routing for the Nearby Places feature. Routes are computed on the server only, when an admin
 * saves a place, and stored in the database, so visitors never trigger a routing request and API keys
 * never reach the browser.
 *
 * Provider (ROUTING_PROVIDER, or picked from whichever key is set):
 *   google  Google Routes API (GOOGLE_ROUTES_API_KEY). Driving, two-wheeler and walking.
 *           Google's terms only allow its routes on a Google map, so also set googleMapsApiKey in config.js.
 *   ors     openrouteservice (ORS_API_KEY). Driving and walking, OpenStreetMap data.
 *   osrm    OSRM on OpenStreetMap data (default, no key). Driving and walking.
 *           OSRM_DRIVE_URL / OSRM_WALK_URL point it at your own OSRM servers.
 */

export const MODES = {
  drive: { label: "Driving", google: "DRIVE" },
  two_wheeler: { label: "Two-wheeler", google: "TWO_WHEELER" },
  walk: { label: "Walking", google: "WALK" }
};

export class NoRouteError extends Error {}

const TIMEOUT_MS = 12000;
const UA = "real-estate-site-nearby-places/1.0";

async function fetchJson(url, init = {}) {
  let r;
  try {
    r = await fetch(url, { ...init, headers: { "User-Agent": UA, Accept: "application/json", ...(init.headers || {}) }, signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (e) {
    throw new Error(e.name === "TimeoutError" ? "The routing service didn't answer in time." : "Couldn't reach the routing service.");
  }
  const text = await r.text();
  let body = null;
  try { body = text ? JSON.parse(text) : null; } catch { /* not JSON */ }
  return { status: r.status, ok: r.ok, body };
}

/* ---------- Providers ---------- */

async function googleRoute(from, to, mode) {
  const key = process.env.GOOGLE_ROUTES_API_KEY;
  if (!key) throw new Error("GOOGLE_ROUTES_API_KEY isn't set.");
  const point = (p) => ({ location: { latLng: { latitude: p.lat, longitude: p.lng } } });
  const body = { origin: point(from), destination: point(to), travelMode: MODES[mode].google, units: "METRIC", languageCode: "en-IN" };
  if (mode !== "walk") body.routingPreference = "TRAFFIC_UNAWARE";
  const r = await fetchJson("https://routes.googleapis.com/directions/v2:computeRoutes", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Goog-Api-Key": key, "X-Goog-FieldMask": "routes.distanceMeters,routes.duration,routes.polyline.encodedPolyline" },
    body: JSON.stringify(body)
  });
  if (!r.ok) throw new Error("Google Routes: " + ((r.body && r.body.error && r.body.error.message) || "HTTP " + r.status));
  const route = r.body && r.body.routes && r.body.routes[0];
  if (!route || !route.polyline) throw new NoRouteError("No route found.");
  return { distance: route.distanceMeters || 0, duration: parseInt(route.duration, 10) || 0, polyline: route.polyline.encodedPolyline };
}

async function orsRoute(from, to, mode) {
  const key = process.env.ORS_API_KEY;
  if (!key) throw new Error("ORS_API_KEY isn't set.");
  const profile = { drive: "driving-car", walk: "foot-walking" }[mode];
  const r = await fetchJson("https://api.openrouteservice.org/v2/directions/" + profile, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: key },
    body: JSON.stringify({ coordinates: [[from.lng, from.lat], [to.lng, to.lat]], units: "m", instructions: false })
  });
  const code = r.body && r.body.error && r.body.error.code;
  if (!r.ok && [2009, 2010, 2004].includes(code)) throw new NoRouteError("No route found.");
  if (!r.ok) throw new Error("openrouteservice: " + ((r.body && r.body.error && r.body.error.message) || "HTTP " + r.status));
  const route = r.body && r.body.routes && r.body.routes[0];
  if (!route || !route.geometry) throw new NoRouteError("No route found.");
  return { distance: Math.round(route.summary.distance || 0), duration: Math.round(route.summary.duration || 0), polyline: route.geometry };
}

async function osrmRoute(from, to, mode) {
  const base = mode === "walk"
    ? process.env.OSRM_WALK_URL || "https://routing.openstreetmap.de/routed-foot/route/v1/foot/"
    : process.env.OSRM_DRIVE_URL || "https://routing.openstreetmap.de/routed-car/route/v1/driving/";
  const url = base.replace(/\/?$/, "/") + `${from.lng},${from.lat};${to.lng},${to.lat}?overview=full&geometries=polyline&alternatives=false&steps=false`;
  const r = await fetchJson(url);
  if (r.body && (r.body.code === "NoRoute" || r.body.code === "NoSegment")) throw new NoRouteError("No route found.");
  if (!r.ok || !r.body || r.body.code !== "Ok") throw new Error("OSRM: " + ((r.body && r.body.message) || "HTTP " + r.status));
  const route = r.body.routes[0];
  return { distance: Math.round(route.distance), duration: Math.round(route.duration), polyline: route.geometry };
}

const PROVIDERS = {
  google: { id: "google", label: "Google Maps", modes: ["drive", "two_wheeler", "walk"], attribution: "Routes © Google", route: googleRoute },
  ors: { id: "ors", label: "openrouteservice", modes: ["drive", "walk"], attribution: "Routes by openrouteservice · © OpenStreetMap contributors", route: orsRoute },
  osrm: { id: "osrm", label: "OSRM (OpenStreetMap)", modes: ["drive", "walk"], attribution: "Routes by OSRM · © OpenStreetMap contributors", route: osrmRoute }
};

export function provider() {
  const want = (process.env.ROUTING_PROVIDER || "").toLowerCase();
  if (PROVIDERS[want]) return PROVIDERS[want];
  if (process.env.GOOGLE_ROUTES_API_KEY) return PROVIDERS.google;
  if (process.env.ORS_API_KEY) return PROVIDERS.ors;
  return PROVIDERS.osrm;
}

/**
 * Road routes from the project to a place in every mode the provider supports.
 * Returns { provider, origin, computedAt, modes: { drive: {distance, duration, polyline} | {error, message} } }.
 * Never throws for a missing route: each mode records its own outcome.
 */
export async function computeRoutes(origin, dest) {
  const P = provider();
  const modes = {};
  await Promise.all(P.modes.map(async (m) => {
    try {
      modes[m] = await P.route(origin, dest, m);
    } catch (e) {
      modes[m] = { error: e instanceof NoRouteError ? "no_route" : "failed", message: e.message };
    }
  }));
  return { provider: P.id, origin: { lat: origin.lat, lng: origin.lng }, computedAt: Date.now(), modes };
}

export function sameOrigin(a, b) {
  return !!a && !!b && Math.abs(a.lat - b.lat) < 1e-6 && Math.abs(a.lng - b.lng) < 1e-6;
}
