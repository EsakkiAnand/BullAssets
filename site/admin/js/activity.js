// Activity log: who changed what, and when.
import { $, api, esc, dateTime, ago, icon, debounce, loadingHtml, errorHtml } from "./core.js";

const TYPES = [
  ["", "All activity"], ["plot.create", "Plot created"], ["plot.update", "Plot updated"], ["plot.sold", "Plot marked as sold"],
  ["plot.status", "Status changed"], ["plot.price", "Price changed"], ["plot.geometry", "Outline edited"], ["plot.delete", "Plot deleted"],
  ["enquiry.status", "Enquiry status changed"], ["enquiry.", "All enquiry activity"], ["settings.", "Website content"], ["category.", "Categories"],
  ["user.", "Admin users"], ["auth.", "Sign-ins and passwords"]
];

export async function render(view) {
  const f = { q: "", action: "" };
  let items = [], more = false;
  view.innerHTML = `<div class="page-head"><div><h1>Activity log</h1><p>Every change made in the admin panel, with the admin who made it and when.</p></div></div>
    <section class="card">
      <div class="toolbar">
        <label class="search"><span class="visually-hidden">Search activity</span>${icon("search")}<input class="input" type="search" id="q" placeholder="Search, e.g. plot 240" autocomplete="off"></label>
        <select class="select" id="action" aria-label="Type of activity">${TYPES.map(([k, l]) => `<option value="${k}">${esc(l)}</option>`).join("")}</select>
      </div>
      <div id="log">${loadingHtml()}</div>
      <div class="pager" id="more"></div>
    </section>`;

  async function load(append) {
    const params = new URLSearchParams();
    if (f.q) params.set("q", f.q);
    if (f.action) params.set("action", f.action);
    if (append && items.length) params.set("before", items[items.length - 1].id);
    try {
      const r = await api("GET", "/api/admin/activity?" + params);
      items = append ? items.concat(r.items) : r.items;
      more = r.items.length === 100;
      draw();
    } catch (e) {
      $("#log", view).innerHTML = errorHtml(e);
      $("[data-retry]", view).addEventListener("click", () => load(append));
    }
  }
  function draw() {
    $("#log", view).innerHTML = items.length ? items.map((a) => `<div class="log-item">
        <span class="pill no-dot">${esc(a.action)}</span>
        <div><div><b>${esc(a.summary)}</b></div><div class="who">${esc(a.admin_email)}</div></div>
        <div class="when" title="${esc(dateTime(a.at))}">${esc(dateTime(a.at))}<br>${esc(ago(a.at))}</div>
        ${a.details ? `<details><summary>Details</summary><pre>${esc(JSON.stringify(a.details, null, 2))}</pre></details>` : ""}
      </div>`).join("") : `<div class="empty">${icon("activity")}<h3>Nothing found</h3><p>No activity matches.</p></div>`;
    $("#more", view).innerHTML = more ? '<span></span><button class="btn btn-outline btn-sm" id="load-more">Load older activity</button>' : "";
    const b = $("#load-more", view);
    if (b) b.addEventListener("click", () => { b.disabled = true; load(true); });
  }
  $("#q", view).addEventListener("input", debounce((e) => { f.q = e.target.value.trim(); load(false); }, 300));
  $("#action", view).addEventListener("change", (e) => { f.action = e.target.value; load(false); });
  await load(false);
}
