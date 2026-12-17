// Dashboard: headline figures, availability by category, enquiries over 30 days, recent activity.
import { $, $$, api, esc, num, lakhs, inr, ago, dateOnly, STATUS, STATUS_ORDER, enqPill, icon, bus, loadingHtml, errorHtml, can } from "./core.js";

const NAVY = "#153256";

export async function render(view) {
  let stopped = false;
  async function load() {
    try {
      const s = await api("GET", "/api/admin/stats");
      if (!stopped) draw(view, s);
    } catch (e) {
      if (stopped) return;
      view.innerHTML = errorHtml(e);
      $("[data-retry]", view).addEventListener("click", load);
    }
  }
  view.innerHTML = loadingHtml("Loading the dashboard…");
  await load();
  const onChange = () => load();
  bus.addEventListener("plots", onChange);
  bus.addEventListener("enquiry", onChange);
  return () => {
    stopped = true;
    bus.removeEventListener("plots", onChange);
    bus.removeEventListener("enquiry", onChange);
  };
}

function tile({ label, value, sub, status, accent, href }) {
  const tag = href ? "a" : "div";
  return `<${tag} class="card stat${accent ? " is-accent" : ""}"${href ? ` href="${href}"` : ""}${status ? ` style="--c:${STATUS[status].color}"` : ""}>
    ${status ? '<span class="bar"></span>' : ""}
    <div class="label">${status ? `<i class="dot dot-${status}"></i>` : ""}${esc(label)}</div>
    <div class="value">${value}</div>${sub ? `<div class="sub">${sub}</div>` : ""}</${tag}>`;
}

function draw(view, s) {
  const P = s.plots;
  const pct = (n) => (P.total ? Math.round((n / P.total) * 100) : 0);
  const newEnq = s.enquiries.byStatus.new || 0;
  view.innerHTML = `
    <div class="page-head"><div><h1>Dashboard</h1><p>Nellai Emirates at a glance. Figures update live as plots change.</p></div>
      <div class="page-actions">${can("plots.status") ? `<a class="btn btn-outline" href="#/map">${icon("map")}Open site map</a>` : ""}<a class="btn btn-primary" href="#/plots">${icon("plots")}Manage plots</a></div></div>
    <div class="stats">
      ${tile({ label: "Total plots", value: num(P.total), sub: P.hidden ? `${num(P.hidden)} hidden from the website` : "All shown on the website", href: "#/plots" })}
      ${tile({ label: "Available", value: num(P.available), sub: `${pct(P.available)}% of plots`, status: "available", href: "#/plots?status=available" })}
      ${tile({ label: "Reserved", value: num(P.reserved), sub: `${pct(P.reserved)}% of plots`, status: "reserved", href: "#/plots?status=reserved" })}
      ${tile({ label: "Sold", value: num(P.sold), sub: `${pct(P.sold)}% of plots`, status: "sold", href: "#/plots?status=sold" })}
      ${tile({ label: "Total revenue", value: lakhs(s.revenue.sold), sub: `${inr(s.revenue.sold)} from ${num(s.revenue.soldCount)} sold plots`, accent: true })}
      ${tile({ label: "Unsold stock value", value: lakhs(s.revenue.availableValue + s.revenue.reservedValue), sub: `${lakhs(s.revenue.reservedValue)} of it reserved` })}
      ${tile({ label: "New enquiries", value: num(newEnq), sub: `${num(s.enquiries.last30)} in the last 30 days`, href: "#/enquiries" })}
    </div>

    <div class="dash-grid">
      <section class="card">
        <div class="card-head"><div><h2>Availability by plot category</h2><p>Number of plots in each status</p></div>
          <div class="seg-toggle" role="group" aria-label="Show as"><button class="is-active" data-view="chart" data-for="avail">Chart</button><button data-view="table" data-for="avail">Table</button></div></div>
        <div class="card-body" id="avail"></div>
      </section>
      <section class="card">
        <div class="card-head"><div><h2>Enquiries, last 30 days</h2><p>${num(s.enquiries.last30)} enquiries from the website</p></div>
          <div class="seg-toggle" role="group" aria-label="Show as"><button class="is-active" data-view="chart" data-for="enq">Chart</button><button data-view="table" data-for="enq">Table</button></div></div>
        <div class="card-body" id="enq"></div>
      </section>
      <section class="card">
        <div class="card-head"><div><h2>Recent activity</h2><p>Changes made by admins</p></div>${can("activity.read") ? '<a class="btn btn-ghost btn-sm" href="#/activity">View all</a>' : ""}</div>
        <div class="card-body">${feed(s.recentActivity)}</div>
      </section>
      <section class="card">
        <div class="card-head"><div><h2>Latest enquiries</h2><p>${num(s.enquiries.total)} in total</p></div>${can("enquiries.read") ? '<a class="btn btn-ghost btn-sm" href="#/enquiries">View all</a>' : ""}</div>
        <div class="card-body">${enquiryList(s.recentEnquiries)}</div>
      </section>
    </div>`;

  const views = { avail: "chart", enq: "chart" };
  const paint = () => {
    $("#avail", view).innerHTML = views.avail === "chart" ? availabilityChart(s.categories) : availabilityTable(s.categories);
    $("#enq", view).innerHTML = views.enq === "chart" ? enquiryChart(s.enquiries.days) : enquiryTable(s.enquiries.days);
    bindTips(view);
  };
  $$(".seg-toggle button", view).forEach((b) => b.addEventListener("click", () => {
    views[b.dataset.for] = b.dataset.view;
    $$(`[data-for="${b.dataset.for}"]`, view).forEach((x) => x.classList.toggle("is-active", x === b));
    paint();
  }));
  paint();
}

/* ---------- Availability: horizontal stacked bars, one row per category ---------- */

function availabilityChart(cats) {
  const keys = STATUS_ORDER.filter((k) => cats.some((c) => c[k] > 0));
  if (!cats.length) return '<p class="muted">No plots yet.</p>';
  const W = 640, labelW = 120, valW = 44, rowH = 34, barH = 18, gap = 2;
  const max = Math.max(...cats.map((c) => c.total), 1);
  const plotW = W - labelW - valW;
  const H = cats.length * rowH + 6;
  let rows = "";
  cats.forEach((c, i) => {
    const y = i * rowH + (rowH - barH) / 2;
    let x = labelW;
    const segs = keys.filter((k) => c[k] > 0);
    const clip = `clip-${c.id}`;
    const totalW = (c.total / max) * plotW;
    let parts = "";
    segs.forEach((k, j) => {
      const w = (c[k] / max) * plotW;
      const drawW = Math.max(0, w - (j < segs.length - 1 ? gap : 0));
      const tip = `<b>${esc(c.name)}</b><br><span class="k" style="background:${STATUS[k].color}"></span>${STATUS[k].label}: <b>${num(c[k])}</b> of ${num(c.total)} (${Math.round((c[k] / c.total) * 100)}%)`;
      parts += `<rect class="mark" x="${x.toFixed(1)}" y="${y}" width="${drawW.toFixed(1)}" height="${barH}" fill="${STATUS[k].color}" data-tip="${esc(tip)}"/>`;
      x += w;
    });
    rows += `<text class="row-label" x="0" y="${y + barH / 2}" dominant-baseline="central">${esc(c.name.replace(" Plot", ""))}</text>
      <defs><clipPath id="${clip}"><rect x="${labelW}" y="${y}" width="${totalW.toFixed(1)}" height="${barH}" rx="4"/></clipPath></defs>
      <g clip-path="url(#${clip})">${parts}</g>
      <text class="val" x="${(labelW + totalW + 8).toFixed(1)}" y="${y + barH / 2}" dominant-baseline="central">${num(c.total)}</text>`;
  });
  const legend = `<div class="legend">${keys.map((k) => `<span><i style="background:${STATUS[k].color}"></i>${STATUS[k].label}</span>`).join("")}</div>`;
  return `${legend}<div class="chart"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Plots by category and status">${rows}</svg></div>`;
}
function availabilityTable(cats) {
  const keys = STATUS_ORDER;
  return `<div class="table-wrap"><table class="table"><thead><tr><th>Category</th>${keys.map((k) => `<th class="right">${STATUS[k].label}</th>`).join("")}<th class="right">Total</th></tr></thead><tbody>
    ${cats.map((c) => `<tr><td><span class="sw" style="--sw:${esc(c.color)}"></span> ${esc(c.name)}</td>${keys.map((k) => `<td class="right num">${num(c[k])}</td>`).join("")}<td class="right num"><b>${num(c.total)}</b></td></tr>`).join("")}
    </tbody></table></div>`;
}

/* ---------- Enquiries: one column per day ---------- */

function niceMax(v) {
  if (v <= 4) return 4;
  const step = Math.pow(10, Math.floor(Math.log10(v)));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * step >= v) return m * step;
  return 10 * step;
}
function enquiryChart(days) {
  const W = 640, H = 220, left = 30, bottom = 24, top = 8;
  const max = niceMax(Math.max(...days.map((d) => d.count), 0));
  const plotH = H - bottom - top, plotW = W - left;
  const colW = plotW / days.length;
  const barW = Math.max(4, colW - 2);
  const ticks = [0, max / 2, max];
  let g = ticks.map((t) => {
    const y = top + plotH - (t / max) * plotH;
    return `<line x1="${left}" x2="${W}" y1="${y}" y2="${y}" class="${t === 0 ? "baseline" : ""}" ${t === 0 ? "" : 'stroke="#e7e7e7"'}/><text x="${left - 6}" y="${y}" text-anchor="end" dominant-baseline="central">${num(t)}</text>`;
  }).join("");
  let bars = "", hits = "";
  days.forEach((d, i) => {
    const x = left + i * colW + (colW - barW) / 2;
    const h = (d.count / max) * plotH;
    const y = top + plotH - h;
    const label = new Date(d.date + "T00:00:00").toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" });
    const tip = `<b>${esc(label)}</b><br>${num(d.count)} ${d.count === 1 ? "enquiry" : "enquiries"}`;
    if (d.count > 0) {
      const r = Math.min(4, barW / 2, h);
      // Rounded top, square base on the baseline.
      bars += `<path class="mark" fill="${NAVY}" d="M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + barW - r}Q${x + barW},${y} ${x + barW},${y + r}V${y + h}Z"/>`;
    }
    hits += `<rect class="hit" x="${left + i * colW}" y="${top}" width="${colW}" height="${plotH}" data-tip="${esc(tip)}"/>`;
    if (i % 5 === 4 || i === days.length - 1) {
      const short = new Date(d.date + "T00:00:00").toLocaleDateString("en-IN", { day: "numeric", month: "short" });
      g += `<text x="${left + i * colW + colW / 2}" y="${H - 6}" text-anchor="middle">${esc(short)}</text>`;
    }
  });
  const total = days.reduce((t, d) => t + d.count, 0);
  if (!total) return `<div class="empty">${icon("enquiries")}<h3>No enquiries in the last 30 days</h3><p>Enquiries sent from the website's forms appear here.</p></div>`;
  return `<div class="chart"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Enquiries per day over the last 30 days">${g}${bars}${hits}</svg></div>`;
}
function enquiryTable(days) {
  const rows = days.slice().reverse().filter((d) => d.count > 0);
  if (!rows.length) return '<p class="muted">No enquiries in the last 30 days.</p>';
  return `<div class="table-wrap"><table class="table"><thead><tr><th>Date</th><th class="right">Enquiries</th></tr></thead><tbody>
    ${rows.map((d) => `<tr><td>${esc(dateOnly(new Date(d.date + "T00:00:00").getTime()))}</td><td class="right num">${num(d.count)}</td></tr>`).join("")}</tbody></table></div>`;
}

function bindTips(root) {
  $$(".chart", root).forEach((chart) => {
    let tip = $(".chart-tip", chart);
    if (!tip) { tip = document.createElement("div"); tip.className = "chart-tip"; tip.hidden = true; chart.appendChild(tip); }
    const show = (e) => {
      const t = e.target.closest("[data-tip]");
      if (!t) { tip.hidden = true; return; }
      const r = chart.getBoundingClientRect();
      tip.innerHTML = t.dataset.tip;
      tip.style.left = e.clientX - r.left + "px";
      tip.style.top = e.clientY - r.top + "px";
      tip.hidden = false;
    };
    chart.addEventListener("pointermove", show);
    chart.addEventListener("pointerdown", show);
    chart.addEventListener("pointerleave", () => { tip.hidden = true; });
  });
}

/* ---------- Lists ---------- */

const ACTION_ICON = (a) => (a === "plot.sold" ? ["check", "is-sold"] : a === "plot.price" ? ["pricing", "is-price"] : a.startsWith("enquiry") ? ["enquiries", "is-enquiry"] : a.startsWith("auth") ? ["key", "is-auth"] : a.startsWith("settings") ? ["website", ""] : ["edit", ""]);
export function feed(items) {
  if (!items.length) return '<p class="muted">No activity yet.</p>';
  return `<ul class="feed">${items.map((a) => {
    const [ic, cls] = ACTION_ICON(a.action);
    return `<li><span class="ico ${cls}">${icon(ic)}</span><span class="what">${esc(a.summary)}</span><span class="when">${esc(a.admin_email)} · ${esc(ago(a.at))}</span></li>`;
  }).join("")}</ul>`;
}
function enquiryList(items) {
  if (!items.length) return `<div class="empty">${icon("enquiries")}<h3>No enquiries yet</h3><p>They'll appear here as soon as a visitor sends the form.</p></div>`;
  return `<ul class="feed">${items.map((e) => `<li><span class="ico is-enquiry">${icon("enquiries")}</span>
    <span class="what"><a href="#/enquiries/${e.id}">${esc(e.name)}</a>${e.plot_no ? ` · Plot ${esc(e.plot_label || e.plot_no)}` : ""} ${enqPill(e.status)}</span>
    <span class="when">${e.kind === "enquiry" ? "Plot enquiry" : "Site visit request"} · ${esc(ago(e.created_at))}</span></li>`).join("")}</ul>`;
}
