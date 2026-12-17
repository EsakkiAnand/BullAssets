// Admin users (owner only): add admins, set roles, deactivate, reset passwords.
import { $, api, state, esc, dateTime, ago, icon, toast, toastError, confirmDialog, modal, drawer, setBusy, showFieldErrors, loadingHtml, errorHtml } from "./core.js";

export async function render(view) {
  let users = [], roles = {};
  view.innerHTML = `<div class="page-head"><div><h1>Admin users</h1><p>Who can sign in to this admin panel, and what each person can do.</p></div>
      <div class="page-actions"><button class="btn btn-primary" id="add">${icon("plus")}Add admin</button></div></div>
    <section class="card"><div class="table-wrap" id="list">${loadingHtml()}</div></section>
    <section class="card"><div class="card-head"><div><h2>Roles</h2></div></div><div class="card-body" id="roles"></div></section>`;

  async function load() {
    try {
      const r = await api("GET", "/api/admin/users");
      users = r.users; roles = r.roles;
      draw();
    } catch (e) {
      $("#list", view).innerHTML = errorHtml(e);
      $("[data-retry]", view).addEventListener("click", load);
    }
  }
  function draw() {
    $("#list", view).innerHTML = `<table class="table"><thead><tr><th>Name</th><th>E-mail</th><th>Role</th><th>Status</th><th>Last sign-in</th><th></th></tr></thead><tbody>
      ${users.map((u) => {
        const me = u.id === state.me.id;
        const locked = u.locked_until && u.locked_until > Date.now();
        return `<tr><td><b>${esc(u.name)}</b>${me ? ' <span class="pill no-dot">You</span>' : ""}</td><td>${esc(u.email)}</td>
          <td>${me ? esc(roles[u.role].label) : `<select class="select" data-role="${u.id}" aria-label="Role of ${esc(u.name)}">${Object.entries(roles).map(([k, r]) => `<option value="${k}" ${k === u.role ? "selected" : ""}>${esc(r.label)}</option>`).join("")}</select>`}</td>
          <td>${!u.active ? '<span class="pill st-hidden">Deactivated</span>' : locked ? '<span class="pill st-reserved">Locked</span>' : u.must_change ? '<span class="pill en-new">Awaiting first sign-in</span>' : '<span class="pill st-available">Active</span>'}</td>
          <td class="small" title="${esc(dateTime(u.last_login))}">${u.last_login ? esc(ago(u.last_login)) : '<span class="muted">Never</span>'}</td>
          <td class="actions">${me ? "" : `<button class="btn btn-ghost btn-sm" data-reset="${u.id}">${icon("key")}Reset password</button>
            <button class="btn btn-ghost btn-sm" data-active="${u.id}">${u.active ? "Deactivate" : "Activate"}</button>
            <button class="btn btn-ghost btn-icon btn-sm" data-del="${u.id}" aria-label="Remove ${esc(u.name)}">${icon("trash")}</button>`}</td></tr>`;
      }).join("")}</tbody></table>`;
    $("#roles", view).innerHTML = `<dl class="kv" style="grid-template-columns:auto 1fr">${Object.values(roles).map((r) => `<dt><b>${esc(r.label)}</b></dt><dd style="text-align:left;font-weight:400">${esc(r.desc)}</dd>`).join("")}</dl>`;
  }

  function showTemp(email, pw) {
    return modal({
      title: "Temporary password", iconName: "key",
      body: `<p>Give this password to <b>${esc(email)}</b> in person or by phone. They'll choose their own password when they first sign in at <b>${esc(location.origin)}/admin</b>.</p><p class="secret">${esc(pw)}</p><p class="small">It won't be shown again.</p>`,
      actions: [{ label: "Copy", cls: "btn-outline", value: () => { navigator.clipboard && navigator.clipboard.writeText(pw); toast("Copied."); } }, { label: "Done", cls: "btn-primary", autofocus: true }]
    });
  }

  $("#add", view).addEventListener("click", () => {
    const d = drawer({
      title: "Add admin",
      body: `<form id="user-form" novalidate>
        <label class="field"><span>Name <i>*</i></span><input name="name" maxlength="60" required><small class="err"></small></label>
        <label class="field"><span>E-mail <i>*</i></span><input name="email" type="email" maxlength="120" required><small class="err"></small></label>
        <div class="field" data-field="role"><span>Role</span><div class="radio-cards">${Object.entries(roles).map(([k, r]) => `<label class="radio-card"><input type="radio" name="role" value="${k}" ${k === "sales" ? "checked" : ""}><span><b>${esc(r.label)}</b><small>${esc(r.desc)}</small></span></label>`).join("")}</div><small class="err"></small></div>
      </form>`,
      foot: '<button class="btn btn-outline" type="button" data-cancel>Cancel</button><button class="btn btn-primary" type="submit" form="user-form">Add admin</button>'
    });
    $("[data-cancel]", d.el).addEventListener("click", d.close);
    const form = $("#user-form", d.el);
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const btn = $("button[type=submit]", d.el);
      setBusy(btn, true);
      try {
        const body = { name: form.name.value, email: form.email.value, role: form.role.value };
        const r = await api("POST", "/api/admin/users", body);
        d.close();
        await load();
        showTemp(body.email, r.tempPassword);
      } catch (err) { if (err.fields) showFieldErrors(form, err.fields); toastError(err); } finally { setBusy(btn, false); }
    });
  });

  view.addEventListener("change", async (e) => {
    const s = e.target.closest("[data-role]");
    if (!s) return;
    const u = users.find((x) => x.id === Number(s.dataset.role));
    if (!(await confirmDialog({ title: `Make ${u.name} ${roles[s.value].label}?`, message: `${esc(roles[s.value].desc)} They'll be signed out and must sign in again.`, confirmLabel: "Change role" }))) { s.value = u.role; return; }
    try { await api("PATCH", `/api/admin/users/${u.id}`, { role: s.value }); toast("Role changed."); await load(); } catch (err) { toastError(err); s.value = u.role; }
  });
  view.addEventListener("click", async (e) => {
    let b;
    try {
      if ((b = e.target.closest("[data-reset]"))) {
        const u = users.find((x) => x.id === Number(b.dataset.reset));
        if (!(await confirmDialog({ title: `Reset ${u.name}'s password?`, message: "They'll be signed out everywhere and must sign in with a temporary password, then choose a new one. This also unlocks a locked account.", confirmLabel: "Reset password" }))) return;
        const r = await api("PATCH", `/api/admin/users/${u.id}`, { resetPassword: true });
        await load();
        showTemp(u.email, r.tempPassword);
      } else if ((b = e.target.closest("[data-active]"))) {
        const u = users.find((x) => x.id === Number(b.dataset.active));
        if (u.active && !(await confirmDialog({ title: `Deactivate ${u.name}?`, message: "They'll be signed out and can't sign in until you activate them again.", confirmLabel: "Deactivate", danger: true }))) return;
        await api("PATCH", `/api/admin/users/${u.id}`, { active: !u.active });
        toast(u.active ? "Admin deactivated." : "Admin activated.");
        await load();
      } else if ((b = e.target.closest("[data-del]"))) {
        const u = users.find((x) => x.id === Number(b.dataset.del));
        if (!(await confirmDialog({ title: `Remove ${u.name}?`, message: "Their account is deleted. Their past changes stay in the activity log.", confirmLabel: "Remove admin", danger: true }))) return;
        await api("DELETE", `/api/admin/users/${u.id}`);
        toast("Admin removed.");
        await load();
      }
    } catch (err) { toastError(err); }
  });
  await load();
}
