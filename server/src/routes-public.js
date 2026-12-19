/**
 * Public API used by the website: business details and content, plots with live status and prices,
 * the version numbers pages poll for live updates, and the enquiry form.
 */
import { plotSummaries, plotsJson, publicBlocksJson, categories, getMeta, getSite, logActivity } from "./db.js";
import { sendJson, readBody, HttpError, RawJson } from "./http.js";
import { AMENITY_ICONS, BRAND } from "./defaults.js";
import { rateLimiter } from "./auth.js";
import * as v from "./validate.js";
import { publicPlaces } from "./places.js";

const enquiryLimit = rateLimiter("enquiry", 6, 10 * 60 * 1000); // per IP: 6 enquiries in 10 minutes
async function versions(db) {
  const rows = await db.all("SELECT key, value FROM meta WHERE key IN ('plotsVersion', 'geomVersion', 'siteVersion')");
  const m = Object.fromEntries(rows.map((r) => [r.key, Number(r.value)]));
  return { plots: m.plotsVersion || 0, geom: m.geomVersion || 0, site: m.siteVersion || 0 };
}

/** Public data, and the version number that changes whenever that data changes. */
const VERSIONED = {
  "/api/public/plots": ["plots", publicPlots],
  "/api/public/site": ["site", publicConfig],
  "/api/public/places": ["site", publicPlaces]
};

/**
 * The page asks for data with ?v=<version>. A request for the current version can be cached by the CDN:
 * when the data changes, the version changes, so the page asks for a new URL. Any other v (missing,
 * old or made up) isn't cached, so nobody can plant an outdated copy under a future version.
 */
function cacheHeaders(url, current) {
  return url.searchParams.get("v") === String(current) ? { "Cache-Control": "public, max-age=0, s-maxage=86400" } : {};
}

/** Categories with the price the website shows: the lowest price of the plots still for sale. */
async function categoryPrices(db, plots) {
  return (await categories(db)).map((c) => {
    const mine = plots.filter((p) => p.type === c.id && p.status !== "hidden");
    const open = mine.filter((p) => p.status === "available" || p.status === "reserved");
    const prices = (open.length ? open : mine).map((p) => p.price).filter((n) => n > 0);
    const from = prices.length ? Math.min(...prices) : c.base_price;
    return {
      id: c.id, name: c.name, color: c.color, blurb: c.blurb,
      price: from, basePrice: c.base_price, pricing: c.pricing, rateSqft: c.rate_sqft,
      priceVaries: new Set(prices).size > 1, available: mine.filter((p) => p.status === "available").length
    };
  });
}

/** Prices are shown on the website unless an admin switched them off (Pricing page). */
export const showPrices = (site) => !site.pricing || site.pricing.showPrices !== false;

export async function publicConfig(db) {
  const site = await getSite(db);
  const prices = showPrices(site);
  let cats = await categoryPrices(db, await plotSummaries(db));
  if (!prices) cats = cats.map((x) => ({ ...x, price: null, basePrice: null, pricing: null, rateSqft: null, priceVaries: false }));
  const c = site.contact, loc = site.location;
  const forSale = cats.filter((x) => x.available > 0);
  return {
    brand: BRAND.company,
    project: BRAND.project,
    phone: c.phone, phoneDisplay: c.phoneDisplay, whatsapp: c.whatsapp, email: c.email,
    officeAddress: c.officeAddress, hours: c.hours,
    siteAddress: loc.siteAddress,
    mapQuery: BRAND.mapQuery,
    mapCoordinates: loc.lat != null && loc.lng != null ? { lat: loc.lat, lng: loc.lng } : null,
    emi: site.emi,
    plots: cats,
    showPrices: prices,
    minPrice: prices ? (forSale.length ? forSale : cats).reduce((m, x) => Math.min(m, x.price), Infinity) : null,
    formEndpoint: "/api/public/enquiries",
    formAccessKey: "",
    soldPlots: [], bookedPlots: [], statusSheetCsv: "",
    api: { plots: "/api/public/plots", version: "/api/public/version", site: "/api/public/site", places: "/api/public/places" },
    statusRefreshSeconds: 30,
    versions: await versions(db),
    content: {
      announcement: site.announcement,
      hero: site.hero,
      project: site.project,
      amenities: site.amenities.map((a) => ({ ...a, iconPath: AMENITY_ICONS[a.icon] || AMENITY_ICONS.pin })),
      location: { heading: loc.heading, facts: loc.facts, surveyNumbers: loc.surveyNumbers },
      gallery: site.gallery,
      featuredPlots: site.featuredPlots
    }
  };
}

export async function publicPlots(db) {
  const layout = JSON.parse(await getMeta(db, "layout"));
  const prices = showPrices(await getSite(db));
  const [plots, blocks, ver] = await Promise.all([plotsJson(db, "public", { prices }), publicBlocksJson(db), versions(db)]);
  const head = JSON.stringify({ source: layout.source, page: layout.page, ftPerPt: layout.ftPerPt, versions: ver, reserved: layout.reserved });
  return new RawJson(head.slice(0, -1) + ',"plots":' + plots + ',"blocks":' + blocks + "}");
}

export async function handlePublic(ctx) {
  const { req, res, db, url, ip } = ctx;
  const p = url.pathname;

  if (p === "/api/public/site-config.js" && req.method === "GET") {
    const js = "window.SITE_CONFIG = Object.assign(window.SITE_CONFIG || {}, " + JSON.stringify(await publicConfig(db)).replace(/</g, "\\u003c") + ");\n";
    // Loaded by every page view. A few seconds at the edge spares the database; pages then poll for changes.
    res.writeHead(200, { "Content-Type": "text/javascript; charset=utf-8", "Cache-Control": "public, max-age=0, s-maxage=10" });
    return res.end(js);
  }
  if (req.method === "GET" && VERSIONED[p]) {
    const [key, build] = VERSIONED[p];
    const [current, body] = await Promise.all([versions(db), build(db)]);
    return sendJson(res, 200, body, cacheHeaders(url, current[key]));
  }
  if (p === "/api/public/version" && req.method === "GET") {
    // Every open page polls this. A few seconds at the CDN takes the load off the database
    // and only delays updates by those seconds.
    return sendJson(res, 200, await versions(db), { "Cache-Control": "public, max-age=0, s-maxage=5, stale-while-revalidate=10" });
  }

  if (p === "/api/public/enquiries" && req.method === "POST") {
    const lim = await enquiryLimit(db, ip);
    if (!lim.ok) throw new HttpError(429, "Too many requests. Please try again in a few minutes, or call us.", { retryAfter: lim.retryAfter });
    const b = await readBody(req, 20 * 1024);
    // Spam bots fill the hidden "company" field: accept quietly and store nothing.
    if (b.company) return sendJson(res, 201, { ok: true });
    const e = {
      name: v.text(b.name, "name", { min: 2, max: 80 }),
      phone: v.mobile(b.phone, "phone"),
      email: v.email(b.email, "email"),
      kind: v.oneOf(b.kind || "visit", "kind", ["visit", "enquiry"]),
      visit_date: v.text(b.visitDate, "visitDate", { max: 10 }),
      call_time: v.text(b.callTime, "callTime", { max: 40 }),
      message: v.text(b.message, "message", { max: 1000, multiline: true }),
      interest: v.text(b.plot, "plot", { max: 200 }),
      plot_label: v.text(b.plotNo, "plotNo", { max: 20 })
    };
    if (e.visit_date && !/^\d{4}-\d{2}-\d{2}$/.test(e.visit_date)) e.visit_date = "";
    if (b.consent === false) throw new HttpError(400, "Please agree so that we can contact you.", { fields: { consent: "Required." } });

    let plotNo = null;
    const m = /\d+/.exec(e.plot_label);
    if (m) {
      const n = Number(m[0]);
      const row = await db.get("SELECT no, status FROM plots WHERE no = ? OR EXISTS (SELECT 1 FROM json_each(plots.also) WHERE value = ?)", n, n);
      if (!row || row.status === "hidden") throw new HttpError(400, "That plot number isn't on the plan.", { fields: { plotNo: "Not on the plan." } });
      if (row.status === "sold") throw new HttpError(409, "Sorry, Plot No. " + n + " has just been sold. Please choose another plot, or ask us about similar plots.", { code: "plot_sold", plot: row.no });
      plotNo = row.no;
    }
    const now = Date.now();
    const r = await db.run(`INSERT INTO enquiries (created_at, updated_at, name, phone, email, plot_no, plot_label, interest, kind, visit_date, call_time, message, ip, ua)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      now, now, e.name, e.phone, e.email, plotNo, e.plot_label, e.interest, e.kind, e.visit_date, e.call_time, e.message, ip, String(req.headers["user-agent"] || "").slice(0, 300));
    await logActivity(db, null, "enquiry.received", `New ${e.kind === "enquiry" ? "enquiry" : "site visit request"} from ${e.name}${plotNo ? " for Plot " + plotNo : ""}`,
      { entity: "enquiry", entityId: r.lastInsertRowid, email: "website" });
    return sendJson(res, 201, { ok: true, id: Number(r.lastInsertRowid) });
  }
  throw new HttpError(404, "Not found.");
}
