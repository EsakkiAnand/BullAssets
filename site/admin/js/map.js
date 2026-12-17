// Site map: the website's own satellite map module, coloured by status, for managing plots on the map.
import { init as initSatMap } from "/assets/js/satmap.js";
import {
  $, $$, api, can, esc, num, lakhs, STATUS, STATUS_ORDER, statusPill, plotLabel, icon, toast, toastError,
  confirmDialog, askSalePrice, loadPlots, invalidatePlots, bus, loadingHtml, errorHtml
} from "./core.js";
import { openPlotEditor } from "./plots.js";

// Status colours on the admin map (filled, so every plot's state is visible at a glance).
const STYLE = {
  available: { stroke: "#0a8a1c", strokeOpacity: 1, weight: 1.2, fill: "#0aac23", fillOpacity: 0.32 },
  reserved: { stroke: "#c4602c", strokeOpacity: 1, weight: 1.5, fill: "#f18a59", fillOpacity: 0.6 },
  sold: { stroke: "#a3201d", strokeOpacity: 1, weight: 1.5, fill: "#dc3c3d", fillOpacity: 0.62 },
  hidden: { stroke: "#5f5f5f", strokeOpacity: 1, weight: 1.2, fill: "#9a9a9a", fillOpacity: 0.6 },
  owners: { stroke: "#8a8a12", strokeOpacity: 1, weight: 1.5, fill: "#dfdf55", fillOpacity: 0.15 }
};

export async function render(view, { params, query }) {
  view.innerHTML = `
    <div class="page-head"><div><h1>Site map</h1><p>Every plot on the satellite view of the layout. Select a plot to change its status, price or outline.</p></div>
      <div class="page-actions">
        ${can("plots.status") ? `<button class="btn btn-outline" id="multi" aria-pressed="false">${icon("check")}Select several</button>` : ""}
        ${can("plots.write") ? `<button class="btn btn-primary" id="add">${icon("plus")}Add plot</button>` : ""}
      </div></div>
    <div class="map-layout">
      <div class="map-box" id="map-box">
        <div class="sat-map" id="sat"></div>
        <div class="loading" id="map-loading" style="position:absolute;inset:0">${loadingHtml("Loading the satellite map…")}</div>
        <div class="map-tools">
          <div class="seg-toggle" role="group" aria-label="Map layers">
            <button data-mode="both" class="is-active">Satellite + plan</button><button data-mode="plan">Plan only</button><button data-mode="sat">Satellite</button>
          </div>
          <form class="search" id="find"><input class="input" type="search" inputmode="numeric" placeholder="Plot no." aria-label="Find plot number"></form>
        </div>
        <div class="map-legend" id="legend" aria-label="Show plots by status"></div>
        <div class="map-mode-banner" id="banner" hidden></div>
        <div class="map-tip" id="tip" hidden></div>
      </div>
      <aside class="card map-side" id="side"></aside>
    </div>`;

  let data, sat, T, L = null;
  let selected = null;
  let multi = false;
  const picked = new Set();
  const shown = new Set(STATUS_ORDER);
  let mode = "normal"; // normal | add | outline
  let outline = null; // { no, poly, handles, original }

  try {
    const [plotsData, geo] = await Promise.all([
      loadPlots(),
      fetch("/assets/data/geo.json").then((r) => { if (!r.ok) throw new Error("Map data HTTP " + r.status); return r.json(); })
    ]);
    data = plotsData;
    geo.overlay.image = "/" + geo.overlay.image.replace(/^\//, "");
    geo.overlay.imageSm = "/" + geo.overlay.imageSm.replace(/^\//, "");
    sat = await initSatMap({
      container: $("#sat", view),
      viewer: $("#map-box", view),
      tooltip: $("#tip", view),
      geo,
      plots: shapes(),
      apiKey: "",
      calibration: null,
      leafletBase: "/assets/vendor/leaflet/",
      statusStyle: STYLE,
      badgeMinZoom: 19,
      onPickPlot: (no) => pick(no),
      onPopupClose: () => {},
      describePlot: (no) => describe(no),
      reservedHtml: () => "<b>Owners' use</b><br>Not for sale"
    });
    T = sat.transform;
    L = window.L;
    if (sat.engine === "leaflet") sat.map.scrollWheelZoom.enable();
    sat.onClick((ll) => { if (mode === "add") placeNewPlot(ll); });
    $("#map-loading", view).remove();
  } catch (e) {
    $("#map-box", view).innerHTML = errorHtml(e, false);
    return;
  }

  function shapes() {
    return { plots: data.plots.map((p) => ({ no: p.no, poly: p.poly, c: p.c })), reserved: data.layout.reserved || [] };
  }
  const byNo = (no) => data.plots.find((p) => p.no === no || (p.also || []).includes(no));
  const cat = (id) => data.categories.find((c) => c.id === id) || {};

  function describe(no) {
    const p = byNo(no);
    if (!p) return "";
    return `<b>Plot ${esc(plotLabel(p))}</b> · ${esc(cat(p.type).name || p.type)} · ${STATUS[p.status].label} · ${lakhs(p.price)}`;
  }

  function paint() {
    sat.paint({
      status: (no) => (byNo(no) || {}).status,
      out: (no) => { const p = byNo(no); return !p || !shown.has(p.status); },
      badge: (no) => ((byNo(no) || {}).status === "sold" ? { text: "SOLD", cls: "is-sold" } : null),
      selected: multi ? null : selected
    });
    drawLegend();
  }

  function drawLegend() {
    $("#legend", view).innerHTML = STATUS_ORDER.map((s) => {
      const n = data.plots.filter((p) => p.status === s).length;
      return `<label><input type="checkbox" class="check" data-show="${s}" ${shown.has(s) ? "checked" : ""}><i class="sw" style="--sw:${STATUS[s].color}"></i>${STATUS[s].label}<span class="n">${num(n)}</span></label>`;
    }).join("");
  }

  /* ----- Side panel ----- */
  function side() {
    const box = $("#side", view);
    if (multi) {
      const list = [...picked].sort((a, b) => a - b);
      box.innerHTML = `<div class="card-head"><div><h2>Select several plots</h2><p>Click plots on the map to add or remove them.</p></div></div>
        <div class="card-body">
          ${list.length ? `<div class="chips">${list.map((n) => `<span class="chip">${n}<button type="button" data-unpick="${n}" aria-label="Remove ${n}">×</button></span>`).join("")}</div>` : '<p class="muted">No plots selected yet.</p>'}
          <p class="field-label">Set status of ${num(list.length)} ${list.length === 1 ? "plot" : "plots"}</p>
          <div class="status-buttons">${STATUS_ORDER.map((s) => `<button type="button" class="b-${s}" data-bulk="${s}" ${list.length ? "" : "disabled"}><i class="dot dot-${s}"></i>${STATUS[s].label}</button>`).join("")}</div>
          <button class="btn btn-outline btn-block" data-done-multi>Done</button>
        </div>`;
      return;
    }
    const p = selected != null ? byNo(selected) : null;
    if (!p) {
      const tot = data.plots.length;
      box.innerHTML = `<div class="card-head"><div><h2>Plots on the map</h2><p>${num(tot)} plots. Click one to manage it.</p></div></div>
        <div class="card-body">
          <dl class="kv">${STATUS_ORDER.map((s) => `<dt><i class="dot dot-${s}"></i> ${STATUS[s].label}</dt><dd>${num(data.plots.filter((x) => x.status === s).length)}</dd>`).join("")}</dl>
          <p class="small muted">Colours: green available, orange reserved, red sold (with a SOLD badge when zoomed in), grey hidden. Untick a status in the legend to hide those plots on this map.</p>
          <p class="small muted">Scroll to zoom, drag to move. Use <b>Plan only</b> to see the plot numbers on the master plan clearly.</p>
        </div>`;
      return;
    }
    const c = cat(p.type);
    box.innerHTML = `<div class="card-head"><div><h2>Plot ${esc(plotLabel(p))}</h2><p><span class="sw" style="--sw:${esc(c.color)}"></span> ${esc(c.name || p.type)}</p></div>
        <button class="btn btn-ghost btn-icon" data-deselect aria-label="Close">${icon("x")}</button></div>
      <div class="card-body">
        <p class="field-label">Status ${can("plots.status") ? "(changes the website at once)" : ""}</p>
        <div class="status-buttons">${STATUS_ORDER.map((s) => `<button type="button" class="b-${s}" data-status="${s}" aria-pressed="${p.status === s}" ${can("plots.status") ? "" : "disabled"}><i class="dot dot-${s}"></i>${STATUS[s].label}</button>`).join("")}</div>
        <dl class="kv">
          <dt>Price</dt><dd>${lakhs(p.price)}${p.price_mode !== "category" ? ` <span class="price-mode">${p.price_mode === "sqft" ? "₹/sq ft" : "custom"}</span>` : ""}</dd>
          ${p.status === "sold" ? `<dt>Sold for</dt><dd>${lakhs(p.sold_price)}</dd>` : ""}
          <dt>Area</dt><dd>${num(p.area)} sq ft</dd>
          <dt>Size</dt><dd>${p.w && p.d ? `${num(p.w)} × ${num(p.d)} ft` : "–"}</dd>
          <dt>Facing</dt><dd>${esc((p.facing || []).join(", ") || "–")}</dd>
          <dt>Block</dt><dd>${esc((data.blocks.find((b) => b.id === p.block) || {}).label || "–")}</dd>
          <dt>Enquiries</dt><dd>${p.enquiries ? `<a href="#/enquiries?plot=${p.no}">${p.enquiries}</a>` : 0}</dd>
        </dl>
        <div style="display:grid;gap:.5rem">
          <button class="btn btn-primary" data-edit>${icon("edit")}Edit details, price &amp; images</button>
          ${can("geometry.write") ? `<button class="btn btn-outline" data-outline>${icon("outline")}Edit outline</button>` : ""}
          ${p.status !== "hidden" ? `<a class="btn btn-ghost" href="/?plot=${p.no}#master-plan" target="_blank" rel="noopener">${icon("external")}See it on the website</a>` : ""}
        </div>
      </div>`;
  }

  function pick(no) {
    if (mode !== "normal") return;
    const p = byNo(no);
    if (!p) return;
    if (multi) {
      picked.has(p.no) ? picked.delete(p.no) : picked.add(p.no);
      paintPicked();
      side();
      return;
    }
    selected = p.no;
    paint();
    side();
    history.replaceState(null, "", "#/map/" + p.no);
  }
  function paintPicked() {
    paint();
    // satmap highlights one selected plot; plots picked in "select several" get a gold outline layer.
    if (!L || sat.engine !== "leaflet") return;
    if (!paintPicked.layer) paintPicked.layer = L.layerGroup().addTo(sat.map);
    paintPicked.layer.clearLayers();
    picked.forEach((n) => {
      const p = byNo(n);
      if (p) L.polygon(p.poly.map((q) => { const ll = T.toLngLat(q[0], q[1]); return [ll[1], ll[0]]; }), { color: "#ffd27a", weight: 4, fill: false, interactive: false }).addTo(paintPicked.layer);
    });
  }
  function clearPicked() { picked.clear(); if (paintPicked.layer) paintPicked.layer.clearLayers(); }

  async function changeStatus(nos, status) {
    try {
      if (nos.length === 1) {
        const p = byNo(nos[0]);
        if (p.status === status) return;
        const body = { status };
        if (status === "sold") {
          const price = await askSalePrice(p.no, p.price);
          if (price == null) return;
          body.sold_price = price;
        } else if (status === "hidden" && !(await confirmDialog({ title: `Hide Plot ${p.no}?`, message: "Hidden plots are removed from the public website and its maps.", confirmLabel: "Hide plot" }))) return;
        await api("PATCH", `/api/admin/plots/${p.no}`, body);
        toast(`Plot ${p.no} marked as ${STATUS[status].label}. The website is updated.`);
      } else {
        if (!(await confirmDialog({ title: `Mark ${nos.length} plots as ${STATUS[status].label}?`, message: "They'll change on the website at once.", confirmLabel: "Change status", danger: status === "sold" || status === "hidden" }))) return;
        const r = await api("POST", "/api/admin/plots/bulk-status", { nos, status });
        toast(`${r.changed} plots marked as ${STATUS[status].label}.`);
        clearPicked();
      }
      await refresh(false);
    } catch (e) { toastError(e); }
  }

  async function refresh(geometry) {
    invalidatePlots();
    data = await loadPlots(true);
    if (geometry) sat.setPlots(shapes());
    if (multi) paintPicked(); else paint();
    if (mode === "normal") side();
  }

  /* ----- Outline editing: drag the corners ----- */
  function startOutline() {
    const p = byNo(selected);
    if (!p || !L) return;
    mode = "outline";
    outline = { no: p.no, poly: p.poly.map((q) => q.slice()), original: p.poly.map((q) => q.slice()), handles: L.layerGroup().addTo(sat.map), history: [] };
    sat.select(p, null, null, true);
    drawHandles();
    banner(`<span>Drag the white corners to match the plot on the plan. Double-click a corner to remove it.</span>
      <button class="btn btn-outline btn-sm" data-add-corner>Add corner</button>
      <button class="btn btn-outline btn-sm" data-undo>Undo</button>
      <button class="btn btn-outline btn-sm" data-cancel-outline>Cancel</button>
      <button class="btn btn-gold btn-sm" data-save-outline>Save outline</button>`);
    sat.setMode("plan");
    setModeButtons("plan");
  }
  function drawHandles() {
    outline.handles.clearLayers();
    outline.poly.forEach((q, i) => {
      const ll = T.toLngLat(q[0], q[1]);
      const m = L.marker([ll[1], ll[0]], { draggable: true, keyboard: true, title: `Corner ${i + 1}`, icon: L.divIcon({ className: "vertex-handle", iconSize: null }) });
      m.on("dragstart", () => outline.history.push(outline.poly.map((x) => x.slice())));
      m.on("drag", () => {
        const g = m.getLatLng();
        outline.poly[i] = T.fromLngLat([g.lng, g.lat]).map((v) => Math.round(v * 10) / 10);
        sat.previewRing(outline.no, outline.poly);
      });
      m.on("dblclick", (e) => {
        L.DomEvent.stop(e);
        if (outline.poly.length <= 3) return toast("A plot needs at least 3 corners.", "info");
        outline.history.push(outline.poly.map((x) => x.slice()));
        outline.poly.splice(i, 1);
        sat.previewRing(outline.no, outline.poly);
        drawHandles();
      });
      m.addTo(outline.handles);
    });
  }
  function addCorner() {
    // Split the longest edge in two.
    let best = 0, len = -1;
    outline.poly.forEach((q, i) => {
      const r = outline.poly[(i + 1) % outline.poly.length];
      const l = Math.hypot(r[0] - q[0], r[1] - q[1]);
      if (l > len) { len = l; best = i; }
    });
    const a = outline.poly[best], b = outline.poly[(best + 1) % outline.poly.length];
    outline.history.push(outline.poly.map((x) => x.slice()));
    outline.poly.splice(best + 1, 0, [Math.round(((a[0] + b[0]) / 2) * 10) / 10, Math.round(((a[1] + b[1]) / 2) * 10) / 10]);
    sat.previewRing(outline.no, outline.poly);
    drawHandles();
  }
  function endOutline(restore) {
    if (!outline) return;
    if (restore) sat.previewRing(outline.no, outline.original);
    outline.handles.remove();
    outline = null;
    mode = "normal";
    banner("");
  }
  async function saveOutline() {
    const no = outline.no;
    const btn = $("[data-save-outline]", view);
    btn.disabled = true;
    try {
      await api("PATCH", `/api/admin/plots/${no}`, { poly: outline.poly });
      endOutline(false);
      toast(`Outline of Plot ${no} saved. The website's maps are updated.`);
      await refresh(true);
    } catch (e) { toastError(e); btn.disabled = false; }
  }

  /* ----- Adding a plot: click where it goes ----- */
  function startAdd() {
    if (multi) toggleMulti(false);
    mode = "add";
    selected = null;
    paint();
    side();
    banner(`<span>Click on the map where the new plot is. You can adjust its outline afterwards.</span><button class="btn btn-outline btn-sm" data-cancel-add>Cancel</button>`);
    sat.setMode("plan");
    setModeButtons("plan");
    $("#sat", view).style.cursor = "crosshair";
  }
  function placeNewPlot(ll) {
    const at = T.fromLngLat(ll);
    // Take the size, angle, category and block from the nearest plot, so the new outline starts close to right.
    let near = null, dmin = Infinity;
    data.plots.forEach((p) => { const dd = Math.hypot(p.c[0] - at[0], p.c[1] - at[1]); if (dd < dmin) { dmin = dd; near = p; } });
    const k = 1 / data.layout.ftPerPt;
    const w = (near && near.w) || 30, dpt = (near && near.d) || 50;
    let ang = 0;
    if (near) { const [a, b] = near.poly; ang = Math.atan2(b[1] - a[1], b[0] - a[0]); }
    const ux = [Math.cos(ang), Math.sin(ang)], uy = [-Math.sin(ang), Math.cos(ang)];
    const hw = (w * k) / 2, hd = (dpt * k) / 2;
    const poly = [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]].map(([x, y]) => [
      Math.round((at[0] + x * ux[0] + y * uy[0]) * 10) / 10, Math.round((at[1] + x * ux[1] + y * uy[1]) * 10) / 10
    ]);
    const used = new Set(data.plots.flatMap((p) => [p.no].concat(p.also || [])));
    let next = Math.max(...used) + 1;
    mode = "normal";
    banner("");
    $("#sat", view).style.cursor = "";
    // Preview the new outline until the plot is saved.
    const prev = L ? L.polygon(poly.map((q) => { const g = T.toLngLat(q[0], q[1]); return [g[1], g[0]]; }), { color: "#ffd27a", weight: 3, fillColor: "#ffd27a", fillOpacity: 0.35, dashArray: "5 5", interactive: false }).addTo(sat.map) : null;
    openPlotEditor(null, { no: next, poly, w, d: dpt, area: Math.round(w * dpt), type: near ? near.type : undefined, block: near ? near.block : "", facing: near ? near.facing : [] });
    const done = (e) => {
      if (prev) prev.remove();
      if (e && e.detail && e.detail.no) { selected = e.detail.no; refresh(true).then(() => startOutlineAfterCreate()); }
    };
    const onSaved = (e) => { bus.removeEventListener("plot-saved", onSaved); clearTimeout(watch); done(e); };
    bus.addEventListener("plot-saved", onSaved);
    // If the editor is closed without saving, remove the preview.
    const watch = setInterval(() => { if (!document.querySelector(".drawer")) { clearInterval(watch); bus.removeEventListener("plot-saved", onSaved); if (prev) prev.remove(); } }, 500);
  }
  function startOutlineAfterCreate() {
    side();
    toast("Plot created. Drag its corners to match the plan, then save the outline.", "info", 6000);
    startOutline();
  }

  function banner(html) {
    const b = $("#banner", view);
    b.innerHTML = html;
    b.hidden = !html;
  }
  function setModeButtons(m) {
    $$("[data-mode]", view).forEach((x) => x.classList.toggle("is-active", x.dataset.mode === m));
  }
  function toggleMulti(on) {
    multi = on;
    const b = $("#multi", view);
    if (b) { b.setAttribute("aria-pressed", String(on)); b.classList.toggle("btn-primary", on); b.classList.toggle("btn-outline", !on); }
    if (!on) clearPicked();
    selected = null;
    if (on) paintPicked(); else paint();
    side();
  }

  /* ----- Events ----- */
  view.addEventListener("click", async (e) => {
    const t = e.target;
    let b;
    if ((b = t.closest("[data-mode]"))) { sat.setMode(b.dataset.mode); setModeButtons(b.dataset.mode); return; }
    if ((b = t.closest("[data-status]"))) { changeStatus([selected], b.dataset.status); return; }
    if ((b = t.closest("[data-bulk]"))) { changeStatus([...picked], b.dataset.bulk); return; }
    if ((b = t.closest("[data-unpick]"))) { picked.delete(Number(b.dataset.unpick)); paintPicked(); side(); return; }
    if (t.closest("[data-done-multi]")) { toggleMulti(false); return; }
    if (t.closest("[data-deselect]")) { selected = null; paint(); side(); history.replaceState(null, "", "#/map"); return; }
    if (t.closest("[data-edit]")) { openPlotEditor(selected); return; }
    if (t.closest("[data-outline]")) { startOutline(); return; }
    if (t.closest("[data-add-corner]")) { addCorner(); return; }
    if (t.closest("[data-undo]")) { if (outline && outline.history.length) { outline.poly = outline.history.pop(); sat.previewRing(outline.no, outline.poly); drawHandles(); } return; }
    if (t.closest("[data-cancel-outline]")) { endOutline(true); return; }
    if (t.closest("[data-save-outline]")) { saveOutline(); return; }
    if (t.closest("[data-cancel-add]")) { mode = "normal"; banner(""); $("#sat", view).style.cursor = ""; return; }
    if (t.closest("#add")) { startAdd(); return; }
    if (t.closest("#multi")) { toggleMulti(!multi); return; }
  });
  view.addEventListener("change", (e) => {
    const c = e.target.closest("[data-show]");
    if (c) { c.checked ? shown.add(c.dataset.show) : shown.delete(c.dataset.show); multi ? paintPicked() : paint(); }
  });
  $("#find", view).addEventListener("submit", (e) => {
    e.preventDefault();
    const n = Number($("input", e.target).value);
    const p = byNo(n);
    if (!p) { toast(`Plot ${n || ""} isn't on the plan.`, "error"); return; }
    if (multi) toggleMulti(false);
    pick(p.no);
    sat.select(p, null, null, true);
  });

  const onPlots = (e) => { if (mode === "normal" && !document.querySelector(".drawer")) refresh(!!(e.detail && e.detail.geometry)).catch(() => {}); };
  const onSaved = (e) => { if (!(e.detail && e.detail.no && mode === "normal")) return; refresh(true).catch(() => {}); };
  bus.addEventListener("plots", onPlots);
  bus.addEventListener("plot-saved", onSaved);

  paint();
  side();
  if (params[0] && byNo(Number(params[0]))) {
    const p = byNo(Number(params[0]));
    selected = p.no;
    paint();
    side();
    setTimeout(() => sat.select(p, null, null, true), 300);
  }
  if (query.get("add") === "1" && can("plots.write")) startAdd();

  return () => {
    bus.removeEventListener("plots", onPlots);
    bus.removeEventListener("plot-saved", onSaved);
    try { if (sat && sat.map && sat.map.remove) sat.map.remove(); } catch { /* already gone */ }
  };
}
