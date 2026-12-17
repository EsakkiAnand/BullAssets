// Plots: searchable, filterable table, bulk status changes and the plot editor drawer.
import {
  $, $$, api, can, esc, num, lakhs, inr, dateTime, ago, STATUS, STATUS_ORDER, statusPill, enqPill, plotLabel, icon,
  toast, toastError, confirmDialog, askSalePrice, drawer, setBusy, showFieldErrors, uploadImage, readImage,
  loadPlots, invalidatePlots, bus, debounce, loadingHtml, errorHtml
} from "./core.js";

const PAGE = 50;

export async function render(view, { params, query }) {
  const f = {
    q: "", status: query.get("status") || "", type: "", block: "",
    sort: "no", dir: 1, page: 0, selected: new Set()
  };
  let data = null;

  view.innerHTML = `
    <div class="page-head"><div><h1>Plots</h1><p>Every plot on the master plan. Changes show on the public website immediately.</p></div>
      <div class="page-actions">${can("plots.write") ? `<a class="btn btn-primary" href="#/map?add=1">${icon("plus")}Add plot</a>` : ""}</div></div>
    <section class="card" id="plots-card">
      <div class="tabs" id="status-tabs" role="tablist" aria-label="Filter by status"></div>
      <div class="toolbar">
        <label class="search"><span class="visually-hidden">Search plots</span>${icon("search")}<input class="input" type="search" id="q" placeholder="Search plot no., block, notes" autocomplete="off"></label>
        <select class="select" id="type" aria-label="Category"><option value="">All categories</option></select>
        <select class="select" id="block" aria-label="Block"><option value="">All blocks</option></select>
        <span class="count" id="count"></span>
      </div>
      <div class="bulkbar" id="bulk" hidden></div>
      <div class="table-wrap" id="table">${loadingHtml("Loading plots…")}</div>
      <div class="pager" id="pager"></div>
    </section>`;

  async function load(force) {
    try {
      data = await loadPlots(force);
      fillFilters();
      draw();
      if (params[0]) { const n = Number(params[0]); params.length = 0; openPlotEditor(n); }
    } catch (e) {
      $("#table", view).innerHTML = errorHtml(e);
      $("[data-retry]", view).addEventListener("click", () => load(true));
    }
  }

  function fillFilters() {
    const t = $("#type", view), b = $("#block", view);
    if (t.options.length === 1) {
      data.categories.forEach((c) => t.add(new Option(c.name, c.id)));
      data.blocks.forEach((x) => b.add(new Option(x.label, x.id)));
    }
  }

  function filtered() {
    const q = f.q.trim().toLowerCase();
    let list = data.plots.filter((p) => {
      if (f.status && p.status !== f.status) return false;
      if (f.type && p.type !== f.type) return false;
      if (f.block && p.block !== f.block) return false;
      if (q) {
        if (/^\d+$/.test(q)) return String(p.no).startsWith(q) || (p.also || []).some((n) => String(n).startsWith(q));
        const blk = (data.blocks.find((b) => b.id === p.block) || {}).label || "";
        return (blk + " " + p.description + " " + p.location + " " + p.type).toLowerCase().includes(q);
      }
      return true;
    });
    const key = f.sort, dir = f.dir;
    list = list.slice().sort((a, b) => {
      const va = a[key], vb = b[key];
      if (va == null && vb == null) return 0;
      if (va == null) return 1;
      if (vb == null) return -1;
      return (typeof va === "string" ? va.localeCompare(vb) : va - vb) * dir || a.no - b.no;
    });
    return list;
  }

  function draw() {
    const counts = { "": data.plots.length };
    STATUS_ORDER.forEach((s) => { counts[s] = data.plots.filter((p) => p.status === s).length; });
    $("#status-tabs", view).innerHTML = [["", "All plots"]].concat(STATUS_ORDER.map((s) => [s, STATUS[s].label])).map(([k, l]) =>
      `<button class="tab${f.status === k ? " is-active" : ""}" role="tab" aria-selected="${f.status === k}" data-status="${k}">${k ? `<i class="dot dot-${k}"></i>` : ""}${l}<span class="n">${num(counts[k])}</span></button>`).join("");

    const list = filtered();
    const pages = Math.max(1, Math.ceil(list.length / PAGE));
    f.page = Math.min(f.page, pages - 1);
    const rows = list.slice(f.page * PAGE, f.page * PAGE + PAGE);
    const cats = Object.fromEntries(data.categories.map((c) => [c.id, c]));
    const blocks = Object.fromEntries(data.blocks.map((b) => [b.id, b.label]));
    $("#count", view).textContent = `${num(list.length)} ${list.length === 1 ? "plot" : "plots"}`;
    const canStatus = can("plots.status");
    const th = (key, label, cls = "") => `<th class="sortable ${cls}${f.sort === key ? " is-sorted" : ""}" data-sort="${key}" aria-sort="${f.sort === key ? (f.dir > 0 ? "ascending" : "descending") : "none"}">${label}<span class="arrow">${f.sort === key && f.dir < 0 ? "▼" : "▲"}</span></th>`;

    if (!rows.length) {
      $("#table", view).innerHTML = `<div class="empty">${icon("search")}<h3>No plots match</h3><p>Try a different search or filter.</p></div>`;
    } else {
      $("#table", view).innerHTML = `<table class="table"><thead><tr>
        ${canStatus ? `<th class="col-check"><input type="checkbox" class="check" id="check-all" aria-label="Select all on this page"></th>` : ""}
        ${th("no", "Plot")}${th("type", "Category")}<th>Block</th><th>Size</th>${th("area", "Area", "right")}<th>Facing</th>${th("price", "Price", "right")}${th("status", "Status")}${th("enquiries", "Enq.", "right")}${th("updated_at", "Updated")}<th class="actions"><span class="visually-hidden">Actions</span></th>
        </tr></thead><tbody>${rows.map((p) => {
          const c = cats[p.type] || {};
          const sel = f.selected.has(p.no);
          return `<tr class="${sel ? "is-selected" : ""}" data-no="${p.no}">
            ${canStatus ? `<td class="col-check"><input type="checkbox" class="check" data-sel="${p.no}" ${sel ? "checked" : ""} aria-label="Select plot ${p.no}"></td>` : ""}
            <td><span class="plot-no">${esc(plotLabel(p))}</span></td>
            <td class="nowrap"><span class="sw" style="--sw:${esc(c.color)}"></span> ${esc((c.name || p.type).replace(" Plot", ""))}</td>
            <td class="nowrap muted">${esc(blocks[p.block] || "–")}</td>
            <td class="nowrap">${p.w && p.d ? `${num(p.w)} × ${num(p.d)} ft` : "–"}</td>
            <td class="right num nowrap">${num(p.area)} <span class="muted small">sq ft</span></td>
            <td class="small">${esc((p.facing || []).join(", ") || "–")}</td>
            <td class="right num nowrap" title="${esc(inr(p.price))}">${lakhs(p.price)}${p.price_mode !== "category" ? `<span class="price-mode">${p.price_mode === "sqft" ? "₹/sq ft" : "custom"}</span>` : ""}</td>
            <td>${canStatus ? `<select class="status-select st-${p.status}" data-status-of="${p.no}" aria-label="Status of plot ${p.no}">${STATUS_ORDER.map((s) => `<option value="${s}" ${s === p.status ? "selected" : ""}>${STATUS[s].label}</option>`).join("")}</select>` : statusPill(p.status)}</td>
            <td class="right num">${p.enquiries ? `<a href="#/enquiries?plot=${p.no}">${p.enquiries}</a>` : '<span class="muted">0</span>'}</td>
            <td class="small muted nowrap" title="${esc(dateTime(p.updated_at))}">${esc(ago(p.updated_at))}</td>
            <td class="actions">
              <button class="btn btn-ghost btn-sm" data-edit="${p.no}">${icon("edit")}Edit</button>
              <a class="btn btn-ghost btn-icon btn-sm" href="#/map/${p.no}" title="Show on the map" aria-label="Show plot ${p.no} on the map">${icon("pin")}</a>
              ${can("plots.delete") ? `<button class="btn btn-ghost btn-icon btn-sm" data-delete="${p.no}" title="Delete plot" aria-label="Delete plot ${p.no}">${icon("trash")}</button>` : ""}
            </td></tr>`;
        }).join("")}</tbody></table>`;
    }
    $("#pager", view).innerHTML = list.length > PAGE ? `<span>Showing ${num(f.page * PAGE + 1)}–${num(Math.min(list.length, (f.page + 1) * PAGE))} of ${num(list.length)}</span>
      <span class="btns"><button class="btn btn-outline btn-sm" data-page="-1" ${f.page === 0 ? "disabled" : ""}>Previous</button><button class="btn btn-outline btn-sm" data-page="1" ${f.page >= pages - 1 ? "disabled" : ""}>Next</button></span>` : "";
    drawBulk();
  }

  function drawBulk() {
    const bar = $("#bulk", view);
    const n = f.selected.size;
    bar.hidden = !n;
    if (!n) return;
    bar.innerHTML = `<span>${num(n)} selected</span><span>Set status:</span>${STATUS_ORDER.map((s) => `<button class="btn btn-outline btn-sm" data-bulk="${s}"><i class="dot dot-${s}"></i>${STATUS[s].label}</button>`).join("")}<button class="btn btn-ghost btn-sm" data-clear style="color:#fff;margin-left:auto">Clear selection</button>`;
  }

  async function setStatus(nos, status) {
    const verb = STATUS[status].label;
    if (nos.length === 1) {
      const p = data.plots.find((x) => x.no === nos[0]);
      const body = { status };
      if (status === "sold") {
        const price = await askSalePrice(p.no, p.price);
        if (price == null) return false;
        body.sold_price = price;
      } else if (status === "hidden" && !(await confirmDialog({ title: `Hide Plot ${p.no}?`, message: "Hidden plots are removed from the public website and its maps until you make them available again.", confirmLabel: "Hide plot" }))) {
        return false;
      }
      await api("PATCH", `/api/admin/plots/${p.no}`, body);
      toast(`Plot ${p.no} marked as ${verb}. The website is updated.`);
    } else {
      const ok = await confirmDialog({
        title: `Mark ${nos.length} plots as ${verb}?`,
        message: status === "sold" ? "They'll show as Sold on the website at once, and their listed prices are recorded as the sale prices." : `They'll show as ${verb} on the website at once.`,
        confirmLabel: `Mark ${nos.length} as ${verb}`, danger: status === "sold" || status === "hidden"
      });
      if (!ok) return false;
      const r = await api("POST", "/api/admin/plots/bulk-status", { nos, status });
      toast(`${r.changed} plots marked as ${verb}.`);
    }
    return true;
  }

  // Events
  const reload = async () => { invalidatePlots(); data = await loadPlots(true); draw(); };
  view.addEventListener("click", async (e) => {
    const t = e.target;
    let b;
    if ((b = t.closest("[data-status]")) && b.classList.contains("tab")) { f.status = b.dataset.status; f.page = 0; draw(); return; }
    if ((b = t.closest("[data-sort]"))) { const k = b.dataset.sort; f.dir = f.sort === k ? -f.dir : 1; f.sort = k; draw(); return; }
    if ((b = t.closest("[data-page]"))) { f.page += Number(b.dataset.page); draw(); view.scrollIntoView({ block: "start" }); return; }
    if ((b = t.closest("[data-edit]"))) { openPlotEditor(Number(b.dataset.edit)); return; }
    if ((b = t.closest("[data-delete]"))) { deletePlot(Number(b.dataset.delete)); return; }
    if ((b = t.closest("[data-clear]"))) { f.selected.clear(); draw(); return; }
    if ((b = t.closest("[data-bulk]"))) {
      try { if (await setStatus([...f.selected], b.dataset.bulk)) { f.selected.clear(); await reload(); } } catch (err) { toastError(err); }
    }
  });
  view.addEventListener("change", async (e) => {
    const t = e.target;
    if (t.matches("[data-sel]")) { const n = Number(t.dataset.sel); t.checked ? f.selected.add(n) : f.selected.delete(n); t.closest("tr").classList.toggle("is-selected", t.checked); drawBulk(); return; }
    if (t.id === "check-all") { $$("[data-sel]", view).forEach((c) => { c.checked = t.checked; const n = Number(c.dataset.sel); t.checked ? f.selected.add(n) : f.selected.delete(n); c.closest("tr").classList.toggle("is-selected", t.checked); }); drawBulk(); return; }
    if (t.matches("[data-status-of]")) {
      const no = Number(t.dataset.statusOf);
      const p = data.plots.find((x) => x.no === no);
      t.disabled = true;
      try {
        if (!(await setStatus([no], t.value))) t.value = p.status;
        await reload();
      } catch (err) { toastError(err); t.value = p.status; } finally { t.disabled = false; }
      return;
    }
    if (t.id === "type" || t.id === "block") { f[t.id] = t.value; f.page = 0; draw(); }
  });
  $("#q", view).addEventListener("input", debounce((e) => { f.q = e.target.value; f.page = 0; draw(); }, 150));

  async function deletePlot(no) {
    const p = data.plots.find((x) => x.no === no);
    const ok = await confirmDialog({
      title: `Delete Plot ${no}?`, danger: true, confirmLabel: "Delete plot",
      message: `Plot ${esc(no)} will be removed from the database, the website and every map. Its ${p.images.length ? "images and " : ""}price settings will be lost. Enquiries that mention it are kept. This can't be undone; to take a plot off the website for now, set its status to Hidden instead.`
    });
    if (!ok) return;
    try {
      await api("DELETE", `/api/admin/plots/${no}`);
      toast(`Plot ${no} deleted.`);
      f.selected.delete(no);
      await reload();
    } catch (err) { toastError(err); }
  }

  const onPlots = () => { if (!document.querySelector(".drawer")) reload().catch(() => {}); };
  bus.addEventListener("plots", onPlots);
  const onSaved = () => reload().catch(() => {});
  bus.addEventListener("plot-saved", onSaved);
  await load();
  return () => { bus.removeEventListener("plots", onPlots); bus.removeEventListener("plot-saved", onSaved); };
}

/* =========================================================
   Plot editor: details, status, pricing, images, history.
   no = existing plot number, or null with preset = { poly, ... } for a new plot.
   ========================================================= */

export async function openPlotEditor(no, preset) {
  const isNew = no == null;
  const d = drawer({ title: isNew ? "New plot" : `Plot ${no}`, body: loadingHtml(), foot: "" });
  let meta, plot, extra = { enquiries: [], history: [] };
  try {
    meta = await loadPlots();
    if (isNew) {
      plot = Object.assign({ no: "", also: [], type: meta.categories[0].id, block: "", w: null, d: null, area: null, facing: [], status: "available", price_mode: "category", rate_sqft: null, custom_price: null, description: "", location: "", images: [] }, preset || {});
    } else {
      const r = await api("GET", `/api/admin/plots/${no}`);
      plot = r.plot;
      extra = r;
    }
  } catch (e) {
    d.body.innerHTML = errorHtml(e, false);
    return;
  }
  const canDetails = can("plots.write"), canPrice = can("prices.write"), canStatus = can("plots.status");
  const cats = meta.categories;
  const catOf = (id) => cats.find((c) => c.id === id);
  const dis = (ok) => (ok ? "" : "disabled");

  d.body.innerHTML = `<form id="plot-form" novalidate>
    ${!isNew ? `<div class="kv" style="grid-template-columns:auto 1fr auto 1fr;margin-bottom:1rem"><dt>Status</dt><dd style="text-align:left">${statusPill(plot.status)}</dd><dt>Price</dt><dd style="text-align:left">${lakhs(plot.price)}</dd></div>` : ""}

    <div class="section-card"><h3>Status on the website</h3>
      <div class="status-buttons" role="group" aria-label="Status">${STATUS_ORDER.map((s) => `<button type="button" class="b-${s}" data-set-status="${s}" aria-pressed="${plot.status === s}" ${dis(canStatus)}><i class="dot dot-${s}"></i>${STATUS[s].label}</button>`).join("")}</div>
      <input type="hidden" name="status" value="${esc(plot.status)}">
      <div class="field" id="sold-price-field" ${plot.status === "sold" ? "" : "hidden"}><span>Sale price (₹)</span><input name="sold_price" inputmode="numeric" value="${plot.sold_price ?? ""}" ${dis(canStatus)} placeholder="Defaults to the listed price"><small class="hint">Used for the revenue on the dashboard.</small><small class="err"></small></div>
      <p class="small muted">Available, Reserved and Sold plots are shown on the website. Sold plots get a SOLD badge and can't be enquired about. Hidden plots aren't shown.</p>
    </div>

    <div class="section-card"><h3>Plot details</h3>
      <div class="grid-2">
        <label class="field"><span>Plot number <i>*</i></span><input name="no" inputmode="numeric" value="${esc(plot.no)}" required ${dis(canDetails)}><small class="err"></small></label>
        <label class="field"><span>Also numbered as</span><input name="also" value="${esc((plot.also || []).join(", "))}" placeholder="e.g. 334" ${dis(canDetails)}><small class="hint">For plots carrying two numbers on the plan.</small><small class="err"></small></label>
        <label class="field"><span>Category <i>*</i></span><select name="type" ${dis(canDetails)}>${cats.map((c) => `<option value="${c.id}" ${c.id === plot.type ? "selected" : ""}>${esc(c.name)}</option>`).join("")}</select><small class="err"></small></label>
        <label class="field"><span>Block</span><select name="block" ${dis(canDetails)}><option value="">No block</option>${meta.blocks.map((b) => `<option value="${b.id}" ${b.id === plot.block ? "selected" : ""}>${esc(b.label)}</option>`).join("")}</select><small class="err"></small></label>
      </div>
      <div class="grid-3">
        <label class="field"><span>Width (ft)</span><input name="w" inputmode="decimal" value="${plot.w ?? ""}" ${dis(canDetails)}><small class="err"></small></label>
        <label class="field"><span>Depth (ft)</span><input name="d" inputmode="decimal" value="${plot.d ?? ""}" ${dis(canDetails)}><small class="err"></small></label>
        <label class="field"><span>Area (sq ft)</span><input name="area" inputmode="decimal" value="${plot.area ?? ""}" ${dis(canDetails)}><small class="hint"><button type="button" class="btn btn-ghost btn-sm" data-calc-area style="padding:0" ${dis(canDetails)}>Width × depth</button></small><small class="err"></small></label>
      </div>
      <div class="field" data-field="facing"><span class="field-label">Road facing</span><div class="checks">${meta.facings.map((x) => `<label class="check"><input type="checkbox" name="facing" value="${x}" ${(plot.facing || []).includes(x) ? "checked" : ""} ${dis(canDetails)}>${x}</label>`).join("")}</div><small class="err"></small></div>
      <label class="field"><span>Location note</span><input name="location" value="${esc(plot.location)}" maxlength="300" placeholder="e.g. Opposite Park-1, on the 18 m road" ${dis(canDetails)}><small class="err"></small></label>
      <label class="field"><span>Description</span><textarea name="description" maxlength="2000" rows="3" placeholder="Shown in the plot details on the website" ${dis(canDetails)}>${esc(plot.description)}</textarea><small class="err"></small></label>
    </div>

    <div class="section-card"><h3>Price</h3>
      <div class="price-preview"><div><small>Price on the website</small><br><b id="price-out">–</b></div><small id="price-how"></small></div>
      <div class="radio-cards" data-field="price_mode">
        <label class="radio-card"><input type="radio" name="price_mode" value="category" ${plot.price_mode === "category" ? "checked" : ""} ${dis(canPrice)}><span><b>Category price</b><small id="cat-price-note"></small></span></label>
        <label class="radio-card"><input type="radio" name="price_mode" value="sqft" ${plot.price_mode === "sqft" ? "checked" : ""} ${dis(canPrice)}><span><b>Price per sq ft</b><small>Total = area × rate, worked out automatically.</small></span></label>
        <label class="radio-card"><input type="radio" name="price_mode" value="custom" ${plot.price_mode === "custom" ? "checked" : ""} ${dis(canPrice)}><span><b>Custom price</b><small>A fixed price for this plot only.</small></span></label>
      </div>
      <div class="grid-2" style="margin-top:.8rem">
        <label class="field" id="rate-field"><span>Rate per sq ft</span><span class="input-group"><span class="addon">₹</span><input name="rate_sqft" inputmode="decimal" value="${plot.rate_sqft ?? ""}" ${dis(canPrice)}><span class="addon">/ sq ft</span></span><small class="err"></small></label>
        <label class="field" id="custom-field"><span>Plot price</span><span class="input-group"><span class="addon">₹</span><input name="custom_price" inputmode="numeric" value="${plot.custom_price ?? ""}" ${dis(canPrice)}></span><small class="err"></small></label>
      </div>
      ${canPrice ? "" : '<p class="small muted">Your role can\'t change prices.</p>'}
    </div>

    ${isNew ? '<div class="notice is-info">The plot\'s outline comes from where you placed it on the map. After saving, use <b>Edit outline</b> on the site map to match it to the plan.</div>' : `
    <div class="section-card"><h3>Images</h3>
      <div class="img-grid" id="img-grid"></div>
      ${canDetails ? `<label class="dropzone" id="dropzone">${icon("upload")}<br><b>Upload photos</b> or drop them here<br><small>JPEG, PNG or WebP. Large photos are resized before upload. Up to 12 per plot.</small><input type="file" accept="image/jpeg,image/png,image/webp" multiple></label>` : ""}
    </div>
    <div class="section-card"><h3>Enquiries for this plot</h3>${extra.enquiries.length ? `<ul class="history">${extra.enquiries.map((e) => `<li><a href="#/enquiries/${e.id}">${esc(e.name)}</a> · ${esc(e.phone)} · ${enqPill(e.status)} <span class="muted small">${esc(ago(e.created_at))}</span></li>`).join("")}</ul>` : '<p class="muted small">No enquiries yet.</p>'}</div>
    <div class="section-card"><h3>History</h3>${extra.history.length ? `<ul class="history">${extra.history.map((h) => `<li>${esc(h.summary)}<br><span class="muted small">${esc(h.admin_email)} · ${esc(dateTime(h.at))}</span></li>`).join("")}</ul>` : '<p class="muted small">No changes recorded yet.</p>'}</div>`}
  </form>`;
  d.el.insertAdjacentHTML("beforeend", `<div class="drawer-foot">
    ${!isNew ? `<a class="btn btn-ghost left" href="#/map/${plot.no}">${icon("pin")}Show on map</a>` : '<span class="left"></span>'}
    <button class="btn btn-outline" type="button" data-close-drawer>Cancel</button>
    <button class="btn btn-primary" type="submit" form="plot-form" ${canDetails || canPrice || canStatus ? "" : "disabled"}>${isNew ? "Create plot" : "Save changes"}</button></div>`);
  const form = $("#plot-form", d.el);
  $("[data-close-drawer]", d.el).addEventListener("click", d.close);
  form.addEventListener("input", () => { form.dataset.dirty = "1"; });

  // Status buttons
  $$("[data-set-status]", form).forEach((b) => b.addEventListener("click", () => {
    form.status.value = b.dataset.setStatus;
    $$("[data-set-status]", form).forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
    $("#sold-price-field", form).hidden = form.status.value !== "sold";
    form.dataset.dirty = "1";
  }));

  // Live price preview
  const numVal = (n) => { const v = String(form[n].value).replace(/[,\s₹]/g, ""); return v === "" ? null : Number(v); };
  function preview() {
    const mode = form.price_mode.value;
    const cat = catOf(form.type.value);
    const area = numVal("area");
    let price = null, how = "";
    if (mode === "custom") { price = numVal("custom_price"); how = "Custom price"; }
    else if (mode === "sqft") { const r = numVal("rate_sqft"); price = area && r ? Math.round(area * r) : null; how = area && r ? `${num(area)} sq ft × ₹${num(r)}` : "Enter the area and the rate"; }
    else if (cat.pricing === "sqft" && cat.rate_sqft && area) { price = Math.round(area * cat.rate_sqft); how = `${num(area)} sq ft × ₹${num(cat.rate_sqft)} (category rate)`; }
    else { price = cat.base_price; how = `${cat.name} price`; }
    $("#price-out", form).textContent = price ? inr(price) : "–";
    $("#price-how", form).textContent = how;
    $("#cat-price-note", form).textContent = cat.pricing === "sqft" ? `₹${num(cat.rate_sqft)} per sq ft for every ${cat.name.toLowerCase()} (set on the Pricing page).` : `${lakhs(cat.base_price)} for every ${cat.name.toLowerCase()} (set on the Pricing page).`;
    $("#rate-field", form).hidden = mode !== "sqft";
    $("#custom-field", form).hidden = mode !== "custom";
  }
  form.addEventListener("input", preview);
  form.addEventListener("change", preview);
  preview();
  const calc = $("[data-calc-area]", form);
  if (calc) calc.addEventListener("click", () => {
    const w = numVal("w"), dd = numVal("d");
    if (w && dd) { form.area.value = Math.round(w * dd); preview(); form.dataset.dirty = "1"; }
    else {
      const errs = {};
      if (!w) errs.w = "Enter the width.";
      if (!dd) errs.d = "Enter the depth.";
      showFieldErrors(form, errs);
    }
  });

  // Images
  if (!isNew) {
    const drawImgs = () => {
      const g = $("#img-grid", form);
      g.innerHTML = plot.images.length ? plot.images.map((u, i) => `<div class="img-tile"><img src="${esc(u)}" alt="Plot ${plot.no} photo ${i + 1}" loading="lazy">${i === 0 ? '<span class="cover">Cover</span>' : ""}
        ${canDetails ? `<div class="tile-actions">${i ? `<button type="button" data-cover="${esc(u)}">Make cover</button>` : ""}<button type="button" data-remove-img="${esc(u)}">Remove</button></div>` : ""}</div>`).join("") : '<p class="muted small" style="grid-column:1/-1;margin:0">No images yet.</p>';
    };
    drawImgs();
    const upload = async (files) => {
      for (const file of files) {
        const g = $("#img-grid", form);
        const ph = document.createElement("div");
        ph.className = "img-tile is-uploading";
        ph.innerHTML = '<span class="spinner"></span>';
        g.appendChild(ph);
        try {
          const dataUrl = await readImage(file);
          const r = await api("POST", `/api/admin/plots/${plot.no}/images`, { dataUrl });
          plot = r.plot;
          toast("Image added. It shows in the plot details on the website.");
        } catch (err) { toastError(err); }
        drawImgs();
      }
      bus.dispatchEvent(new CustomEvent("plot-saved"));
    };
    const dz = $("#dropzone", form);
    if (dz) {
      dz.querySelector("input").addEventListener("change", (e) => { upload([...e.target.files]); e.target.value = ""; });
      dz.addEventListener("dragover", (e) => { e.preventDefault(); dz.classList.add("is-over"); });
      dz.addEventListener("dragleave", () => dz.classList.remove("is-over"));
      dz.addEventListener("drop", (e) => { e.preventDefault(); dz.classList.remove("is-over"); upload([...e.dataTransfer.files]); });
    }
    form.addEventListener("click", async (e) => {
      const rm = e.target.closest("[data-remove-img]"), cv = e.target.closest("[data-cover]");
      try {
        if (rm) {
          if (!(await confirmDialog({ title: "Remove this image?", message: "It will be removed from the website and deleted.", confirmLabel: "Remove", danger: true }))) return;
          plot = (await api("POST", `/api/admin/plots/${plot.no}/images/remove`, { url: rm.dataset.removeImg })).plot;
          drawImgs(); toast("Image removed.");
        } else if (cv) {
          const imgs = [cv.dataset.cover].concat(plot.images.filter((u) => u !== cv.dataset.cover));
          plot = (await api("PATCH", `/api/admin/plots/${plot.no}`, { images: imgs })).plot;
          drawImgs(); toast("Cover image changed.");
        }
      } catch (err) { toastError(err); }
    });
  }

  // Save
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = $('button[type="submit"]', d.el);
    const body = {};
    const out = (n) => { const v = String(form[n].value).trim(); return v === "" ? null : v; };
    if (canDetails) {
      const also = out("also") ? out("also").split(/[,\s/]+/).filter(Boolean) : [];
      Object.assign(body, {
        type: form.type.value, block: form.block.value || null, w: out("w"), d: out("d"), area: out("area"), also,
        facing: $$("input[name=facing]:checked", form).map((c) => c.value), location: form.location.value, description: form.description.value
      });
      if (isNew) body.no = out("no");
      else if (Number(out("no")) !== plot.no) body.new_no = out("no");
    }
    if (canPrice) {
      body.price_mode = form.price_mode.value;
      if (body.price_mode === "sqft") body.rate_sqft = out("rate_sqft");
      if (body.price_mode === "custom") body.custom_price = out("custom_price");
    }
    if (canStatus) {
      const st = form.status.value;
      if (isNew || st !== plot.status) body.status = st;
      if (st === "sold" && out("sold_price") != null) body.sold_price = out("sold_price");
    }
    // Client-side checks mirror the server's.
    const errs = {};
    if (canDetails && !/^\d+$/.test(String(out("no") || ""))) errs.no = "Enter the plot number.";
    if (canPrice && body.price_mode === "sqft" && !(Number(String(body.rate_sqft || "").replace(/,/g, "")) > 0)) errs.rate_sqft = "Enter the price per sq ft.";
    if (canPrice && body.price_mode === "custom" && !(Number(String(body.custom_price || "").replace(/,/g, "")) >= 1000)) errs.custom_price = "Enter the plot price.";
    if (Object.keys(errs).length) return showFieldErrors(form, errs);
    if (!isNew && body.status === "hidden" && plot.status !== "hidden" && !(await confirmDialog({ title: `Hide Plot ${plot.no}?`, message: "It will be removed from the public website and its maps.", confirmLabel: "Hide plot" }))) return;
    if (isNew) body.poly = plot.poly;
    if (!isNew && !Object.keys(body).length) { d.close(); return; }
    setBusy(btn, true);
    try {
      const r = isNew ? await api("POST", "/api/admin/plots", body) : await api("PATCH", `/api/admin/plots/${plot.no}`, body);
      delete form.dataset.dirty;
      invalidatePlots();
      toast(isNew ? `Plot ${r.plot.no} created. It's on the website now.` : `Plot ${r.plot.no} saved. The website is updated.`);
      bus.dispatchEvent(new CustomEvent("plot-saved", { detail: r.plot }));
      d.close();
    } catch (err) {
      if (err.fields) {
        const map = { new_no: "no" };
        showFieldErrors(form, Object.fromEntries(Object.entries(err.fields).map(([k, v]) => [map[k] || k, v])));
        toast(err.message, "error");
      } else toastError(err);
    } finally {
      setBusy(btn, false);
    }
  });
}
