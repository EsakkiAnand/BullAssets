// Nearby places: landmarks shown on the website's satellite map, with real road routes from the project.
import { $, $$, api, can, esc, icon, toast, toastError, confirmDialog, drawer, setBusy, showFieldErrors, loadingHtml, errorHtml, dateTime } from "./core.js";
import { PLACE_CATEGORIES, categoryIcon, modeIcon, formatDistance, formatDuration, decodePolyline } from "/assets/js/place-icons.js";

const ESRI = "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}";

export async function render(view) {
  const canEdit = can("content.write");
  let data = null;

  view.innerHTML = `<div class="page-head"><div><h1>Nearby places</h1><p>Landmarks shown around the satellite map on the website. Visitors click one to see the road route from the project.</p></div>
      <div class="page-actions">${canEdit ? `<button class="btn btn-outline" id="recalc-all" hidden>${icon("activity")}Recalculate routes</button><button class="btn btn-primary" id="add">${icon("plus")}Add place</button>` : ""}</div></div>
    <div id="notices"></div>
    <section class="card"><div class="table-wrap" id="list">${loadingHtml()}</div></section>
    <p class="small muted" id="provider" style="margin-top:.8rem"></p>`;

  async function load() {
    try {
      data = await api("GET", "/api/admin/places");
      draw();
    } catch (e) {
      $("#list", view).innerHTML = errorHtml(e);
      $("[data-retry]", view).addEventListener("click", load);
    }
  }

  const modes = () => data.provider.modes;
  function routeCell(p, m) {
    const r = p.routes && p.routes.modes[m];
    if (!p.routes) return '<span class="muted">—</span>';
    if (!r) return '<span class="muted small">Not calculated</span>';
    if (r.error) return `<span class="pill st-reserved" title="${esc(r.message || "")}">${r.error === "no_route" ? "No route" : "Failed"}</span>`;
    return `<b>${esc(formatDistance(r.distance))}</b><br><span class="small muted">${esc(formatDuration(r.duration))}</span>`;
  }

  function draw() {
    const P = data.provider;
    $("#provider", view).innerHTML = `Routes are calculated by <b>${esc(P.label)}</b> (${P.modes.map((m) => esc(m.label.toLowerCase())).join(", ")}) when a place is saved, and stored, so visitors never wait for them. ${esc(P.attribution)}.`;
    const stale = data.places.filter((p) => p.stale);
    const failed = data.places.filter((p) => p.routes && Object.values(p.routes.modes).some((r) => r.error === "failed"));
    $("#notices", view).innerHTML =
      (!data.origin ? `<div class="notice">${icon("alert")} Set the project's latitude and longitude in <a href="#/website">Website content → Location</a> first: routes start there.</div>` : "") +
      (stale.length ? `<div class="notice">${icon("alert")} The project location changed after ${stale.length === 1 ? "one place was" : stale.length + " places were"} saved. Their routes are hidden on the website until you recalculate them.</div>` : "") +
      (failed.length ? `<div class="notice">${icon("alert")} The routing service couldn't be reached for ${failed.length === 1 ? "one place" : failed.length + " places"}. Try “Recalculate” on ${failed.length === 1 ? "it" : "them"}.</div>` : "");
    const ra = $("#recalc-all", view);
    if (ra) ra.hidden = !(stale.length || failed.length);

    if (!data.places.length) {
      $("#list", view).innerHTML = `<div class="empty">${icon("pin")}<p><b>No nearby places yet.</b><br>Add schools, hospitals, the bus stand, the town centre and other landmarks near the project.</p>${canEdit ? `<button class="btn btn-primary" data-add>${icon("plus")}Add the first place</button>` : ""}</div>`;
      const b = $("[data-add]", view);
      if (b) b.addEventListener("click", () => openEditor(null));
      return;
    }
    $("#list", view).innerHTML = `<table class="table places-table"><thead><tr>
        ${canEdit ? '<th style="width:1%"></th>' : ""}<th>Place</th><th>Category</th>${modes().map((m) => `<th class="nowrap">${modeIcon(m.id, "ic-inline")} ${esc(m.label)}</th>`).join("")}<th>On website</th><th></th></tr></thead><tbody>
      ${data.places.map((p, i) => {
        const c = PLACE_CATEGORIES[p.category] || PLACE_CATEGORIES.other;
        return `<tr class="${p.enabled ? "" : "is-muted"}">
          ${canEdit ? `<td class="nowrap"><button class="btn btn-ghost btn-icon btn-sm" data-up="${p.id}" ${i ? "" : "disabled"} aria-label="Move up">${icon("up")}</button><button class="btn btn-ghost btn-icon btn-sm" data-down="${p.id}" ${i < data.places.length - 1 ? "" : "disabled"} aria-label="Move down">${icon("down")}</button></td>` : ""}
          <td><div class="place-cell"><span class="place-ico" style="--c:${c.color}">${categoryIcon(p.category)}</span><div><b>${esc(p.display_name || p.name)}</b>${p.display_name ? `<br><span class="small muted">${esc(p.name)}</span>` : ""}<br><a class="small" href="https://www.google.com/maps?q=${p.lat},${p.lng}" target="_blank" rel="noopener">${p.lat.toFixed(5)}, ${p.lng.toFixed(5)} ${icon("external", "ic-inline")}</a></div></div></td>
          <td>${esc(data.categories[p.category] || p.category)}<br><span class="small muted">Card shows ${p.badge === "time" ? "travel time" : "distance"}</span></td>
          ${modes().map((m) => `<td>${p.stale ? '<span class="pill st-reserved">Outdated</span>' : routeCell(p, m.id)}</td>`).join("")}
          <td>${canEdit ? `<label class="check"><input type="checkbox" data-toggle="${p.id}" ${p.enabled ? "checked" : ""}> ${p.enabled ? "Shown" : "Hidden"}</label>` : (p.enabled ? "Shown" : "Hidden")}</td>
          <td class="actions nowrap">${canEdit ? `<button class="btn btn-ghost btn-sm" data-edit="${p.id}">${icon("edit")}Edit</button>
            <button class="btn btn-ghost btn-sm" data-recalc="${p.id}" title="${p.routes ? "Calculated " + esc(dateTime(p.routes.computedAt)) : ""}">${icon("activity")}Recalculate</button>
            <button class="btn btn-ghost btn-icon btn-sm" data-del="${p.id}" aria-label="Delete ${esc(p.name)}">${icon("trash")}</button>` : ""}</td>
        </tr>`;
      }).join("")}</tbody></table>`;
  }

  const byId = (id) => data.places.find((p) => p.id === Number(id));
  function replace(place) {
    const i = data.places.findIndex((p) => p.id === place.id);
    if (i >= 0) data.places[i] = place; else data.places.push(place);
  }
  function routeSummary(place) {
    const parts = modes().map((m) => {
      const r = place.routes && place.routes.modes[m.id];
      return r && !r.error ? `${m.label.toLowerCase()} ${formatDistance(r.distance)} · ${formatDuration(r.duration)}` : null;
    }).filter(Boolean);
    return parts.length ? "Routes found: " + parts.join("; ") + "." : "Saved, but no road route was found. Check the location, or try Recalculate later.";
  }

  view.addEventListener("click", async (e) => {
    const t = e.target.closest("button");
    if (!t) return;
    if (t.id === "add") return openEditor(null);
    if (t.id === "recalc-all") {
      const todo = data.places.filter((p) => p.stale || (p.routes && Object.values(p.routes.modes).some((r) => r.error === "failed")));
      setBusy(t, true, `Recalculating 0/${todo.length}…`);
      let n = 0;
      try {
        for (const p of todo) {
          replace((await api("POST", `/api/admin/places/${p.id}/recalculate`)).place);
          t.innerHTML = `<span class="spinner"></span> Recalculating ${++n}/${todo.length}…`;
        }
        toast("Routes recalculated.");
      } catch (err) { toastError(err); }
      setBusy(t, false);
      draw();
      return;
    }
    if (t.dataset.edit) return openEditor(byId(t.dataset.edit));
    if (t.dataset.recalc) {
      setBusy(t, true, "Calculating…");
      try {
        const r = await api("POST", `/api/admin/places/${t.dataset.recalc}/recalculate`);
        replace(r.place);
        toast(routeSummary(r.place), "info", 6000);
        draw();
      } catch (err) { toastError(err); setBusy(t, false); }
      return;
    }
    if (t.dataset.del) {
      const p = byId(t.dataset.del);
      if (!(await confirmDialog({ title: "Delete this place?", message: `<b>${esc(p.name)}</b> will be removed from the website's map.`, confirmLabel: "Delete", danger: true }))) return;
      try {
        await api("DELETE", `/api/admin/places/${p.id}`);
        data.places = data.places.filter((x) => x.id !== p.id);
        toast("Place deleted.");
        draw();
      } catch (err) { toastError(err); }
      return;
    }
    if (t.dataset.up || t.dataset.down) {
      const id = Number(t.dataset.up || t.dataset.down);
      const i = data.places.findIndex((p) => p.id === id);
      const j = t.dataset.up ? i - 1 : i + 1;
      [data.places[i], data.places[j]] = [data.places[j], data.places[i]];
      draw();
      try { await api("POST", "/api/admin/places/reorder", { ids: data.places.map((p) => p.id) }); } catch (err) { toastError(err); load(); }
    }
  });
  view.addEventListener("change", async (e) => {
    const t = e.target;
    if (!t.dataset.toggle) return;
    try {
      const r = await api("PATCH", `/api/admin/places/${t.dataset.toggle}`, { enabled: t.checked });
      replace(r.place);
      toast(t.checked ? "Shown on the website." : "Hidden from the website.");
      draw();
    } catch (err) { t.checked = !t.checked; toastError(err); }
  });

  /* ---------- Add / edit ---------- */

  function openEditor(place) {
    const p = place || { name: "", display_name: "", category: "school", lat: "", lng: "", badge: "distance", enabled: true };
    const d = drawer({
      title: place ? "Edit place" : "Add nearby place",
      body: `<form id="place-form" novalidate>
        <label class="field"><span>Place name <i>*</i></span><input name="name" maxlength="80" required value="${esc(p.name)}" placeholder="e.g. Government Hospital, Tirunelveli"><small class="hint">The full name, shown in the route panel.</small><small class="err"></small></label>
        <label class="field"><span>Display name on the map</span><input name="display_name" maxlength="40" value="${esc(p.display_name)}" placeholder="Optional short name, e.g. Govt. Hospital"><small class="err"></small></label>
        <div class="field" data-field="category"><span>Category</span><div class="cat-pick">${Object.entries(PLACE_CATEGORIES).map(([k, c]) =>
          `<label style="--c:${c.color}"><input type="radio" name="category" value="${k}" ${k === p.category ? "checked" : ""}><span>${categoryIcon(k)}<small>${esc(c.label)}</small></span></label>`).join("")}</div><small class="err"></small></div>
        <div class="field"><span>Location</span>
          <div class="place-map" id="place-map"><div class="loading"><span class="spinner"></span>Loading map…</div></div>
          <small class="hint">Click the map or drag the pin to the exact entrance. The gold dot is the project.</small></div>
        <label class="field"><span>Paste coordinates or a Google Maps link</span><input id="paste" placeholder="8.7139, 77.7567  or  https://www.google.com/maps/…@8.71,77.75,17z"><small class="err" id="paste-err"></small></label>
        <div class="grid-2">
          <label class="field"><span>Latitude <i>*</i></span><input name="lat" inputmode="decimal" required value="${esc(p.lat)}"><small class="err"></small></label>
          <label class="field"><span>Longitude <i>*</i></span><input name="lng" inputmode="decimal" required value="${esc(p.lng)}"><small class="err"></small></label>
        </div>
        <div class="field" data-field="badge"><span>The card on the map shows</span>
          <div class="badge-pick"><label><input type="radio" name="badge" value="distance" ${p.badge !== "time" ? "checked" : ""}> Distance (e.g. 400 m)</label><label><input type="radio" name="badge" value="time" ${p.badge === "time" ? "checked" : ""}> Travel time (e.g. 10 min)</label></div></div>
        <label class="check"><input type="checkbox" name="enabled" ${p.enabled ? "checked" : ""}> Show on the website</label>
        <p class="small muted" style="margin-top:1rem">Distances and travel times are calculated from real roads by ${esc(data.provider.label)} when you save.</p>
      </form>`,
      foot: `<button class="btn btn-outline" type="button" data-cancel>Cancel</button><button class="btn btn-primary" type="submit" form="place-form">${place ? "Save" : "Add place"}</button>`
    });
    $("[data-cancel]", d.el).addEventListener("click", d.close);
    const form = $("#place-form", d.el);
    const picker = mapPicker($("#place-map", d.el), data.origin, place, (ll) => { form.lat.value = ll.lat.toFixed(6); form.lng.value = ll.lng.toFixed(6); });
    const syncMap = () => { const lat = parseFloat(form.lat.value), lng = parseFloat(form.lng.value); if (isFinite(lat) && isFinite(lng)) picker.set({ lat, lng }); };
    form.lat.addEventListener("change", syncMap);
    form.lng.addEventListener("change", syncMap);
    $("#paste", d.el).addEventListener("input", (e) => {
      const ll = parseCoords(e.target.value);
      $("#paste-err", d.el).textContent = e.target.value.trim() && !ll
        ? (/goo\.gl|maps\.app/.test(e.target.value) ? "Short links can't be read here. Open the link, then copy the full address from the browser bar." : "Couldn't find coordinates in that.")
        : "";
      if (!ll) return;
      form.lat.value = ll.lat.toFixed(6);
      form.lng.value = ll.lng.toFixed(6);
      picker.set(ll, true);
    });
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const body = {
        name: form.name.value, display_name: form.display_name.value,
        category: (form.querySelector("[name=category]:checked") || {}).value,
        lat: form.lat.value, lng: form.lng.value,
        badge: (form.querySelector("[name=badge]:checked") || {}).value, enabled: form.enabled.checked
      };
      const btn = $("button[type=submit]", d.el);
      setBusy(btn, true, "Calculating routes…");
      try {
        const r = place ? await api("PATCH", `/api/admin/places/${place.id}`, body) : await api("POST", "/api/admin/places", body);
        replace(r.place);
        d.close();
        draw();
        toast(routeSummary(r.place), r.place.routes && Object.values(r.place.routes.modes).some((x) => !x.error) ? "ok" : "error", 7000);
      } catch (err) {
        if (err.fields) showFieldErrors(form, err.fields); else toastError(err);
      } finally { setBusy(btn, false); }
    });
  }

  await load();
  return () => {};
}

/* ---------- Map picker (Leaflet + Esri imagery, like the website's fallback map) ---------- */

let leafletReady = null;
function loadLeaflet() {
  if (window.L) return Promise.resolve(window.L);
  if (!leafletReady) {
    leafletReady = new Promise((res, rej) => {
      const css = document.createElement("link");
      css.rel = "stylesheet"; css.href = "/assets/vendor/leaflet/leaflet.css";
      document.head.appendChild(css);
      const s = document.createElement("script");
      s.src = "/assets/vendor/leaflet/leaflet.js";
      s.onload = () => res(window.L);
      s.onerror = () => { leafletReady = null; rej(new Error("The map couldn't load.")); };
      document.head.appendChild(s);
    });
  }
  return leafletReady;
}

function mapPicker(el, origin, place, onPick) {
  let map = null, marker = null, L = null;
  const pending = { ll: place ? { lat: place.lat, lng: place.lng } : null };
  const pinIcon = () => L.divIcon({ className: "pick-pin", html: "<span></span>", iconSize: [28, 28], iconAnchor: [14, 28] });
  function put(ll, pan) {
    if (!marker) {
      marker = L.marker([ll.lat, ll.lng], { draggable: true, icon: pinIcon(), autoPan: true }).addTo(map);
      marker.on("dragend", () => { const q = marker.getLatLng(); onPick({ lat: q.lat, lng: q.lng }); });
    } else marker.setLatLng([ll.lat, ll.lng]);
    if (pan) map.setView([ll.lat, ll.lng], Math.max(map.getZoom(), 15));
  }
  loadLeaflet().then((Lx) => {
    L = Lx;
    el.innerHTML = "";
    const c = origin || pending.ll || { lat: 8.7114772, lng: 77.656405 };
    map = L.map(el, { zoomControl: true, attributionControl: true, scrollWheelZoom: true }).setView([c.lat, c.lng], 14);
    map.attributionControl.setPrefix(false);
    L.tileLayer(ESRI, { maxNativeZoom: 18, maxZoom: 20, attribution: "Imagery © Esri" }).addTo(map);
    if (origin) L.circleMarker([origin.lat, origin.lng], { radius: 8, color: "#0c2340", weight: 3, fillColor: "#b5985e", fillOpacity: 1 }).addTo(map).bindTooltip("Project", { direction: "top" });
    if (place && place.routes && place.routes.modes.drive && place.routes.modes.drive.polyline) {
      L.polyline(decodePolyline(place.routes.modes.drive.polyline).map((q) => [q[1], q[0]]), { color: "#1a73e8", weight: 4, opacity: .8 }).addTo(map);
    }
    if (pending.ll) {
      put(pending.ll, false);
      if (origin) map.fitBounds(L.latLngBounds([[origin.lat, origin.lng], [pending.ll.lat, pending.ll.lng]]), { padding: [30, 30], maxZoom: 17 });
    }
    map.on("click", (e) => { const ll = { lat: e.latlng.lat, lng: e.latlng.lng }; put(ll, false); onPick(ll); });
    setTimeout(() => map.invalidateSize(), 250);
  }).catch((e) => { el.innerHTML = `<div class="error-box small">${esc(e.message)} You can still type the coordinates.</div>`; });
  return {
    set(ll, pan) { pending.ll = ll; if (map) put(ll, pan); }
  };
}

/** Coordinates from "8.71, 77.65", 8°42'41"N 77°39'23"E, or a Google Maps / OpenStreetMap address. */
export function parseCoords(s) {
  s = String(s || "").trim();
  if (!s) return null;
  const ok = (lat, lng) => (isFinite(lat) && isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat: +lat, lng: +lng } : null);
  let m = /!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/.exec(s);
  if (m) return ok(m[1], m[2]);
  // Bing Maps: the place itself is in ppois=lat_lng_name (cp= is only the map centre).
  m = /[?&]ppois=(-?\d+\.\d+)_(-?\d+\.\d+)/.exec(s);
  if (m) return ok(m[1], m[2]);
  m = /[?&](?:cp|sp=point\.)=?(-?\d+\.\d+)(?:~|%7E|_)(-?\d+\.\d+)/i.exec(s);
  if (m) return ok(m[1], m[2]);
  m = /@(-?\d+\.\d+),(-?\d+\.\d+)/.exec(s);
  if (m) return ok(m[1], m[2]);
  m = /[?&](?:q|query|ll|destination|center)=(-?\d+\.\d+)(?:,|%2C)\s*(-?\d+\.\d+)/i.exec(s);
  if (m) return ok(m[1], m[2]);
  m = /mlat=(-?\d+\.\d+).*mlon=(-?\d+\.\d+)/.exec(s);
  if (m) return ok(m[1], m[2]);
  const dms = /(\d+)[°\s]+(\d+)['′\s]+([\d.]+)["″]?\s*([NS])[,\s]+(\d+)[°\s]+(\d+)['′\s]+([\d.]+)["″]?\s*([EW])/i.exec(s);
  if (dms) {
    const v = (d, mi, se, h) => (+d + mi / 60 + se / 3600) * (/[SW]/i.test(h) ? -1 : 1);
    return ok(v(dms[1], dms[2], dms[3], dms[4]), v(dms[5], dms[6], dms[7], dms[8]));
  }
  if (/^https?:/i.test(s)) return null;
  m = /^(-?\d+(?:\.\d+)?)\s*[,\s]\s*(-?\d+(?:\.\d+)?)$/.exec(s);
  return m ? ok(m[1], m[2]) : null;
}
