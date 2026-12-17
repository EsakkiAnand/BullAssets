// Enquiries: everything sent from the website's forms, with status, internal notes and spam deletion.
import { $, $$, api, can, esc, num, dateTime, ago, ENQ, enqPill, statusPill, icon, toast, toastError, confirmDialog, drawer, setBusy, bus, debounce, loadingHtml, errorHtml } from "./core.js";

const ORDER = ["new", "contacted", "negotiating", "closed"];

export async function render(view, { params, query }) {
  const f = { status: "", q: "", plot: query.get("plot") || "", selected: new Set() };
  let list = [];
  view.innerHTML = `
    <div class="page-head"><div><h1>Enquiries</h1><p>Site visit requests and plot enquiries sent from the website.</p></div></div>
    <section class="card">
      <div class="tabs" id="tabs" role="tablist" aria-label="Filter by status"></div>
      <div class="toolbar">
        <label class="search"><span class="visually-hidden">Search enquiries</span>${icon("search")}<input class="input" type="search" id="q" placeholder="Search name, phone, e-mail, plot" autocomplete="off"></label>
        <span id="plot-filter"></span>
        <span class="count" id="count"></span>
      </div>
      <div class="bulkbar" id="bulk" hidden></div>
      <div class="table-wrap" id="table">${loadingHtml("Loading enquiries…")}</div>
    </section>`;

  async function load() {
    try {
      list = (await api("GET", "/api/admin/enquiries")).enquiries;
      draw();
      if (params[0]) { const id = Number(params[0]); params.length = 0; openEnquiry(id); }
    } catch (e) {
      $("#table", view).innerHTML = errorHtml(e);
      $("[data-retry]", view).addEventListener("click", load);
    }
  }

  function filtered() {
    const q = f.q.trim().toLowerCase();
    const qd = q.replace(/\D/g, "");
    return list.filter((e) => {
      if (f.status && e.status !== f.status) return false;
      if (f.plot && String(e.plot_no) !== f.plot) return false;
      if (!q) return true;
      return (e.name + " " + e.email + " " + e.plot_label + " " + e.interest + " " + e.message).toLowerCase().includes(q) || (qd.length >= 3 && e.phone.replace(/\D/g, "").includes(qd));
    });
  }

  function draw() {
    const counts = { "": list.length };
    ORDER.forEach((s) => { counts[s] = list.filter((e) => e.status === s).length; });
    $("#tabs", view).innerHTML = [["", "All"]].concat(ORDER.map((s) => [s, ENQ[s].label])).map(([k, l]) =>
      `<button class="tab${f.status === k ? " is-active" : ""}" role="tab" aria-selected="${f.status === k}" data-tab="${k}">${l}<span class="n">${num(counts[k])}</span></button>`).join("");
    $("#plot-filter", view).innerHTML = f.plot ? `<span class="chip">Plot ${esc(f.plot)}<button type="button" data-clear-plot aria-label="Show all plots">×</button></span>` : "";
    const rows = filtered();
    $("#count", view).textContent = `${num(rows.length)} ${rows.length === 1 ? "enquiry" : "enquiries"}`;
    const canWrite = can("enquiries.write"), canDel = can("enquiries.delete");
    if (!rows.length) {
      $("#table", view).innerHTML = list.length
        ? `<div class="empty">${icon("search")}<h3>No enquiries match</h3><p>Try another search or status.</p></div>`
        : `<div class="empty">${icon("enquiries")}<h3>No enquiries yet</h3><p>When a visitor sends the enquiry or site visit form on the website, it appears here straight away.</p></div>`;
    } else {
      $("#table", view).innerHTML = `<table class="table"><thead><tr>
        ${canDel ? '<th class="col-check"><input type="checkbox" class="check" id="check-all" aria-label="Select all"></th>' : ""}
        <th>Received</th><th>Name</th><th>Phone</th><th>Interested in</th><th>Type</th><th>Status</th><th class="right">Notes</th><th></th></tr></thead><tbody>
        ${rows.map((e) => `<tr class="${f.selected.has(e.id) ? "is-selected" : ""}">
          ${canDel ? `<td class="col-check"><input type="checkbox" class="check" data-sel="${e.id}" ${f.selected.has(e.id) ? "checked" : ""} aria-label="Select enquiry from ${esc(e.name)}"></td>` : ""}
          <td class="nowrap small" title="${esc(dateTime(e.created_at))}">${esc(ago(e.created_at))}</td>
          <td><a href="#/enquiries/${e.id}" data-open="${e.id}"><b>${esc(e.name)}</b></a>${e.email ? `<br><span class="small muted">${esc(e.email)}</span>` : ""}</td>
          <td class="nowrap"><a href="tel:${esc(e.phone)}">${esc(e.phone)}</a></td>
          <td class="small">${e.plot_no ? `<b>Plot ${esc(e.plot_label || e.plot_no)}</b> ${e.plot_status ? statusPill(e.plot_status) : ""}<br>` : ""}<span class="muted">${esc(e.interest || "Not sure yet")}</span></td>
          <td class="small nowrap">${e.kind === "enquiry" ? "Plot enquiry" : "Site visit"}${e.visit_date ? `<br><span class="muted">Visit ${esc(e.visit_date)}</span>` : ""}</td>
          <td>${canWrite ? `<select class="status-select en-${e.status}" data-status-of="${e.id}" aria-label="Status">${ORDER.map((s) => `<option value="${s}" ${s === e.status ? "selected" : ""}>${ENQ[s].label}</option>`).join("")}</select>` : enqPill(e.status)}</td>
          <td class="right num">${e.notes || '<span class="muted">0</span>'}</td>
          <td class="actions"><button class="btn btn-ghost btn-sm" data-open="${e.id}">Open</button>${canDel ? `<button class="btn btn-ghost btn-icon btn-sm" data-delete="${e.id}" aria-label="Delete enquiry">${icon("trash")}</button>` : ""}</td>
        </tr>`).join("")}</tbody></table>`;
    }
    const bar = $("#bulk", view);
    bar.hidden = !f.selected.size;
    bar.innerHTML = f.selected.size ? `<span>${num(f.selected.size)} selected</span><button class="btn btn-outline btn-sm" data-bulk-delete>${icon("trash")}Delete as spam</button><button class="btn btn-ghost btn-sm" data-clear-sel style="color:#fff;margin-left:auto">Clear selection</button>` : "";
  }

  async function setStatus(id, status) {
    await api("PATCH", `/api/admin/enquiries/${id}`, { status });
    const e = list.find((x) => x.id === id);
    if (e) e.status = status;
    toast(`Enquiry moved to ${ENQ[status].label}.`);
    bus.dispatchEvent(new CustomEvent("enquiries-changed"));
  }

  async function remove(ids) {
    const one = ids.length === 1;
    const e = one ? list.find((x) => x.id === ids[0]) : null;
    if (!(await confirmDialog({ title: one ? `Delete the enquiry from ${e.name}?` : `Delete ${ids.length} enquiries?`, message: "Use this for spam and test entries. Deleted enquiries and their notes can't be recovered.", confirmLabel: "Delete", danger: true }))) return false;
    if (one) await api("DELETE", `/api/admin/enquiries/${ids[0]}`);
    else await api("POST", "/api/admin/enquiries/bulk-delete", { ids });
    list = list.filter((x) => !ids.includes(x.id));
    ids.forEach((i) => f.selected.delete(i));
    toast(one ? "Enquiry deleted." : `${ids.length} enquiries deleted.`);
    bus.dispatchEvent(new CustomEvent("enquiries-changed"));
    draw();
    return true;
  }

  /* ----- Detail drawer: contact, status, notes ----- */
  async function openEnquiry(id) {
    const d = drawer({ title: "Enquiry", body: loadingHtml() });
    let r;
    try { r = await api("GET", `/api/admin/enquiries/${id}`); } catch (e) { d.body.innerHTML = errorHtml(e, false); return; }
    const draw2 = () => {
      const e = r.enquiry;
      const wa = "https://wa.me/" + e.phone.replace(/\D/g, "") + "?text=" + encodeURIComponent(`Hello ${e.name}, this is The Bull Assets about your enquiry for Nellai Emirates${e.plot_no ? ", Plot No. " + e.plot_no : ""}.`);
      d.body.innerHTML = `
        <div class="section-card"><h3>${esc(e.name)} ${enqPill(e.status)}</h3>
          <div class="contact-actions">
            <a class="btn btn-primary btn-sm" href="tel:${esc(e.phone)}">${icon("phone")}Call ${esc(e.phone)}</a>
            <a class="btn btn-outline btn-sm" href="${esc(wa)}" target="_blank" rel="noopener">${icon("whatsapp")}WhatsApp</a>
            ${e.email ? `<a class="btn btn-outline btn-sm" href="mailto:${esc(e.email)}">${icon("mail")}E-mail</a>` : ""}
          </div>
          <dl class="kv">
            <dt>Received</dt><dd>${esc(dateTime(e.created_at))}</dd>
            <dt>Type</dt><dd>${e.kind === "enquiry" ? "Plot enquiry" : "Site visit request"}</dd>
            <dt>Phone</dt><dd>${esc(e.phone)}</dd>
            <dt>E-mail</dt><dd>${esc(e.email || "–")}</dd>
            <dt>Plot</dt><dd>${e.plot_no ? `<a href="#/plots/${e.plot_no}">Plot ${esc(e.plot_label || e.plot_no)}</a>` : "–"}</dd>
            <dt>Interested in</dt><dd>${esc(e.interest || "Not sure yet")}</dd>
            ${e.visit_date ? `<dt>Visit date</dt><dd>${esc(e.visit_date)}</dd>` : ""}
            <dt>Best time to call</dt><dd>${esc(e.call_time || "Any time")}</dd>
          </dl>
          ${e.message ? `<p class="field-label">Message</p><p style="white-space:pre-wrap">${esc(e.message)}</p>` : ""}
        </div>
        <div class="section-card"><h3>Status</h3>
          <div class="status-buttons" style="grid-template-columns:repeat(4,1fr)">${ORDER.map((s) => `<button type="button" data-set="${s}" aria-pressed="${e.status === s}" class="${e.status === s ? "b-reserved" : ""}" ${can("enquiries.write") ? "" : "disabled"}>${ENQ[s].label}</button>`).join("")}</div>
        </div>
        <div class="section-card"><h3>Internal notes</h3>
          <p class="small muted">Only admins see these.</p>
          <div class="notes">${r.notes.length ? r.notes.map((n) => `<div class="note"><div class="meta">${esc(n.admin_name)} · ${esc(dateTime(n.created_at))}</div><p>${esc(n.text)}</p></div>`).join("") : '<p class="muted small">No notes yet.</p>'}</div>
          ${can("enquiries.write") ? `<form id="note-form" novalidate><label class="field"><span class="visually-hidden">New note</span><textarea name="text" rows="3" maxlength="2000" placeholder="e.g. Called, visiting on Saturday with family"></textarea><small class="err"></small></label>
            <div class="save-row" style="padding-top:0"><button class="btn btn-primary btn-sm" type="submit">Add note</button></div></form>` : ""}
        </div>
        ${can("enquiries.delete") ? `<button class="btn btn-danger-outline btn-sm" data-del-one>${icon("trash")}Delete this enquiry</button>` : ""}`;
    };
    draw2();
    d.body.addEventListener("click", async (ev) => {
      const s = ev.target.closest("[data-set]");
      if (s && s.dataset.set !== r.enquiry.status) {
        try { await setStatus(id, s.dataset.set); r.enquiry.status = s.dataset.set; draw2(); draw(); } catch (err) { toastError(err); }
        return;
      }
      if (ev.target.closest("[data-del-one]")) { try { if (await remove([id])) d.close(); } catch (err) { toastError(err); } }
    });
    d.body.addEventListener("submit", async (ev) => {
      ev.preventDefault();
      const form = ev.target;
      const text = form.text.value.trim();
      if (!text) return;
      const btn = $("button[type=submit]", form);
      setBusy(btn, true);
      try {
        await api("POST", `/api/admin/enquiries/${id}/notes`, { text });
        r = await api("GET", `/api/admin/enquiries/${id}`);
        const e = list.find((x) => x.id === id);
        if (e) e.notes = r.notes.length;
        draw2();
        draw();
        toast("Note added.");
      } catch (err) { toastError(err); setBusy(btn, false); }
    });
  }

  view.addEventListener("click", async (e) => {
    let b;
    if ((b = e.target.closest("[data-tab]"))) { f.status = b.dataset.tab; draw(); return; }
    if ((b = e.target.closest("[data-open]"))) { e.preventDefault(); openEnquiry(Number(b.dataset.open)); return; }
    if ((b = e.target.closest("[data-delete]"))) { try { await remove([Number(b.dataset.delete)]); } catch (err) { toastError(err); } return; }
    if (e.target.closest("[data-bulk-delete]")) { try { await remove([...f.selected]); } catch (err) { toastError(err); } return; }
    if (e.target.closest("[data-clear-sel]")) { f.selected.clear(); draw(); return; }
    if (e.target.closest("[data-clear-plot]")) { f.plot = ""; history.replaceState(null, "", "#/enquiries"); draw(); }
  });
  view.addEventListener("change", async (e) => {
    const t = e.target;
    if (t.matches("[data-sel]")) { t.checked ? f.selected.add(Number(t.dataset.sel)) : f.selected.delete(Number(t.dataset.sel)); draw(); return; }
    if (t.id === "check-all") { filtered().forEach((x) => (t.checked ? f.selected.add(x.id) : f.selected.delete(x.id))); draw(); return; }
    if (t.matches("[data-status-of]")) {
      const id = Number(t.dataset.statusOf);
      t.disabled = true;
      try { await setStatus(id, t.value); draw(); } catch (err) { toastError(err); draw(); }
    }
  });
  $("#q", view).addEventListener("input", debounce((e) => { f.q = e.target.value; draw(); }, 150));

  const onNew = () => load();
  bus.addEventListener("enquiry", onNew);
  await load();
  return () => bus.removeEventListener("enquiry", onNew);
}
