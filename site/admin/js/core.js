// Shared admin-panel helpers: API calls, formatting, toasts, dialogs, drawers, uploads, live events.

export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));

export const state = { me: null, csrf: null, roles: {} };

/* ---------- API ---------- */

export class ApiError extends Error {
  constructor(message, status, body) {
    super(message);
    this.status = status;
    this.fields = (body && body.fields) || null;
    this.code = body && body.code;
  }
}

export async function api(method, url, body) {
  const headers = { Accept: "application/json" };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (method !== "GET" && state.csrf) headers["X-CSRF-Token"] = state.csrf;
  let r;
  try {
    r = await fetch(url, { method, headers, credentials: "same-origin", body: body !== undefined ? JSON.stringify(body) : undefined });
  } catch {
    throw new ApiError("Can't reach the server. Check your internet connection and try again.", 0);
  }
  const j = await r.json().catch(() => ({}));
  if (r.status === 401) {
    location.replace("/admin/login");
    throw new ApiError("Please sign in again.", 401, j);
  }
  if (!r.ok) throw new ApiError(j.error || `Request failed (${r.status}).`, r.status, j);
  return j;
}

export function can(perm) {
  const p = state.me ? state.me.perms : [];
  return p.includes(perm);
}

/* ---------- Formatting ---------- */

export function esc(s) {
  return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
const inrFmt = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 });
export const inr = (n) => (n == null || isNaN(n) ? "–" : inrFmt.format(n));
export function lakhs(n) {
  if (n == null || isNaN(n)) return "–";
  if (n >= 1e7) return "₹" + (n / 1e7).toFixed(2).replace(/\.?0+$/, "") + " Cr";
  return "₹" + (n / 1e5).toFixed(2).replace(/\.?0+$/, "") + " L";
}
export const num = (n) => (n == null || isNaN(n) ? "–" : Math.round(n).toLocaleString("en-IN"));
export function dateTime(ms) {
  if (!ms) return "–";
  return new Date(ms).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });
}
export function dateOnly(ms) {
  if (!ms) return "–";
  return new Date(ms).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}
export function ago(ms) {
  if (!ms) return "";
  const s = Math.round((Date.now() - ms) / 1000);
  if (s < 45) return "just now";
  if (s < 90) return "a minute ago";
  const m = Math.round(s / 60);
  if (m < 60) return m + " minutes ago";
  const h = Math.round(m / 60);
  if (h < 24) return h + (h === 1 ? " hour ago" : " hours ago");
  const d = Math.round(h / 24);
  if (d < 7) return d + (d === 1 ? " day ago" : " days ago");
  return dateOnly(ms);
}

export const STATUS = {
  available: { label: "Available", color: "#0aac23" },
  reserved: { label: "Reserved", color: "#f18a59" },
  sold: { label: "Sold", color: "#dc3c3d" },
  hidden: { label: "Hidden", color: "#9a9a9a" }
};
export const STATUS_ORDER = ["available", "reserved", "sold", "hidden"];
export const ENQ = {
  new: { label: "New" }, contacted: { label: "Contacted" }, negotiating: { label: "Negotiating" }, closed: { label: "Closed" }
};
export const statusPill = (s) => `<span class="pill st-${esc(s)}">${esc((STATUS[s] || {}).label || s)}</span>`;
export const enqPill = (s) => `<span class="pill en-${esc(s)}">${esc((ENQ[s] || {}).label || s)}</span>`;
export const plotLabel = (p) => [p.no].concat(p.also || []).join(" / ");

export const ICONS = {
  dashboard: "M3 13h8V3H3zM13 21h8V11h-8zM3 21h8v-6H3zM13 3v6h8V3z",
  plots: "M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z",
  map: "M9 4 3 6v14l6-2 6 2 6-2V4l-6 2zM9 4v14M15 6v14",
  pricing: "M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8zM7.5 7.5h.01",
  enquiries: "M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z",
  website: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18",
  activity: "M22 12h-4l-3 9L9 3l-3 9H2",
  users: "M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM23 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8",
  account: "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 0 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 0 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 0 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 0 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z",
  logout: "M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9",
  plus: "M12 5v14M5 12h14",
  search: "M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM21 21l-4.3-4.3",
  edit: "M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z",
  trash: "M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6",
  pin: "M12 22s7-6.2 7-12a7 7 0 0 0-14 0c0 5.8 7 12 7 12zM12 12.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5",
  check: "M20 6 9 17l-5-5",
  alert: "M12 9v4M12 17h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z",
  info: "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 16v-4M12 8h.01",
  x: "M18 6 6 18M6 6l12 12",
  external: "M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6M15 3h6v6M10 14 21 3",
  menu: "M3 12h18M3 6h18M3 18h18",
  phone: "M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8.1 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2z",
  mail: "M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM22 6l-10 7L2 6",
  whatsapp: "M21 11.5a8.4 8.4 0 0 1-12.5 7.4L3 21l2.1-5.4A8.4 8.4 0 1 1 21 11.5z",
  upload: "M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12",
  up: "M18 15l-6-6-6 6",
  down: "M6 9l6 6 6-6",
  outline: "M4 7 9 4l9 3 2 9-8 4-8-5z",
  image: "M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM8.5 10a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3zM21 15l-5-5L5 21",
  key: "M21 2l-2 2m-7.6 7.6a5.5 5.5 0 1 1-7.8 7.8 5.5 5.5 0 0 1 7.8-7.8zm0 0L15.5 7.5m0 0 3 3L22 7l-3-3m-3.5 3.5L19 4"
};
export const icon = (name, cls = "") => `<svg viewBox="0 0 24 24" class="${cls}" aria-hidden="true"><path d="${ICONS[name] || ""}"/></svg>`;

/* ---------- Toasts ---------- */

export function toast(message, kind = "ok", ms = 4200) {
  let box = $(".toasts");
  if (!box) {
    box = document.createElement("div");
    box.className = "toasts";
    box.setAttribute("role", "status");
    box.setAttribute("aria-live", "polite");
    document.body.appendChild(box);
  }
  const t = document.createElement("div");
  t.className = "toast is-" + kind;
  t.innerHTML = icon(kind === "error" ? "alert" : kind === "info" ? "info" : "check") + `<div>${esc(message)}</div><button class="x" aria-label="Dismiss">×</button>`;
  box.appendChild(t);
  const close = () => { t.classList.add("is-leaving"); setTimeout(() => t.remove(), 260); };
  t.querySelector(".x").addEventListener("click", close);
  setTimeout(close, kind === "error" ? ms * 1.6 : ms);
}
export function toastError(err) {
  toast(err && err.message ? err.message : "Something went wrong.", "error");
}

/* ---------- Dialogs ---------- */

export function modal({ title, body = "", iconName = "info", danger = false, actions = [] }) {
  return new Promise((resolve) => {
    const d = document.createElement("dialog");
    d.className = "modal";
    d.innerHTML = `<form method="dialog"><div class="modal-body"><div class="modal-icon${danger ? " is-danger" : ""}">${icon(iconName)}</div><h2>${esc(title)}</h2>${body}</div>
      <div class="modal-foot">${actions.map((a, i) => `<button class="btn ${a.cls || "btn-outline"}" value="${i}" ${a.cancel ? 'type="button" data-cancel' : ""} ${a.autofocus ? "autofocus" : ""}>${esc(a.label)}</button>`).join("")}</div></form>`;
    document.body.appendChild(d);
    let result = null;
    d.querySelector("form").addEventListener("submit", (e) => {
      const i = e.submitter ? Number(e.submitter.value) : -1;
      const a = actions[i];
      if (a && a.validate && !a.validate(d)) { e.preventDefault(); return; }
      result = a ? (a.value !== undefined ? (typeof a.value === "function" ? a.value(d) : a.value) : i) : null;
    });
    d.querySelectorAll("[data-cancel]").forEach((b) => b.addEventListener("click", () => d.close()));
    d.addEventListener("close", () => { d.remove(); resolve(result); });
    d.showModal();
  });
}

export function confirmDialog({ title, message, confirmLabel = "Confirm", danger = false }) {
  return modal({
    title, danger, iconName: danger ? "alert" : "info",
    body: `<p>${message}</p>`,
    actions: [{ label: "Cancel", value: false, cancel: true }, { label: confirmLabel, cls: danger ? "btn-danger" : "btn-primary", value: true, autofocus: true }]
  }).then((v) => v === true);
}

/** Ask for the sale price before marking a plot sold. Resolves to a number (rupees) or null if cancelled. */
export function askSalePrice(plotNo, listPrice) {
  return modal({
    title: `Mark Plot ${plotNo} as sold?`,
    iconName: "check",
    body: `<p>The plot will show as <b>Sold</b> on the website and the map at once, and buyers can no longer enquire about it.</p>
      <label class="field"><span>Sale price (₹)</span>
        <input name="price" type="text" inputmode="numeric" value="${listPrice != null ? listPrice : ""}" required>
        <small class="hint">Used for the revenue figures on the dashboard. Defaults to the listed price.</small>
        <small class="err" data-err></small></label>`,
    actions: [
      { label: "Cancel", value: null, cancel: true },
      {
        label: "Mark as sold", cls: "btn-danger", autofocus: true,
        validate: (d) => {
          const n = Number(String(d.querySelector("[name=price]").value).replace(/[,\s₹]/g, ""));
          const ok = Number.isFinite(n) && n >= 0 && n <= 1e10;
          d.querySelector("[data-err]").textContent = ok ? "" : "Enter the sale price in rupees.";
          return ok;
        },
        value: (d) => Math.round(Number(String(d.querySelector("[name=price]").value).replace(/[,\s₹]/g, "")))
      }
    ]
  });
}

/* ---------- Drawer (side panel) ---------- */

let openDrawerEl = null;
export function drawer({ title, body, foot = "", onClose }) {
  closeDrawer();
  const back = document.createElement("div");
  back.className = "drawer-backdrop";
  const el = document.createElement("aside");
  el.className = "drawer";
  el.setAttribute("role", "dialog");
  el.setAttribute("aria-modal", "true");
  el.setAttribute("aria-label", title);
  el.innerHTML = `<div class="drawer-head"><h2>${esc(title)}</h2><button class="btn btn-ghost btn-icon x" data-close aria-label="Close">${icon("x")}</button></div>
    <div class="drawer-body">${body}</div>${foot ? `<div class="drawer-foot">${foot}</div>` : ""}`;
  document.body.append(back, el);
  const prevFocus = document.activeElement;
  const close = () => {
    if (!el.isConnected) return;
    back.remove();
    el.remove();
    document.removeEventListener("keydown", onKey);
    openDrawerEl = null;
    if (onClose) onClose();
    if (prevFocus && prevFocus.focus) prevFocus.focus();
  };
  const onKey = (e) => { if (e.key === "Escape" && !document.querySelector("dialog[open]")) close(); };
  document.addEventListener("keydown", onKey);
  back.addEventListener("click", close);
  el.querySelector("[data-close]").addEventListener("click", close);
  openDrawerEl = { el, close };
  setTimeout(() => { const f = el.querySelector("input, select, textarea"); if (f) f.focus(); }, 60);
  return { el, close, body: el.querySelector(".drawer-body"), foot: el.querySelector(".drawer-foot") };
}
export function closeDrawer() { if (openDrawerEl) openDrawerEl.close(); }

/* ---------- Forms ---------- */

export function setBusy(btn, on, label = "Saving…") {
  if (!btn) return;
  if (on) {
    btn.dataset.html = btn.innerHTML;
    btn.disabled = true;
    btn.innerHTML = `<span class="spinner"></span> ${esc(label)}`;
  } else {
    btn.disabled = false;
    if (btn.dataset.html) btn.innerHTML = btn.dataset.html;
  }
}

/** Show server-side field errors next to the matching inputs (name="..."). */
export function showFieldErrors(root, fields) {
  $$(".field.has-error", root).forEach((f) => f.classList.remove("has-error"));
  $$(".field .err", root).forEach((e) => { e.textContent = ""; });
  if (!fields) return;
  let first = null;
  for (const [name, msg] of Object.entries(fields)) {
    const base = name.split(".")[0];
    const input = root.querySelector(`[name="${CSS.escape(name)}"]`) || root.querySelector(`[name="${CSS.escape(base)}"]`) || root.querySelector(`[data-field="${CSS.escape(base)}"]`);
    const field = input && input.closest(".field");
    if (!field) continue;
    field.classList.add("has-error");
    let e = field.querySelector(".err");
    if (!e) { e = document.createElement("small"); e.className = "err"; field.appendChild(e); }
    e.textContent = msg;
    if (!first) first = input;
  }
  if (first && first.focus) first.focus();
}

/* ---------- Images: resized in the browser before upload ---------- */

export function readImage(file, maxDim = 1920) {
  return new Promise((resolve, reject) => {
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) return reject(new Error(`${file.name}: use a JPEG, PNG or WebP image.`));
    if (file.size > 25 * 1024 * 1024) return reject(new Error(`${file.name} is larger than 25 MB.`));
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight));
      const w = Math.round(img.naturalWidth * k), h = Math.round(img.naturalHeight * k);
      const c = document.createElement("canvas");
      c.width = w; c.height = h;
      c.getContext("2d").drawImage(img, 0, 0, w, h);
      URL.revokeObjectURL(url);
      let data = c.toDataURL("image/webp", 0.84);
      if (!data.startsWith("data:image/webp")) data = c.toDataURL("image/jpeg", 0.86);
      resolve(data);
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error(`${file.name} couldn't be read as an image.`)); };
    img.src = url;
  });
}
export async function uploadImage(file, url = "/api/admin/uploads") {
  const dataUrl = await readImage(file);
  return api("POST", url, { dataUrl });
}

/* ---------- Shared plot data (refreshed by live events) ---------- */

let plotsPromise = null;
export function loadPlots(force) {
  if (!plotsPromise || force) {
    plotsPromise = api("GET", "/api/admin/plots").catch((e) => { plotsPromise = null; throw e; });
  }
  return plotsPromise;
}
export function invalidatePlots() { plotsPromise = null; }

/* ---------- Live updates (the panel polls the server for version numbers) ---------- */

export const bus = new EventTarget();
const POLL_MS = 8000;
/** Polls /api/admin/version and announces "plots", "site" and "enquiry" changes on the bus. */
export function connectEvents() {
  let known = null;
  let timer = null;
  const set = (on) => $$(".live-dot").forEach((d) => { d.classList.toggle("is-on", on); d.title = on ? "Live: changes by other admins appear automatically" : "Reconnecting…"; });
  const emit = (ev, detail) => bus.dispatchEvent(new CustomEvent(ev, { detail }));
  async function check() {
    clearTimeout(timer);
    try {
      const r = await fetch("/api/admin/version", { cache: "no-store", credentials: "same-origin" });
      if (r.status === 401) return location.replace("/admin/login");
      if (!r.ok) throw new Error(String(r.status));
      const v = await r.json();
      set(true);
      if (known) {
        if (v.plots !== known.plots) { invalidatePlots(); emit("plots", { v: v.plots, geometry: v.geom !== known.geom }); }
        if (v.site !== known.site) emit("site", { v: v.site });
        if (v.enquiry > known.enquiry) emit("enquiry", { id: v.enquiry });
      }
      known = v;
    } catch {
      set(false);
    }
    if (!document.hidden) timer = setTimeout(check, POLL_MS);
  }
  document.addEventListener("visibilitychange", () => { if (!document.hidden) check(); });
  check();
}

/** Debounce helper for search boxes. */
export function debounce(fn, ms = 200) {
  let t;
  return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}

export function loadingHtml(text = "Loading…") {
  return `<div class="loading"><span class="spinner"></span>${esc(text)}</div>`;
}
export function errorHtml(err, retry = true) {
  return `<div class="error-box">${icon("alert")}<div><b>Couldn't load this page.</b><br><span class="small">${esc(err && err.message)}</span></div>${retry ? '<button class="btn btn-outline btn-sm" data-retry>Try again</button>' : ""}</div>`;
}
