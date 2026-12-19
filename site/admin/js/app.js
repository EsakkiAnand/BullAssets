// Admin panel: start-up, navigation, routing and the account page.
import { $, $$, api, state, can, esc, icon, toast, toastError, connectEvents, bus, setBusy, showFieldErrors, confirmDialog, closeDrawer } from "./core.js";

const ROUTES = [
  { path: "dashboard", label: "Dashboard", icon: "dashboard", perm: "dashboard", group: "Overview", load: () => import("./dashboard.js") },
  { path: "plots", label: "Plots", icon: "plots", perm: "plots.read", group: "Inventory", load: () => import("./plots.js") },
  { path: "map", label: "Site map", icon: "map", perm: "plots.read", group: "Inventory", load: () => import("./map.js") },
  { path: "pricing", label: "Pricing", icon: "pricing", perm: "prices.write", group: "Inventory", load: () => import("./pricing.js") },
  { path: "enquiries", label: "Enquiries", icon: "enquiries", perm: "enquiries.read", group: "Sales", load: () => import("./enquiries.js") },
  { path: "website", label: "Website content", icon: "website", perm: "content.write", group: "Website", load: () => import("./content.js") },
  { path: "places", label: "Nearby places", icon: "pin", perm: "plots.read", group: "Website", load: () => import("./places.js") },
  { path: "activity", label: "Activity log", icon: "activity", perm: "activity.read", group: "Admin", load: () => import("./activity.js") },
  { path: "users", label: "Admin users", icon: "users", perm: "users.manage", group: "Admin", load: () => import("./users.js") },
  { path: "account", label: "My account", icon: "account", perm: null, group: "Admin", hidden: true, load: () => Promise.resolve({ render: renderAccount }) }
];

let cleanup = null;
let newEnquiries = 0;

async function start() {
  try {
    const me = await api("GET", "/api/admin/me");
    state.me = me.admin;
    state.csrf = me.csrf;
    state.roles = me.roles;
  } catch (e) {
    if (e.status !== 401) $("#view").innerHTML = `<div class="error-box">${esc(e.message)}</div>`;
    return;
  }
  renderChrome();
  if (state.me.mustChange) { renderForcedPassword(); return; }
  connectEvents();
  window.addEventListener("hashchange", route);
  route();
  refreshBadge();
  bus.addEventListener("enquiry", () => {
    toast("New enquiry received from the website.", "info");
    refreshBadge();
  });
}

function renderChrome() {
  const me = state.me;
  const role = (state.roles[me.role] || {}).label || me.role;
  $("#me").innerHTML = `<span class="avatar">${esc(initials(me.name))}</span><div><b title="${esc(me.email)}">${esc(me.name)}</b><small>${esc(role)}</small></div>`;
  const groups = [];
  ROUTES.filter((r) => !r.hidden && (!r.perm || can(r.perm))).forEach((r) => {
    let g = groups.find((x) => x.name === r.group);
    if (!g) groups.push((g = { name: r.group, items: [] }));
    g.items.push(r);
  });
  groups.push({ name: "", items: [ROUTES.find((r) => r.path === "account")] });
  $("#nav").innerHTML = groups.map((g) => `<div class="nav-group">${g.name ? `<div class="nav-group-label">${esc(g.name)}</div>` : ""}${g.items.map((r) =>
    `<a class="nav-link" href="#/${r.path}" data-path="${r.path}">${icon(r.icon)}<span>${esc(r.label)}</span>${r.path === "enquiries" ? '<span class="nav-badge" id="enq-badge" hidden></span>' : ""}</a>`).join("")}</div>`).join("");

  $("#logout").addEventListener("click", async () => {
    try { await api("POST", "/api/admin/logout"); } catch { /* signed out anyway */ }
    location.replace("/admin/login");
  });
  const app = $("#app"), tgl = $("#menu-toggle");
  tgl.addEventListener("click", () => {
    const open = !app.classList.contains("nav-open");
    app.classList.toggle("nav-open", open);
    tgl.setAttribute("aria-expanded", String(open));
  });
  app.addEventListener("click", (e) => {
    if (app.classList.contains("nav-open") && (e.target.closest(".nav-link") || e.target === app)) app.classList.remove("nav-open");
  });
}

function initials(name) {
  return String(name || "?").split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join("");
}

async function refreshBadge() {
  if (!can("enquiries.read")) return;
  try {
    const r = await api("GET", "/api/admin/enquiries");
    newEnquiries = r.enquiries.filter((e) => e.status === "new").length;
    const b = $("#enq-badge");
    if (b) { b.hidden = !newEnquiries; b.textContent = newEnquiries; }
  } catch { /* the badge is optional */ }
}
bus.addEventListener("enquiries-changed", refreshBadge);

async function route() {
  const hash = location.hash.replace(/^#\/?/, "") || "";
  const [path, ...rest] = hash.split("/");
  const query = new URLSearchParams((location.hash.split("?")[1]) || "");
  let r = ROUTES.find((x) => x.path === path.split("?")[0]);
  if (!r || (r.perm && !can(r.perm))) {
    const first = ROUTES.find((x) => !x.hidden && (!x.perm || can(x.perm)));
    location.replace("#/" + first.path);
    return;
  }
  if (cleanup) { try { cleanup(); } catch { /* ignore */ } cleanup = null; }
  closeDrawer();
  $$(".nav-link").forEach((a) => a.classList.toggle("is-active", a.dataset.path === r.path));
  $$(".nav-link").forEach((a) => (a.dataset.path === r.path ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current")));
  $("#crumb").textContent = r.label;
  document.title = r.label + " | The Bull Assets admin";
  // A fresh element per page, so listeners a page put on it never outlive the page.
  const old = $("#view");
  const view = old.cloneNode(false);
  old.replaceWith(view);
  view.innerHTML = '<div class="loading"><span class="spinner"></span>Loading…</div>';
  try {
    const mod = await r.load();
    const out = await mod.render(view, { params: rest.map((x) => x.split("?")[0]).filter(Boolean), query });
    if (typeof out === "function") cleanup = out;
  } catch (e) {
    view.innerHTML = `<div class="error-box">${icon("alert")}<div><b>Couldn't open this page.</b><br><span class="small">${esc(e.message)}</span></div><button class="btn btn-outline btn-sm" id="retry">Try again</button></div>`;
    $("#retry").addEventListener("click", route);
  }
  if (view.isConnected) view.focus({ preventScroll: true });
}

/* ---------- Account: change password ---------- */

function passwordForm(forced) {
  return `<form class="card card-body" id="pw-form" novalidate style="max-width:520px">
    ${forced ? '<div class="notice">You signed in with a temporary password. Choose your own password to continue.</div>' : ""}
    <label class="field"><span>Current password</span><input name="current" type="password" autocomplete="current-password" required><small class="err"></small></label>
    <label class="field"><span>New password</span><input name="password" type="password" autocomplete="new-password" required minlength="10"><small class="hint">At least 10 characters, with letters and a number.</small><small class="err"></small></label>
    <label class="field"><span>Repeat new password</span><input name="password2" type="password" autocomplete="new-password" required><small class="err"></small></label>
    <div class="save-row"><button class="btn btn-primary" type="submit">Change password</button></div>
  </form>`;
}
function bindPasswordForm(root, after) {
  const f = $("#pw-form", root);
  f.addEventListener("submit", async (e) => {
    e.preventDefault();
    const pw = f.password.value;
    if (pw !== f.password2.value) return showFieldErrors(f, { password2: "The two passwords don't match." });
    if (pw.length < 10 || !/[a-zA-Z]/.test(pw) || !/\d/.test(pw)) return showFieldErrors(f, { password: "Use at least 10 characters, with letters and a number." });
    const btn = $("button[type=submit]", f);
    setBusy(btn, true);
    try {
      await api("POST", "/api/admin/password", { current: f.current.value, password: pw });
      showFieldErrors(f, null);
      f.reset();
      toast("Password changed. Other devices have been signed out.");
      after && after();
    } catch (err) {
      if (err.fields) showFieldErrors(f, err.fields); else toastError(err);
    } finally {
      setBusy(btn, false);
    }
  });
}
function renderAccount(view) {
  const me = state.me;
  const role = state.roles[me.role] || {};
  view.innerHTML = `<div class="page-head"><div><h1>My account</h1><p>${esc(me.email)} · ${esc(role.label || me.role)}</p></div></div>
    <div class="notice is-info" style="max-width:520px">${esc(role.desc || "")}</div>${passwordForm(false)}`;
  bindPasswordForm(view);
}
function renderForcedPassword() {
  $("#nav").innerHTML = "";
  $("#crumb").textContent = "Set your password";
  const view = $("#view");
  view.innerHTML = `<div class="page-head"><div><h1>Welcome, ${esc(state.me.name)}</h1><p>One more step before you start.</p></div></div>${passwordForm(true)}`;
  bindPasswordForm(view, () => location.reload());
}

// Warn before leaving with unsaved form changes (views set data-dirty on their forms).
window.addEventListener("beforeunload", (e) => {
  if ($("form[data-dirty='1']")) { e.preventDefault(); e.returnValue = ""; }
});
export { confirmDialog };

start();
