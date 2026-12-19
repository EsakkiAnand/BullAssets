/**
 * Nearby places on the satellite map: floating landmark cards, road routes from the project,
 * and a route panel with travel modes. Places and their routes come from /api/public/places
 * (managed in the admin panel; routes are computed on the server by a real road router).
 *
 * Wide screens: each card floats in the direction of its place. When the place is on screen the
 * card sits on it, with a pointer. Otherwise it is pushed to the edge of the map, with an arrow
 * pointing the way. Cards never cover the plot layout, the map's own controls or each other.
 * Narrow screens: the cards become a scrollable strip along the bottom of the map.
 */
import { categoryOf, categoryIcon, modeIcon, formatDistance, formatDuration, decodePolyline } from "./place-icons.js";

const MODE_ORDER = ["drive", "two_wheeler", "walk"];
const RAIL_BELOW = 640; // px of map width
const GAP = 8;

const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

export function attach({ sat, box, url, logo, onNeedSatellite, onRestoreSatellite }) {
  let data = null;
  let selected = null; // place id
  let mode = "drive";
  let prevSatMode = null;
  let rail = false;
  let raf = 0;
  const sizes = new Map();

  const layer = document.createElement("div");
  layer.className = "nb-layer";
  layer.setAttribute("aria-label", "Nearby places");
  const dots = document.createElement("div");
  dots.className = "nb-dots";
  dots.setAttribute("aria-hidden", "true");
  const panel = document.createElement("section");
  panel.className = "nb-panel";
  panel.hidden = true;
  panel.setAttribute("aria-live", "polite");
  box.append(dots, layer, panel);

  /* ---------- Data ---------- */

  const byId = (id) => data && data.places.find((p) => p.id === id);
  const modesOf = (p) => MODE_ORDER.filter((m) => p.routes[m]);
  const mainRoute = (p) => { const m = modesOf(p)[0]; return m ? { mode: m, ...p.routes[m] } : null; };

  // v: the site version to ask for (lets the CDN cache it); without it the first URL is used.
  async function load(v) {
    try {
      const src = typeof v === "number" && v ? url.split("?")[0] + "?v=" + v : url;
      const r = await fetch(src, { cache: "no-store" });
      if (!r.ok) throw new Error("HTTP " + r.status);
      data = await r.json();
    } catch (e) {
      if (window.console) console.warn("[Nearby places] Couldn't load:", e);
      data = null;
    }
    render();
  }

  /* ---------- Cards ---------- */

  function cardHtml(p) {
    const c = categoryOf(p.category);
    const r = mainRoute(p);
    let main = "", rest = "";
    if (r) {
      const dist = formatDistance(r.distance), time = formatDuration(r.duration);
      const how = r.mode === "walk" ? "walk" : r.mode === "two_wheeler" ? "ride" : "drive";
      main = p.badge === "time" ? time : dist;
      rest = p.badge === "time" ? dist : time + " " + how;
    }
    return `<button type="button" class="nb-card${r ? "" : " no-route"}" data-place="${p.id}" style="--c:${c.color}" title="${esc(p.fullName || p.name)} (${esc(p.categoryLabel || c.label)})" aria-label="${esc(p.name)}${r ? ", " + esc(formatDistance(r.distance)) + ", " + esc(formatDuration(r.duration)) : ""}. Show the route.">
      <span class="nb-ico">${categoryIcon(p.category)}</span>
      <span class="nb-txt"><b>${esc(p.name)}</b><small>${r ? `<em>${esc(main)}</em>${esc(rest)}` : "Route unavailable"}</small></span>
      ${main ? `<span class="nb-val">${esc(main)}</span>` : ""}
      <span class="nb-dir" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M5 12h12M13 6l6 6-6 6"/></svg></span>
    </button>`;
  }

  function render() {
    const places = data && data.origin ? data.places : [];
    box.classList.toggle("has-nearby", places.length > 0);
    layer.innerHTML = places.map(cardHtml).join("");
    dots.innerHTML = places.map((p) => `<span class="nb-dot" data-dot="${p.id}" style="--c:${categoryOf(p.category).color}"></span>`).join("");
    sizes.clear();
    if (selected && !byId(selected)) closeRoute(false);
    else if (selected) { markSelected(); renderPanel(); drawRoute(false); }
    applyResponsive(true);
  }

  function markSelected() {
    layer.classList.toggle("has-selection", !!selected);
    layer.querySelectorAll(".nb-card").forEach((el) => {
      const on = Number(el.dataset.place) === selected;
      el.classList.toggle("is-selected", on);
      el.setAttribute("aria-pressed", String(on));
    });
    dots.querySelectorAll(".nb-dot").forEach((d) => d.classList.toggle("is-selected", Number(d.dataset.dot) === selected));
  }

  /* ---------- Layout (wide screens) ---------- */

  const overlap = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
  const grow = (r, k) => ({ x: r.x - k, y: r.y - k, w: r.w + 2 * k, h: r.h + 2 * k });

  function obstacles() {
    const base = box.getBoundingClientRect();
    const sel = ".sat-tools > *, .sat-legend, .sat-note, .nb-panel:not([hidden])";
    const els = [...box.querySelectorAll(sel)];
    const controls = box.closest(".plan-viewer") && box.closest(".plan-viewer").querySelector(".plan-controls");
    if (controls) els.push(controls);
    return els.filter((e) => e.offsetParent !== null).map((e) => {
      const r = e.getBoundingClientRect();
      return grow({ x: r.left - base.left, y: r.top - base.top, w: r.width, h: r.height }, 6);
    }).filter((r) => r.w > 0 && r.h > 0);
  }

  function layoutRect() {
    const pts = sat.layoutLngLats().map((q) => sat.project(q));
    const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
    const x = Math.min(...xs), y = Math.min(...ys);
    return grow({ x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y }, 10);
  }

  function schedule() {
    if (!raf) raf = requestAnimationFrame(() => { raf = 0; layout(); });
  }

  function layout() {
    if (!data || !data.places.length) return;
    const [W, H] = sat.size();
    if (!W || !H) return;
    // Dots at the places' real positions, whenever they're on screen.
    data.places.forEach((p) => {
      const d = dots.querySelector(`[data-dot="${p.id}"]`);
      if (!d) return;
      const [x, y] = sat.project(p);
      const on = x >= 0 && y >= 0 && x <= W && y <= H && Number.isFinite(x);
      d.classList.toggle("is-on", on);
      if (on) d.style.transform = `translate(${x}px, ${y}px)`;
    });
    if (rail) return;

    const frame = { x: 10, y: 10, w: W - 20, h: H - 20 };
    const lay = layoutRect();
    const blocked = obstacles().concat([lay]);
    const placed = [];
    const cx = lay.x + lay.w / 2, cy = lay.y + lay.h / 2;
    const order = [...data.places].sort((a, b) => (b.id === selected) - (a.id === selected) || ((mainRoute(a) || {}).distance || 1e9) - ((mainRoute(b) || {}).distance || 1e9));

    // Where a card of size w×h for place p can go, or null. Returns { rect, displaced }.
    function spot(p, w, h, px, py, below) {
      // 1. Ideal: sitting on the place, pointer down (the selected place's card goes below, clear of its pin).
      const iy = below ? py + 16 : py - h - 14;
      let x = px - w / 2, y = iy;
      let displaced = false;
      // 2. Never over the plot layout: slide outwards, away from its centre.
      if (overlap({ x, y, w, h }, lay)) {
        let dx = px - cx, dy = py - cy;
        const n = Math.hypot(dx, dy) || 1;
        dx /= n; dy /= n;
        if (!dx && !dy) dy = -1;
        for (let t = 8; t < 3000 && overlap({ x, y, w, h }, lay); t += 8) { x = px - w / 2 + dx * t; y = iy + dy * t; }
        displaced = true;
      }
      // 3. Inside the map.
      const nx = Math.min(Math.max(x, frame.x), frame.x + frame.w - w);
      const ny = Math.min(Math.max(y, frame.y), frame.y + frame.h - h);
      if (nx !== x || ny !== y) displaced = true;
      x = nx; y = ny;
      // 4. Clear of the controls, the layout and the other cards: slide along the edge it rests on,
      //    and if that edge is full, step one row inwards and slide again.
      const atL = x <= frame.x + 1, atR = x >= frame.x + frame.w - w - 1, atT = y <= frame.y + 1, atB = y >= frame.y + frame.h - h - 1;
      const sideEdge = (atL || atR) && !(atT || atB);
      const inX = atL ? 1 : atR ? -1 : 0, inY = atT ? 1 : atB ? -1 : 0;
      const free = (r) => r.x >= frame.x && r.y >= frame.y && r.x + w <= frame.x + frame.w && r.y + h <= frame.y + frame.h &&
        !blocked.some((b) => overlap(r, b)) && !placed.some((b) => overlap(grow(r, 3), b));
      const tries = sideEdge ? [["y", inX, 0]] : (atT || atB) ? [["x", 0, inY]] : [["y", 0, 0], ["x", 0, 0]];
      for (const [axis, sx, sy] of tries) {
        for (let row = 0; row < (sx || sy ? 8 : 1); row++) {
          const bx = x + sx * row * (w + GAP), by = y + sy * row * (h + GAP);
          for (let k = 0; k < 160; k++) {
            const off = (k % 2 ? 1 : -1) * Math.ceil(k / 2) * GAP;
            const r = axis === "y" ? { x: bx, y: by + off, w, h } : { x: bx + off, y: by, w, h };
            if (free(r)) return { rect: r, displaced: displaced || !!off || !!row };
          }
        }
      }
      return null;
    }

    for (const p of order) {
      const el = layer.querySelector(`[data-place="${p.id}"]`);
      if (!el) continue;
      let s = sizes.get(p.id);
      if (!s) {
        // Measure both sizes once: the full card and the compact one (icon and badge only).
        el.classList.remove("is-compact");
        const full = [el.offsetWidth, el.offsetHeight];
        el.classList.add("is-compact");
        const small = [el.offsetWidth, el.offsetHeight];
        el.classList.remove("is-compact");
        s = { full, small };
        sizes.set(p.id, s);
      }
      const [px, py] = sat.project(p);
      if (!Number.isFinite(px)) { el.classList.add("is-off"); continue; }
      const below = p.id === selected;
      let compact = false;
      let got = spot(p, s.full[0], s.full[1], px, py, below);
      if (!got && p.id !== selected) { compact = true; got = spot(p, s.small[0], s.small[1], px, py, below); }
      if (!got) { el.classList.add("is-off"); continue; }
      const { rect, displaced } = got;
      placed.push(rect);
      el.classList.remove("is-off");
      el.classList.toggle("is-compact", compact);
      el.classList.toggle("is-anchored", !displaced);
      el.classList.toggle("is-below", !displaced && below);
      el.classList.toggle("opens-left", compact && rect.x + rect.w / 2 > W / 2);
      el.style.transform = `translate(${Math.round(rect.x)}px, ${Math.round(rect.y)}px)`;
      const ang = Math.atan2(py - (rect.y + rect.h / 2), px - (rect.x + rect.w / 2)) * 180 / Math.PI;
      el.style.setProperty("--ang", ang.toFixed(1) + "deg");
    }
  }

  /* ---------- Responsive ---------- */

  function applyResponsive(force) {
    const narrow = box.clientWidth < RAIL_BELOW;
    if (narrow !== rail || force) {
      rail = narrow;
      layer.classList.toggle("is-rail", rail);
      box.classList.toggle("nb-rail-mode", rail);
      sizes.clear();
      layer.querySelectorAll(".nb-card").forEach((el) => { el.style.transform = ""; el.classList.remove("is-off", "is-anchored", "is-compact", "opens-left"); });
      // Leave room for the cards around the layout when the map is at its starting view.
      const has = !!(data && data.places.length);
      sat.setHomePadding(has
        ? (rail ? { top: 60, right: 16, bottom: 150, left: 16 } : { top: 70, right: 24, bottom: 56, left: 24 })
        : { top: 16, right: 16, bottom: 16, left: 16 });
      if (force && !selected) sat.home(false);
    }
    schedule();
  }

  /* ---------- Route ---------- */

  function routePadding() {
    const pw = panel.hidden ? 0 : panel.offsetWidth, ph = panel.hidden ? 0 : panel.offsetHeight;
    return rail
      ? { top: 100, right: 36, bottom: ph + 40, left: 36 }
      : { top: 80, right: 90, bottom: 70, left: pw + 60 };
  }

  function drawRoute(fit) {
    const p = byId(selected);
    if (!p) return;
    const r = p.routes[mode];
    const coords = r ? decodePolyline(r.polyline) : [];
    const c = categoryOf(p.category);
    sat.closePopup();
    sat.showRoute({
      coords,
      dashed: mode === "walk",
      from: data.origin,
      to: p,
      fromHtml: `<div class="rp-origin">${logo ? `<img src="${esc(logo)}" alt="">` : ""}<span><b>${esc(data.origin.label)}</b><small>Our project</small></span></div>`,
      toHtml: `<div class="rp-dest" style="--c:${c.color}"><span class="rp-dest-pin">${categoryIcon(p.category)}</span><b>${esc(p.name)}</b></div>`
    });
    if (fit) {
      const pts = [data.origin, p];
      const step = Math.max(1, Math.floor(coords.length / 60));
      for (let i = 0; i < coords.length; i += step) pts.push({ lat: coords[i][1], lng: coords[i][0] });
      sat.fitLngLats(pts, routePadding());
    }
  }

  function renderPanel() {
    const p = byId(selected);
    if (!p) return;
    const c = categoryOf(p.category);
    const avail = (data.modes || []).filter((m) => MODE_ORDER.includes(m.id));
    const r = p.routes[mode];
    const modeInfo = avail.find((m) => m.id === mode);
    panel.style.setProperty("--c", c.color);
    panel.setAttribute("aria-label", "Route to " + p.name);
    panel.innerHTML = `
      <header class="nb-p-head">
        <span class="nb-ico">${categoryIcon(p.category)}</span>
        <div><small>Route to</small><h3>${esc(p.name)}</h3><p>${esc(p.categoryLabel || c.label)}</p></div>
        <button type="button" class="nb-x" data-nb-close aria-label="Close route"><svg viewBox="0 0 24 24"><path d="M18 6 6 18M6 6l12 12"/></svg></button>
      </header>
      ${avail.length ? `<div class="nb-modes" role="group" aria-label="Travel mode">${avail.map((m) => {
        const mr = p.routes[m.id];
        return `<button type="button" data-nb-mode="${m.id}" class="${m.id === mode ? "is-active" : ""}" aria-pressed="${m.id === mode}" ${mr ? "" : "disabled"}>
          ${modeIcon(m.id)}<span>${esc(m.label)}</span><small>${mr ? esc(formatDuration(mr.duration)) : "—"}</small></button>`;
      }).join("")}</div>` : ""}
      ${r ? `<div class="nb-stats"><div><b>${esc(formatDuration(r.duration))}</b><span>Travel time</span></div><div><b>${esc(formatDistance(r.distance))}</b><span>Road distance</span></div></div>`
        : `<p class="nb-msg">${avail.length ? "No " + esc(modeInfo ? modeInfo.label.toLowerCase() : "") + " route was found to this place." : "The road route to this place isn't available right now."}</p>`}
      <ol class="nb-legs">
        <li class="is-from"><i></i><div><small>From</small><b>${esc(data.origin.label)}</b><span>Our project</span></div></li>
        <li class="is-to"><i></i><div><small>To</small><b>${esc(p.fullName || p.name)}</b><span>${p.lat.toFixed(5)}, ${p.lng.toFixed(5)}</span></div></li>
      </ol>
      <div class="nb-actions">
        <button type="button" class="btn btn-outline" data-nb-close>Close route</button>
      </div>
      <p class="nb-fine">${r ? "Typical travel time, without live traffic. " : ""}${esc(data.attribution || "")}</p>`;
  }

  function select(id) {
    const p = byId(id);
    if (!p) return;
    const first = !selected;
    selected = id;
    const ms = modesOf(p);
    if (!ms.includes(mode)) mode = ms[0] || "drive";
    if (first && onNeedSatellite) prevSatMode = onNeedSatellite();
    box.classList.add("is-routing");
    panel.hidden = false;
    panel.classList.remove("is-in");
    renderPanel();
    requestAnimationFrame(() => panel.classList.add("is-in"));
    markSelected();
    drawRoute(true);
    if (rail) {
      const el = layer.querySelector(`[data-place="${id}"]`);
      if (el) layer.scrollTo({ left: el.offsetLeft - 12, behavior: "smooth" });
    }
    schedule();
  }

  function closeRoute(goHome = true) {
    if (!selected) return;
    selected = null;
    sat.clearRoute();
    panel.hidden = true;
    panel.innerHTML = "";
    box.classList.remove("is-routing");
    markSelected();
    if (goHome) sat.home(true);
    if (prevSatMode && onRestoreSatellite) onRestoreSatellite(prevSatMode);
    prevSatMode = null;
    schedule();
  }

  /* ---------- Events ---------- */

  layer.addEventListener("click", (e) => {
    const card = e.target.closest("[data-place]");
    if (!card) return;
    const id = Number(card.dataset.place);
    if (id === selected) { drawRoute(true); return; }
    select(id);
  });
  panel.addEventListener("click", (e) => {
    if (e.target.closest("[data-nb-close]")) { closeRoute(); return; }
    const b = e.target.closest("[data-nb-mode]");
    if (b && !b.disabled && b.dataset.nbMode !== mode) {
      mode = b.dataset.nbMode;
      renderPanel();
      drawRoute(true);
    }
  });
  box.addEventListener("keydown", (e) => { if (e.key === "Escape" && selected) closeRoute(); });
  // Stop clicks and drags on the cards and panel from reaching the map underneath.
  for (const el of [layer, panel]) {
    for (const ev of ["mousedown", "touchstart", "pointerdown", "dblclick", "wheel"]) el.addEventListener(ev, (e) => { if (e.target !== el) e.stopPropagation(); }, { passive: true });
  }
  sat.onView((kind) => {
    if (kind === "anim") { layer.classList.add("is-zooming"); clearTimeout(layer._t); layer._t = setTimeout(() => layer.classList.remove("is-zooming"), 320); }
    schedule();
  });
  if (window.ResizeObserver) new ResizeObserver(() => applyResponsive(false)).observe(box);

  load();

  return {
    reload: load,
    close: () => closeRoute(),
    isRouting: () => !!selected
  };
}
