/**
 * Satellite view of the Nellai Emirates layout.
 *
 * The master plan PDF is georeferenced in assets/data/geo.json: a similarity transform
 * (uniform scale + rotation + shift, never a stretch) from PDF points to Web Mercator.
 * Both layers here use that one transform:
 *   - the plan picture (the PDF itself, clipped to the layout), placed with a CSS matrix;
 *   - one clickable polygon per plot, built from the same PDF coordinates.
 *
 * Map engine: Google Maps JavaScript API (satellite) when SITE_CONFIG.googleMapsApiKey is set,
 * otherwise Leaflet with Esri World Imagery, so the page still works without a key.
 */

const D2R = Math.PI / 180;

/* ---------- Geometry: PDF point <-> lng/lat ---------- */

export function makeTransform(geo, calibration) {
  let a = geo.transform.a, b = geo.transform.b;
  if (calibration && calibration.points && calibration.points.length >= 2) {
    const fit = fitSimilarity(calibration.points.map((p) => ({ pdf: p.pdf, w: lngLatToWorld(p.lngLat) })));
    if (fit) { a = fit.a; b = fit.b; }
  }
  return {
    a, b,
    toWorld(x, y) { return [a[0] * x - a[1] * y + b[0], a[1] * x + a[0] * y + b[1]]; },
    toLngLat(x, y) { return worldToLngLat(this.toWorld(x, y)); },
    fromLngLat(ll) {
      const w = lngLatToWorld(ll), d = a[0] * a[0] + a[1] * a[1];
      const u = w[0] - b[0], v = w[1] - b[1];
      return [(a[0] * u + a[1] * v) / d, (a[0] * v - a[1] * u) / d];
    }
  };
}
export function worldToLngLat(w) {
  return [w[0] * 360 - 180, Math.atan(Math.sinh(Math.PI * (1 - 2 * w[1]))) / D2R];
}
export function lngLatToWorld(ll) {
  const s = Math.sin(ll[1] * D2R);
  return [(ll[0] + 180) / 360, 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)];
}
/** Least-squares similarity fit, pdf -> world, from >= 2 point pairs. Returns {a, b, residuals (metres)}. */
export function fitSimilarity(pairs) {
  const n = pairs.length;
  if (n < 2) return null;
  let px = 0, py = 0, wx = 0, wy = 0;
  pairs.forEach((p) => { px += p.pdf[0]; py += p.pdf[1]; wx += p.w[0]; wy += p.w[1]; });
  px /= n; py /= n; wx /= n; wy /= n;
  let sxx = 0, re = 0, im = 0;
  pairs.forEach((p) => {
    const x = p.pdf[0] - px, y = p.pdf[1] - py, u = p.w[0] - wx, v = p.w[1] - wy;
    sxx += x * x + y * y;
    re += x * u + y * v;
    im += x * v - y * u;
  });
  if (!sxx) return null;
  const a = [re / sxx, im / sxx];
  const b = [wx - (a[0] * px - a[1] * py), wy - (a[1] * px + a[0] * py)];
  const lat = worldToLngLat([wx, wy])[1];
  const mPerWorld = 40075016.686 * Math.cos(lat * D2R);
  const residuals = pairs.map((p) => {
    const X = a[0] * p.pdf[0] - a[1] * p.pdf[1] + b[0], Y = a[1] * p.pdf[0] + a[0] * p.pdf[1] + b[1];
    return Math.hypot(X - p.w[0], Y - p.w[1]) * mPerWorld;
  });
  return { a, b, residuals, metresPerPt: Math.hypot(a[0], a[1]) * mPerWorld, rotationDeg: Math.atan2(a[1], a[0]) / D2R };
}

/** CSS matrix placing an image of the PDF box [x0,y0,x1,y1] (natural size w x h) given a function pdf -> screen px. */
function cssMatrix(box, w, h, toPx) {
  const [x0, y0, x1] = box;
  const p0 = toPx(x0, y0), p1 = toPx(x1, y0);
  const k = w / (x1 - x0); // image px per PDF pt
  // screen = alpha * pdf + beta (complex). alpha from the two corners.
  const dx = x1 - x0;
  const ar = (p1[0] - p0[0]) / dx, ai = (p1[1] - p0[1]) / dx;
  const m = [ar / k, ai / k, -ai / k, ar / k, p0[0], p0[1]];
  return "matrix(" + m.map((v) => +v.toFixed(6)).join(",") + ")";
}

/* ---------- Script loading ---------- */

function loadScript(src) {
  return new Promise((res, rej) => {
    const s = document.createElement("script");
    s.src = src; s.async = true;
    s.onload = res; s.onerror = () => rej(new Error("Could not load " + src));
    document.head.appendChild(s);
  });
}
function loadCss(href) {
  if (document.querySelector('link[href="' + href + '"]')) return;
  const l = document.createElement("link");
  l.rel = "stylesheet"; l.href = href;
  document.head.appendChild(l);
}
let googlePromise = null;
function loadGoogle(key) {
  if (window.google && window.google.maps && window.google.maps.Map) return Promise.resolve(window.google.maps);
  if (googlePromise) return googlePromise;
  googlePromise = new Promise((res, rej) => {
    const cb = "__neGmapsReady";
    window[cb] = () => res(window.google.maps);
    window.gm_authFailure = () => rej(new Error("google-auth"));
    loadScript("https://maps.googleapis.com/maps/api/js?key=" + encodeURIComponent(key) + "&v=weekly&callback=" + cb).catch(rej);
    setTimeout(() => rej(new Error("google-timeout")), 15000);
  });
  return googlePromise;
}
function loadLeaflet(base) {
  if (window.L && window.L.map) return Promise.resolve(window.L);
  loadCss(base + "leaflet.css");
  return loadScript(base + "leaflet.js").then(() => window.L);
}

/* ---------- Styles ---------- */

// Availability is drawn on top of the plan picture, which already shows the category colour.
// So category = fill colour of the plan, availability = this outline / tint. Never mixed.
export const STATUS_STYLE = {
  available: { stroke: "#ffffff", strokeOpacity: 0.55, weight: 1, fill: "#1f9d55", fillOpacity: 0 },
  booked: { stroke: "#b7791f", strokeOpacity: 1, weight: 2, fill: "#f0a020", fillOpacity: 0.55 },
  sold: { stroke: "#9b1c1c", strokeOpacity: 1, weight: 1.5, fill: "#d64541", fillOpacity: 0.62 },
  owners: { stroke: "#8a8a12", strokeOpacity: 1, weight: 1.5, fill: "#dfdf55", fillOpacity: 0.15 }
};
const OUT_STYLE = { fill: "#0b1a14", fillOpacity: 0.55 };
const SEL_STYLE = { stroke: "#ffd27a", strokeOpacity: 1, weight: 4 };

/* ---------- Main ---------- */

/**
 * opts: container, geo, plots (plots.json), apiKey, calibration, leafletBase,
 *       onPickPlot(no), describePlot(no) -> html, onReady, tooltip (element)
 */
export async function init(opts) {
  const geo = opts.geo;
  const T = makeTransform(geo, opts.calibration);
  const engine = opts.apiKey ? "google" : "leaflet";
  let api;
  if (engine === "google") {
    try {
      const gm = await loadGoogle(opts.apiKey);
      api = initGoogle(gm, opts, T);
      // A refused key is only reported after the map is created: wait for imagery or the failure.
      await new Promise((res, rej) => {
        let done = false;
        const finish = (fn) => { if (!done) { done = true; fn(); } };
        window.gm_authFailure = () => finish(() => rej(new Error("google-auth")));
        gm.event.addListenerOnce(api.map, "tilesloaded", () => finish(res));
        setTimeout(() => finish(res), 8000);
      });
    } catch (e) {
      opts.container.innerHTML = "";
      opts.container.className = opts.container.className.replace(/\s*is-blank/, "");
      if (window.console) console.warn("[Satellite] Google Maps unavailable (" + e.message + "), using Esri imagery instead.");
      const L = await loadLeaflet(opts.leafletBase);
      api = initLeaflet(L, opts, T);
    }
  } else {
    const L = await loadLeaflet(opts.leafletBase);
    api = initLeaflet(L, opts, T);
  }
  api.transform = T;
  return api;
}

function plotRings(plot, T) {
  return plot.poly.map((q) => T.toLngLat(q[0], q[1]));
}
function overlayBox(geo) { return geo.overlay.pdfBox; }
function findShape(data, key) {
  return typeof key === "string" ? (data.reserved || []).find((r) => r.id === key) : data.plots.find((q) => q.no === key);
}

/* ----- Leaflet engine (Esri World Imagery) ----- */

function initLeaflet(L, opts, T) {
  const geo = opts.geo, box = overlayBox(geo);
  const el = opts.container;
  const map = L.map(el, {
    zoomControl: false, attributionControl: true, scrollWheelZoom: false,
    maxZoom: 21, minZoom: 13, zoomSnap: 0.25, zoomDelta: 0.5, tap: true
  });
  map.attributionControl.setPrefix(false);
  const sat = L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}", {
    maxNativeZoom: 18, maxZoom: 21,
    attribution: "Imagery © Esri, Maxar, Earthstar Geographics"
  }).addTo(map);

  // Plan picture in its own pane, below the plot polygons.
  map.createPane("plan").style.zIndex = 350;
  const img = new Image();
  img.className = "sat-plan-img leaflet-zoom-animated";
  img.alt = "";
  img.decoding = "async";
  img.draggable = false;
  let hiRes = false;
  img.src = geo.overlay.imageSm;
  map.getPane("plan").appendChild(img);
  function place(zoom, center) {
    if (!img.naturalWidth) return;
    const toPx = zoom === undefined
      ? (x, y) => { const ll = T.toLngLat(x, y); const p = map.latLngToLayerPoint([ll[1], ll[0]]); return [p.x, p.y]; }
      : (x, y) => { const ll = T.toLngLat(x, y); const p = map._latLngToNewLayerPoint(L.latLng(ll[1], ll[0]), zoom, center); return [p.x, p.y]; };
    img.style.width = img.naturalWidth + "px";
    img.style.height = img.naturalHeight + "px";
    img.style.transform = cssMatrix(box, img.naturalWidth, img.naturalHeight, toPx);
  }
  img.onload = () => place();
  map.on("zoom viewreset moveend", () => place());
  map.on("zoomanim", (e) => place(e.zoom, e.center));
  map.on("zoomend", () => {
    if (!hiRes && map.getZoom() >= 18.5) { hiRes = true; img.src = geo.overlay.image; }
  });

  // Plot polygons.
  const layers = new Map();
  const group = L.featureGroup().addTo(map);
  function addPlot(p) {
    const ring = plotRings(p, T).map((c) => [c[1], c[0]]);
    const poly = L.polygon(ring, { weight: 1, color: "#fff", opacity: 0.5, fillOpacity: 0, fill: true, bubblingMouseEvents: false, className: "sat-plot" });
    poly.on("click", (e) => { opts.onPickPlot(p.no, { lat: e.latlng.lat, lng: e.latlng.lng }); });
    poly.on("mouseover", (e) => hover(p, e.originalEvent));
    poly.on("mousemove", (e) => hover(p, e.originalEvent));
    poly.on("mouseout", () => hover(null));
    poly.addTo(group);
    layers.set(p.no, poly);
  }
  opts.plots.plots.forEach(addPlot);
  // Owners' use areas: part of the layout, not for sale, no plot number.
  (opts.plots.reserved || []).forEach((r) => {
    const st = STATUS_STYLE.owners;
    const poly = L.polygon(plotRings(r, T).map((c) => [c[1], c[0]]), { weight: st.weight, color: st.stroke, opacity: 1, fillColor: st.fill, fillOpacity: 0.2, bubblingMouseEvents: false, className: "sat-plot" });
    poly.on("click", (e) => { popup.setLatLng(e.latlng).setContent(opts.reservedHtml(r)).openOn(map); });
    poly.addTo(group);
    layers.set(r.id, poly);
  });
  const outline = L.polygon(geo.outline.map((c) => [c[1], c[0]]), { color: "#ffd27a", weight: 2, fill: false, interactive: false, dashArray: "6 6" });

  function hover(p, ev) {
    const tip = opts.tooltip;
    if (!tip || !window.matchMedia("(hover: hover)").matches) return;
    if (!p) { tip.hidden = true; return; }
    const r = opts.viewer.getBoundingClientRect();
    tip.innerHTML = opts.describePlot(p.no);
    tip.hidden = false;
    tip.style.left = ev.clientX - r.left + "px";
    tip.style.top = ev.clientY - r.top + "px";
  }

  // Ctrl/Cmd + wheel to zoom (plain wheel keeps scrolling the page), always in full screen.
  el.addEventListener("wheel", (e) => {
    const fs = document.fullscreenElement === opts.viewer;
    if (!fs && !e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    const ll = map.mouseEventToLatLng(e);
    map.setZoomAround(ll, map.getZoom() - Math.sign(e.deltaY) * 0.5);
  }, { passive: false });

  const popup = L.popup({ className: "sat-popup", maxWidth: 280, autoPanPaddingTopLeft: [24, 70], autoPanPaddingBottomRight: [24, 24], closeButton: true });
  popup.on("remove", () => opts.onPopupClose && opts.onPopupClose());

  let homePad = { top: 16, right: 16, bottom: 16, left: 16 };
  const home = (animate) => {
    const ll = geo.outline.map((c) => [c[1], c[0]]);
    const o = { paddingTopLeft: [homePad.left, homePad.top], paddingBottomRight: [homePad.right, homePad.bottom] };
    if (animate) map.flyToBounds(L.latLngBounds(ll), { ...o, duration: 0.8 });
    else map.fitBounds(L.latLngBounds(ll), { ...o, animate: false });
  };
  home();

  // Routes (Nearby places): their own panes above the plots, never clickable, so plot clicks still work.
  map.createPane("route").style.zIndex = 450;
  map.createPane("routeMarkers").style.zIndex = 620;
  map.getPane("route").style.pointerEvents = "none";
  map.getPane("routeMarkers").style.pointerEvents = "none";
  let routeLayer = null;
  function clearRoute() { if (routeLayer) { map.removeLayer(routeLayer); routeLayer = null; } }
  function showRoute(o) {
    clearRoute();
    const g = L.layerGroup();
    const ll = (o.coords || []).map((c) => [c[1], c[0]]);
    if (ll.length > 1) {
      L.polyline(ll, { pane: "route", interactive: false, color: o.casing || "#0b3a8c", weight: 10, opacity: 0.55, lineCap: "round", lineJoin: "round", className: "route-casing" }).addTo(g);
      L.polyline(ll, { pane: "route", interactive: false, color: o.color || "#1a73e8", weight: 6, opacity: 1, lineCap: "round", lineJoin: "round", dashArray: o.dashed ? "1 11" : null, className: "route-line" + (o.dashed ? " is-dashed" : "") }).addTo(g);
    }
    const pin = (at, html, cls) => L.marker([at.lat, at.lng], { pane: "routeMarkers", interactive: false, keyboard: false, icon: L.divIcon({ className: "route-pin " + cls, html, iconSize: null }) }).addTo(g);
    if (o.from) pin(o.from, o.fromHtml || "", "is-origin");
    if (o.to) pin(o.to, o.toHtml || "", "is-dest");
    g.addTo(map);
    routeLayer = g;
    // Draw the line on, like a navigation app (solid lines only).
    if (!o.dashed) {
      const path = map.getPane("route").querySelector("path.route-line");
      if (path && path.getTotalLength) {
        const len = path.getTotalLength();
        path.style.strokeDasharray = len + " " + len;
        path.style.strokeDashoffset = String(len);
        path.getBoundingClientRect();
        path.style.transition = "stroke-dashoffset .9s cubic-bezier(.4,0,.2,1)";
        path.style.strokeDashoffset = "0";
        setTimeout(() => { path.style.transition = ""; path.style.strokeDasharray = ""; path.style.strokeDashoffset = ""; }, 1000);
      }
    }
  }

  // Text badges ("SOLD") at plot centres, shown once zoomed in far enough to read them.
  const badgeGroup = L.layerGroup().addTo(map);
  const badgeZoom = () => el.classList.toggle("badges-off", map.getZoom() < (opts.badgeMinZoom || 18));
  map.on("zoomend", badgeZoom);
  badgeZoom();

  const engineApi = {
    engine: "leaflet",
    map,
    addPlot,
    removePlot(no) { const l = layers.get(no); if (l) { group.removeLayer(l); layers.delete(no); } },
    setRing(no, p) { const l = layers.get(no); if (l) l.setLatLngs(plotRings(p, T).map((c) => [c[1], c[0]])); },
    setBadges(list) {
      badgeGroup.clearLayers();
      list.forEach((b) => {
        const ll = T.toLngLat(b.at[0], b.at[1]);
        L.marker([ll[1], ll[0]], {
          interactive: false, keyboard: false,
          icon: L.divIcon({ className: "sat-badge " + (b.cls || ""), html: "<span>" + b.text + "</span>", iconSize: null })
        }).addTo(badgeGroup);
      });
    },
    setStyle(no, s) {
      const l = layers.get(no);
      if (l) l.setStyle({ color: s.stroke, opacity: s.strokeOpacity, weight: s.weight, fillColor: s.fill, fillOpacity: s.fillOpacity });
    },
    setBase(on) { if (on) { if (!map.hasLayer(sat)) sat.addTo(map); } else if (map.hasLayer(sat)) map.removeLayer(sat); el.classList.toggle("is-blank", !on); },
    setPlanVisible(on) { img.style.display = on ? "" : "none"; },
    setPlanOpacity(v) { img.style.opacity = v; },
    setPlotsVisible(on) { if (on) group.addTo(map); else map.removeLayer(group); },
    setOutline(on) { if (on) outline.addTo(map); else map.removeLayer(outline); },
    bringToFront(no) { const l = layers.get(no); if (l) l.bringToFront(); },
    fitPlot(p, minZoom) {
      const ring = plotRings(p, T).map((c) => [c[1], c[0]]);
      const b = L.latLngBounds(ring);
      map.flyTo(b.getCenter(), Math.max(minZoom || 19, Math.min(20, map.getBoundsZoom(b.pad(3)))), { duration: 0.8 });
    },
    openPopup(p, html, at) {
      const ring = plotRings(p, T);
      const c = at ? [at.lat, at.lng] : centroidLL(ring);
      popup.setLatLng(c).setContent(html).openOn(map);
    },
    closePopup() { map.closePopup(popup); },
    zoom(k) { map.setZoom(map.getZoom() + (k > 1 ? 1 : -1)); },
    home,
    resize() { map.invalidateSize(); place(); },
    setHomePadding(p) { homePad = { ...homePad, ...p }; },
    project(ll) { const q = map.latLngToContainerPoint([ll.lat, ll.lng]); return [q.x, q.y]; },
    size() { const q = map.getSize(); return [q.x, q.y]; },
    onView(fn) {
      map.on("move zoom resize viewreset", () => fn("move"));
      map.on("zoomanim", () => fn("anim"));
    },
    showRoute,
    clearRoute,
    fitLngLats(list, pad) {
      const b = L.latLngBounds(list.map((q) => [q.lat, q.lng]));
      map.flyToBounds(b, { paddingTopLeft: [pad.left, pad.top], paddingBottomRight: [pad.right, pad.bottom], maxZoom: 18, duration: 0.9 });
    },
    // Calibration helpers
    addMarker(ll, o) {
      const m = L.marker([ll[1], ll[0]], { draggable: true, title: o.title || "" }).addTo(map);
      if (o.label) m.bindTooltip(o.label, { permanent: true, direction: "right", className: "cal-label" });
      m.on("drag dragend", () => { const q = m.getLatLng(); o.onMove([q.lng, q.lat]); });
      return { remove() { map.removeLayer(m); }, set(ll2) { m.setLatLng([ll2[1], ll2[0]]); } };
    },
    onClick(fn) { map.on("click", (e) => fn([e.latlng.lng, e.latlng.lat])); },
    refreshTransform(T2) {
      T = T2;
      layers.forEach((l, no) => {
        const p = findShape(opts.plots, no);
        l.setLatLngs(plotRings(p, T).map((c) => [c[1], c[0]]));
      });
      place();
    }
  };
  return wrap(engineApi, opts);
}

function centroidLL(ring) {
  let x = 0, y = 0;
  ring.forEach((c) => { x += c[0]; y += c[1]; });
  return [y / ring.length, x / ring.length];
}

/* ----- Google Maps engine ----- */

function initGoogle(gm, opts, T) {
  const geo = opts.geo, box = overlayBox(geo);
  const el = opts.container;
  const BLANK = [{ stylers: [{ visibility: "off" }] }];
  const map = new gm.Map(el, {
    mapTypeId: "satellite", tilt: 0, heading: 0, rotateControl: false,
    disableDefaultUI: true, keyboardShortcuts: true, gestureHandling: "cooperative",
    clickableIcons: false, maxZoom: 21, minZoom: 13, backgroundColor: "#efe9dc"
  });

  class PlanOverlay extends gm.OverlayView {
    constructor() {
      super();
      this.img = new Image();
      this.img.className = "sat-plan-img";
      this.img.alt = "";
      this.img.draggable = false;
      this.img.src = geo.overlay.imageSm;
      this.img.onload = () => this.draw();
      this.hi = false;
    }
    onAdd() { this.getPanes().mapPane.appendChild(this.img); }
    onRemove() { this.img.remove(); }
    draw() {
      const proj = this.getProjection();
      if (!proj || !this.img.naturalWidth) return;
      const toPx = (x, y) => { const ll = T.toLngLat(x, y); const p = proj.fromLatLngToDivPixel(new gm.LatLng(ll[1], ll[0])); return [p.x, p.y]; };
      this.img.style.position = "absolute";
      this.img.style.left = "0"; this.img.style.top = "0";
      this.img.style.width = this.img.naturalWidth + "px";
      this.img.style.height = this.img.naturalHeight + "px";
      this.img.style.transformOrigin = "0 0";
      this.img.style.transform = cssMatrix(box, this.img.naturalWidth, this.img.naturalHeight, toPx);
      if (!this.hi && map.getZoom() >= 18.5) { this.hi = true; this.img.src = geo.overlay.image; }
    }
  }
  const plan = new PlanOverlay();
  plan.setMap(map);

  const layers = new Map();
  let plotsShown = true;
  function addPlot(p) {
    const path = plotRings(p, T).map((c) => ({ lat: c[1], lng: c[0] }));
    const poly = new gm.Polygon({ paths: path, map, visible: plotsShown, strokeColor: "#fff", strokeOpacity: 0.5, strokeWeight: 1, fillColor: "#000", fillOpacity: 0, clickable: true, zIndex: 1 });
    poly.addListener("click", (e) => opts.onPickPlot(p.no, { lat: e.latLng.lat(), lng: e.latLng.lng() }));
    poly.addListener("mousemove", (e) => hover(p, e.domEvent));
    poly.addListener("mouseout", () => hover(null));
    layers.set(p.no, poly);
  }
  opts.plots.plots.forEach(addPlot);
  (opts.plots.reserved || []).forEach((r) => {
    const st = STATUS_STYLE.owners;
    const poly = new gm.Polygon({ paths: plotRings(r, T).map((c) => ({ lat: c[1], lng: c[0] })), map, strokeColor: st.stroke, strokeOpacity: 1, strokeWeight: st.weight, fillColor: st.fill, fillOpacity: 0.2, clickable: true, zIndex: 1 });
    poly.addListener("click", (e) => { info.setContent(opts.reservedHtml(r)); info.setPosition(e.latLng); info.open({ map }); });
    layers.set(r.id, poly);
  });
  const outline = new gm.Polyline({ path: geo.outline.map((c) => ({ lat: c[1], lng: c[0] })), strokeColor: "#ffd27a", strokeWeight: 2, clickable: false });

  function hover(p, ev) {
    const tip = opts.tooltip;
    if (!tip || !ev || !window.matchMedia("(hover: hover)").matches) { if (tip && !p) tip.hidden = true; return; }
    if (!p) { tip.hidden = true; return; }
    const r = opts.viewer.getBoundingClientRect();
    tip.innerHTML = opts.describePlot(p.no);
    tip.hidden = false;
    tip.style.left = ev.clientX - r.left + "px";
    tip.style.top = ev.clientY - r.top + "px";
  }

  const info = new gm.InfoWindow({ maxWidth: 280 });
  info.addListener("closeclick", () => opts.onPopupClose && opts.onPopupClose());

  let homePad = { top: 16, right: 16, bottom: 16, left: 16 };
  const home = () => {
    const b = new gm.LatLngBounds();
    geo.outline.forEach((c) => b.extend({ lat: c[1], lng: c[0] }));
    map.fitBounds(b, homePad);
  };
  home();

  // Screen positions for the Nearby places cards.
  class ProjOverlay extends gm.OverlayView { onAdd() {} draw() {} onRemove() {} }
  const proj = new ProjOverlay();
  proj.setMap(map);

  // HTML markers for the route's start and end.
  class HtmlMarker extends gm.OverlayView {
    constructor(at, html, cls) { super(); this.at = new gm.LatLng(at.lat, at.lng); this.div = document.createElement("div"); this.div.className = "route-pin " + cls; this.div.innerHTML = html; }
    onAdd() { this.getPanes().floatPane.appendChild(this.div); }
    draw() { const p = this.getProjection().fromLatLngToDivPixel(this.at); this.div.style.position = "absolute"; this.div.style.left = p.x + "px"; this.div.style.top = p.y + "px"; }
    onRemove() { this.div.remove(); }
  }
  let routeParts = [];
  function clearRoute() { routeParts.forEach((x) => x.setMap(null)); routeParts = []; }
  function showRoute(o) {
    clearRoute();
    const path = (o.coords || []).map((c) => ({ lat: c[1], lng: c[0] }));
    if (path.length > 1) {
      routeParts.push(new gm.Polyline({ path, map, clickable: false, strokeColor: o.casing || "#0b3a8c", strokeOpacity: 0.55, strokeWeight: 10, zIndex: 8 }));
      routeParts.push(o.dashed
        ? new gm.Polyline({ path, map, clickable: false, strokeOpacity: 0, zIndex: 9, icons: [{ icon: { path: gm.SymbolPath.CIRCLE, fillColor: o.color || "#1a73e8", fillOpacity: 1, strokeOpacity: 0, scale: 3 }, offset: "0", repeat: "12px" }] })
        : new gm.Polyline({ path, map, clickable: false, strokeColor: o.color || "#1a73e8", strokeOpacity: 1, strokeWeight: 6, zIndex: 9 }));
    }
    for (const [at, html, cls] of [[o.from, o.fromHtml, "is-origin"], [o.to, o.toHtml, "is-dest"]]) {
      if (!at) continue;
      const m = new HtmlMarker(at, html || "", cls);
      m.setMap(map);
      routeParts.push(m);
    }
  }

  class BadgeOverlay extends gm.OverlayView {
    constructor() { super(); this.items = []; this.box = document.createElement("div"); this.box.className = "sat-badges"; }
    onAdd() { this.getPanes().overlayLayer.appendChild(this.box); }
    onRemove() { this.box.remove(); }
    set(list) {
      this.items = list;
      this.box.innerHTML = list.map((b) => '<div class="sat-badge ' + (b.cls || "") + '"><span>' + b.text + "</span></div>").join("");
      this.draw();
    }
    draw() {
      const proj = this.getProjection();
      if (!proj) return;
      this.box.classList.toggle("badges-off", map.getZoom() < (opts.badgeMinZoom || 18));
      Array.from(this.box.children).forEach((d, i) => {
        const ll = T.toLngLat(this.items[i].at[0], this.items[i].at[1]);
        const p = proj.fromLatLngToDivPixel(new gm.LatLng(ll[1], ll[0]));
        d.style.left = p.x + "px";
        d.style.top = p.y + "px";
      });
    }
  }
  const badges = new BadgeOverlay();
  badges.setMap(map);

  const engineApi = {
    engine: "google",
    map,
    addPlot,
    removePlot(no) { const l = layers.get(no); if (l) { l.setMap(null); layers.delete(no); } },
    setRing(no, p) { const l = layers.get(no); if (l) l.setPath(plotRings(p, T).map((c) => ({ lat: c[1], lng: c[0] }))); },
    setBadges(list) { badges.set(list); },
    setStyle(no, s) {
      const l = layers.get(no);
      if (l) l.setOptions({ strokeColor: s.stroke, strokeOpacity: s.strokeOpacity, strokeWeight: s.weight, fillColor: s.fill, fillOpacity: s.fillOpacity, zIndex: s.z || 1 });
    },
    setBase(on) {
      if (on) map.setOptions({ mapTypeId: "satellite", styles: null });
      else map.setOptions({ mapTypeId: "roadmap", styles: BLANK });
      el.classList.toggle("is-blank", !on);
    },
    setPlanVisible(on) { plan.img.style.display = on ? "" : "none"; },
    setPlanOpacity(v) { plan.img.style.opacity = v; },
    setPlotsVisible(on) { plotsShown = on; layers.forEach((l) => l.setVisible(on)); },
    setOutline(on) { outline.setMap(on ? map : null); },
    bringToFront() {},
    fitPlot(p, minZoom) {
      const b = new gm.LatLngBounds();
      plotRings(p, T).forEach((c) => b.extend({ lat: c[1], lng: c[0] }));
      map.panTo(b.getCenter());
      map.setZoom(Math.max(minZoom || 19, Math.min(20, map.getZoom())));
    },
    openPopup(p, html, at) {
      const ring = plotRings(p, T);
      const c = at || (() => { const q = centroidLL(ring); return { lat: q[0], lng: q[1] }; })();
      info.setContent(html);
      info.setPosition(c);
      info.open({ map });
    },
    closePopup() { info.close(); },
    zoom(k) { map.setZoom(map.getZoom() + (k > 1 ? 1 : -1)); },
    home,
    resize() { gm.event.trigger(map, "resize"); plan.draw(); },
    setHomePadding(p) { homePad = { ...homePad, ...p }; },
    project(ll) {
      const pr = proj.getProjection();
      if (!pr) return [NaN, NaN];
      const q = pr.fromLatLngToContainerPixel(new gm.LatLng(ll.lat, ll.lng));
      return [q.x, q.y];
    },
    size() { return [el.clientWidth, el.clientHeight]; },
    onView(fn) { map.addListener("bounds_changed", () => fn("move")); },
    showRoute,
    clearRoute,
    fitLngLats(list, pad) {
      const b = new gm.LatLngBounds();
      list.forEach((q) => b.extend(q));
      map.fitBounds(b, pad);
      gm.event.addListenerOnce(map, "idle", () => { if (map.getZoom() > 18) map.setZoom(18); });
    },
    addMarker(ll, o) {
      const m = new gm.Marker({ position: { lat: ll[1], lng: ll[0] }, map, draggable: true, title: o.title || "", label: o.label ? { text: String(o.label), color: "#fff", fontWeight: "700" } : undefined });
      m.addListener("drag", () => { const q = m.getPosition(); o.onMove([q.lng(), q.lat()]); });
      m.addListener("dragend", () => { const q = m.getPosition(); o.onMove([q.lng(), q.lat()]); });
      return { remove() { m.setMap(null); }, set(ll2) { m.setPosition({ lat: ll2[1], lng: ll2[0] }); } };
    },
    onClick(fn) { map.addListener("click", (e) => fn([e.latLng.lng(), e.latLng.lat()])); },
    refreshTransform(T2) {
      T = T2;
      layers.forEach((l, no) => {
        const p = findShape(opts.plots, no);
        l.setPath(plotRings(p, T).map((c) => ({ lat: c[1], lng: c[0] })));
      });
      plan.draw();
    }
  };
  return wrap(engineApi, opts);
}

/* ----- Engine-independent behaviour: modes, opacity, status paint, selection ----- */

function wrap(E, opts) {
  let mode = "both", opacity = 0.85, selectedNo = null;
  let lastPaint = null;

  function applyMode() {
    E.setBase(mode !== "plan");
    E.setPlanVisible(mode !== "sat");
    E.setPlanOpacity(mode === "plan" ? 1 : opacity);
    E.setPlotsVisible(mode !== "sat");
    E.setOutline(mode === "sat");
  }
  applyMode();

  /**
   * paint({ status: no -> "available"|"booked"|"sold"|"owners", out: no -> bool, selected: no|null })
   */
  function paint(state) {
    lastPaint = state;
    opts.plots.plots.forEach((p) => {
      const styles = opts.statusStyle || STATUS_STYLE;
      const s = styles[state.status(p.no)] || styles.available;
      let st = Object.assign({}, s);
      if (state.out(p.no)) st = Object.assign(st, OUT_STYLE, { strokeOpacity: 0.25 });
      if (state.selected === p.no) st = Object.assign(st, SEL_STYLE, { z: 5 });
      E.setStyle(p.no, st);
    });
    if (state.selected != null) E.bringToFront(state.selected);
    if (state.badge) {
      E.setBadges(opts.plots.plots.map((p) => {
        const b = state.badge(p.no);
        return b ? { at: p.c, text: b.text, cls: b.cls } : null;
      }).filter(Boolean));
    }
    selectedNo = state.selected;
  }

  return {
    engine: E.engine,
    map: E.map,
    setMode(m) { mode = m; applyMode(); },
    getMode() { return mode; },
    setOpacity(v) { opacity = v; if (mode === "both") E.setPlanOpacity(v); },
    showPlots(on) { E.setPlotsVisible(on); },
    paint,
    select(p, html, at, fly) {
      if (!p) { E.closePopup(); return; }
      if (fly) E.fitPlot(p, 19);
      if (html) E.openPopup(p, html, at);
    },
    closePopup: E.closePopup,
    zoom: E.zoom,
    reset() { E.closePopup(); E.home(); },
    resize: E.resize,
    /* Nearby places and routes (see nearby.js). Positions are {lat, lng}. */
    home: (animate) => E.home(animate),
    setHomePadding: E.setHomePadding,
    project: E.project,
    size: E.size,
    onView: E.onView,
    showRoute: E.showRoute,
    clearRoute: E.clearRoute,
    fitLngLats: E.fitLngLats,
    layoutLngLats() { return opts.geo.outline.map((c) => ({ lat: c[1], lng: c[0] })); },
    addMarker: E.addMarker,
    onClick: E.onClick,
    refreshTransform(T2) { E.refreshTransform(T2); if (lastPaint) paint(lastPaint); },
    /** Replace the plot list (plots added, removed, renumbered or re-outlined) and repaint. */
    setPlots(data) {
      const next = new Map(data.plots.map((p) => [p.no, p]));
      opts.plots.plots.forEach((p) => { if (!next.has(p.no)) E.removePlot(p.no); });
      const had = new Set(opts.plots.plots.map((p) => p.no));
      data.plots.forEach((p) => { if (had.has(p.no)) E.setRing(p.no, p); else E.addPlot(p); });
      opts.plots = Object.assign({}, opts.plots, { plots: data.plots });
      if (lastPaint) paint(lastPaint);
    },
    /** Redraw one plot's outline while it is being edited (poly in plan coordinates). */
    previewRing(no, poly) { E.setRing(no, { poly }); },
    transform: null
  };
}
