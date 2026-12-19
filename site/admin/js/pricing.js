// Pricing: category prices (fixed or per sq ft), bulk per-sq-ft pricing, and plots with their own price.
import { $, $$, api, can, esc, num, lakhs, inr, icon, toast, toastError, confirmDialog, setBusy, showFieldErrors, loadPlots, invalidatePlots, bus, loadingHtml, errorHtml, STATUS, statusPill } from "./core.js";
import { openPlotEditor } from "./plots.js";

export async function render(view) {
  let data;
  let showPrices = true; // the website's "show prices" switch (settings section "pricing")
  view.innerHTML = loadingHtml("Loading prices…");
  async function load(force) {
    try {
      const [plots, settings] = await Promise.all([loadPlots(force), api("GET", "/api/admin/settings")]);
      data = plots;
      showPrices = !(settings.site.pricing && settings.site.pricing.showPrices === false);
      draw();
    } catch (e) {
      view.innerHTML = errorHtml(e);
      $("[data-retry]", view).addEventListener("click", () => load(true));
    }
  }

  // Price a plot would have under its category's settings (what "category price" means).
  function catPrice(p, c) {
    if (c.pricing === "sqft" && c.rate_sqft > 0 && p.area > 0) return Math.round(p.area * c.rate_sqft);
    return c.base_price;
  }

  function draw() {
    const overrides = data.plots.filter((p) => p.price_mode !== "category");
    view.innerHTML = `
      <div class="page-head"><div><h1>Pricing</h1><p>Set prices by category or per sq ft. Each plot's total is worked out from its area automatically, and the website updates at once.</p></div></div>
      <section class="card"><div class="card-body switch-row">
        <div><h2>Show prices on the website</h2>
          <p class="muted">${showPrices
            ? "On: visitors see the price of every plot and plot type, and the EMI estimator."
            : "Off: the website shows “Price on request” instead of prices and hides the EMI estimator. No price is sent to visitors at all. The prices below are kept."}</p></div>
        <label class="switch"><input type="checkbox" role="switch" data-show-prices ${showPrices ? "checked" : ""} ${can("prices.write") ? "" : "disabled"} aria-label="Show prices on the website"><span aria-hidden="true"></span></label>
      </div></section>
      <section class="card"><div class="card-head"><div><h2>Category prices</h2><p>Apply to every plot in the category that doesn't have its own price.</p></div></div>
        <div class="card-body"><div class="table-wrap"><table class="table">
          <thead><tr><th>Category</th><th>Pricing</th><th>Plot price</th><th>Rate per sq ft</th><th class="right">Plots</th><th class="right">Price range now</th><th></th></tr></thead>
          <tbody>${data.categories.map((c) => {
            const mine = data.plots.filter((p) => p.type === c.id);
            const prices = mine.map((p) => p.price).filter(Boolean);
            const range = prices.length ? (Math.min(...prices) === Math.max(...prices) ? lakhs(prices[0]) : `${lakhs(Math.min(...prices))} – ${lakhs(Math.max(...prices))}`) : "–";
            return `<tr data-cat="${c.id}">
              <td class="nowrap"><span class="sw" style="--sw:${esc(c.color)}"></span> <b>${esc(c.name)}</b></td>
              <td><select class="select" name="pricing" aria-label="Pricing for ${esc(c.name)}"><option value="fixed" ${c.pricing === "fixed" ? "selected" : ""}>Fixed per plot</option><option value="sqft" ${c.pricing === "sqft" ? "selected" : ""}>Per sq ft</option></select></td>
              <td><div class="field" style="margin:0"><span class="input-group"><span class="addon">₹</span><input name="base_price" inputmode="numeric" value="${c.base_price}" aria-label="Plot price for ${esc(c.name)}" style="width:120px"></span><small class="err"></small></div></td>
              <td><div class="field" style="margin:0"><span class="input-group"><span class="addon">₹</span><input name="rate_sqft" inputmode="decimal" value="${c.rate_sqft ?? ""}" placeholder="–" aria-label="Rate per sq ft for ${esc(c.name)}" style="width:90px"></span><small class="err"></small></div></td>
              <td class="right num">${num(mine.length)}</td>
              <td class="right nowrap">${range}</td>
              <td class="right"><button class="btn btn-primary btn-sm" data-save-cat="${c.id}">Save</button></td></tr>`;
          }).join("")}</tbody></table></div>
          <p class="small muted" style="margin-top:.8rem">With <b>Per sq ft</b>, each plot's price is its area × the rate. With <b>Fixed per plot</b>, every plot in the category costs the plot price. Plot names, colours and descriptions are on the <a href="#/website">Website content</a> page.</p>
        </div></section>

      <section class="card"><div class="card-head"><div><h2>Set a price per sq ft for many plots</h2><p>Gives the chosen plots their own rate, whatever their category's pricing.</p></div></div>
        <form class="card-body" id="bulk" novalidate>
          <div class="grid-3">
            <label class="field"><span>Category</span><select name="type"><option value="">All categories</option>${data.categories.map((c) => `<option value="${c.id}">${esc(c.name)}</option>`).join("")}</select></label>
            <label class="field"><span>Plots</span><select name="status"><option value="open">Available and reserved</option><option value="available">Available only</option><option value="all">All, including sold</option></select></label>
            <label class="field"><span>Rate per sq ft</span><span class="input-group"><span class="addon">₹</span><input name="rate_sqft" inputmode="decimal" placeholder="e.g. 420"></span><small class="err"></small></label>
          </div>
          <div id="bulk-preview" class="notice is-info">Choose plots and a rate to preview the new prices.</div>
          <div class="save-row"><button class="btn btn-outline" type="button" data-reset>Reset these plots to their category price</button><button class="btn btn-primary" type="submit">Apply rate</button></div>
        </form></section>

      <section class="card"><div class="card-head"><div><h2>Plots with their own price</h2><p>${num(overrides.length)} plots use a per sq ft rate or a custom price instead of their category price.</p></div></div>
        <div class="table-wrap">${overrides.length ? `<table class="table"><thead><tr><th>Plot</th><th>Category</th><th class="right">Area</th><th>Pricing</th><th class="right">Price</th><th class="right">Category price</th><th>Status</th><th></th></tr></thead><tbody>
          ${overrides.map((p) => {
            const c = data.categories.find((x) => x.id === p.type) || {};
            return `<tr><td class="plot-no">${p.no}</td><td>${esc(c.name || p.type)}</td><td class="right num">${num(p.area)} sq ft</td>
              <td>${p.price_mode === "sqft" ? `₹${num(p.rate_sqft)} / sq ft` : "Custom"}</td><td class="right num"><b>${lakhs(p.price)}</b></td><td class="right num muted">${lakhs(catPrice(p, c))}</td>
              <td>${statusPill(p.status)}</td>
              <td class="actions"><button class="btn btn-ghost btn-sm" data-edit="${p.no}">${icon("edit")}Edit</button><button class="btn btn-ghost btn-sm" data-reset-one="${p.no}">Use category price</button></td></tr>`;
          }).join("")}</tbody></table>` : '<div class="empty"><h3>Every plot uses its category price</h3><p>Give a plot its own price from the plot editor, or use the tool above.</p></div>'}</div></section>`;
    bindBulk();
  }

  function targets(form) {
    const t = form.type.value, st = form.status.value;
    return data.plots.filter((p) => (!t || p.type === t) && (st === "all" ? p.status !== "hidden" : st === "available" ? p.status === "available" : p.status === "available" || p.status === "reserved"));
  }
  function bindBulk() {
    const form = $("#bulk", view);
    const update = () => {
      const list = targets(form);
      const rate = Number(String(form.rate_sqft.value).replace(/[,\s₹]/g, ""));
      const box = $("#bulk-preview", view);
      if (!list.length) { box.textContent = "No plots match."; return; }
      if (!(rate > 0)) { box.innerHTML = `${num(list.length)} plots selected. Enter a rate to preview their new prices.`; return; }
      const now = list.reduce((t, p) => t + (p.price || 0), 0);
      const next = list.reduce((t, p) => t + Math.round((p.area || 0) * rate), 0);
      const prices = list.map((p) => Math.round((p.area || 0) * rate));
      const diff = next - now;
      box.innerHTML = `<b>${num(list.length)} plots</b> would cost ${lakhs(Math.min(...prices))} to ${lakhs(Math.max(...prices))} each (₹${num(rate)} × area).
        Their total value would go from ${lakhs(now)} to <b>${lakhs(next)}</b> (${diff >= 0 ? "+" : "−"}${lakhs(Math.abs(diff))}).
        ${list.some((p) => !p.area) ? "<br>Plots without an area keep a price of ₹0 until you add their area." : ""}`;
    };
    form.addEventListener("input", update);
    form.addEventListener("change", update);
    update();
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const list = targets(form);
      const rate = Number(String(form.rate_sqft.value).replace(/[,\s₹]/g, ""));
      if (!(rate > 0)) return showFieldErrors(form, { rate_sqft: "Enter the rate per sq ft." });
      if (!list.length) return toast("No plots match.", "error");
      if (!(await confirmDialog({ title: `Set ₹${num(rate)} per sq ft for ${num(list.length)} plots?`, message: "Their prices change on the website immediately. Every change is recorded in the activity log.", confirmLabel: "Apply rate" }))) return;
      const btn = $("button[type=submit]", form);
      setBusy(btn, true, "Applying…");
      try {
        const r = await api("POST", "/api/admin/pricing/apply", { mode: "sqft", rate_sqft: rate, nos: list.map((p) => p.no) });
        toast(`${num(r.changed)} plot prices changed.`);
        await reload();
      } catch (err) { if (err.fields) showFieldErrors(form, err.fields); toastError(err); } finally { setBusy(btn, false); }
    });
    $("[data-reset]", form).addEventListener("click", async () => {
      const list = targets(form).filter((p) => p.price_mode !== "category");
      if (!list.length) return toast("These plots already use their category price.", "info");
      if (!(await confirmDialog({ title: `Reset ${num(list.length)} plots to their category price?`, message: "Their own rates and custom prices are removed.", confirmLabel: "Reset prices", danger: true }))) return;
      try {
        const r = await api("POST", "/api/admin/pricing/apply", { mode: "category", nos: list.map((p) => p.no) });
        toast(`${num(r.changed)} plot prices changed.`);
        await reload();
      } catch (err) { toastError(err); }
    });
  }

  async function reload() { invalidatePlots(); data = await loadPlots(true); draw(); }

  view.addEventListener("change", async (e) => {
    const sw = e.target.closest("[data-show-prices]");
    if (!sw) return;
    const want = sw.checked;
    sw.disabled = true;
    try {
      await api("PUT", "/api/admin/settings/pricing", { showPrices: want });
      showPrices = want;
      toast(want ? "Prices are now shown on the website." : "Prices are now hidden on the website.");
      draw();
    } catch (err) {
      sw.checked = !want;
      sw.disabled = false;
      toastError(err);
    }
  });

  view.addEventListener("click", async (e) => {
    const b = e.target.closest("[data-save-cat]");
    if (b) {
      const row = b.closest("tr");
      const c = data.categories.find((x) => x.id === b.dataset.saveCat);
      const body = {
        pricing: $("[name=pricing]", row).value,
        base_price: String($("[name=base_price]", row).value).replace(/[,\s₹]/g, ""),
        rate_sqft: String($("[name=rate_sqft]", row).value).replace(/[,\s₹]/g, "") || null
      };
      if (body.pricing === "sqft" && !(Number(body.rate_sqft) > 0)) return showFieldErrors(row, { rate_sqft: "Enter a rate." });
      if (!(Number(body.base_price) >= 1000)) return showFieldErrors(row, { base_price: "Enter the plot price." });
      const mine = data.plots.filter((p) => p.type === c.id && p.price_mode === "category");
      const after = (p) => (body.pricing === "sqft" ? Math.round(p.area * Number(body.rate_sqft)) : Number(body.base_price));
      const changed = mine.filter((p) => after(p) !== p.price).length;
      if (changed && !(await confirmDialog({ title: `Update ${c.name} prices?`, message: `${num(changed)} plot prices will change on the website immediately.`, confirmLabel: "Update prices" }))) return;
      setBusy(b, true, "Saving");
      try {
        const r = await api("PATCH", `/api/admin/categories/${c.id}`, body);
        toast(`${c.name} saved. ${num(r.changedPlots)} plot prices changed.`);
        await reload();
      } catch (err) { if (err.fields) showFieldErrors(row, err.fields); toastError(err); } finally { setBusy(b, false); }
      return;
    }
    const ed = e.target.closest("[data-edit]");
    if (ed) { openPlotEditor(Number(ed.dataset.edit)); return; }
    const one = e.target.closest("[data-reset-one]");
    if (one) {
      try {
        await api("PATCH", `/api/admin/plots/${one.dataset.resetOne}`, { price_mode: "category" });
        toast(`Plot ${one.dataset.resetOne} now uses its category price.`);
        await reload();
      } catch (err) { toastError(err); }
    }
  });

  const onPlots = () => { if (!document.querySelector(".drawer")) reload().catch(() => {}); };
  bus.addEventListener("plots", onPlots);
  bus.addEventListener("plot-saved", onPlots);
  await load();
  return () => { bus.removeEventListener("plots", onPlots); bus.removeEventListener("plot-saved", onPlots); };
}
