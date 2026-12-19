/**
 * Input validation. Every value from a request goes through one of these before it touches the
 * database. Each throws HttpError(400) naming the field, which the admin panel shows next to it.
 */
import { HttpError } from "./http.js";
import { BLOB_URL } from "./storage.js";

function fail(field, msg) {
  throw new HttpError(400, msg, { fields: { [field]: msg } });
}

export function text(v, field, { min = 0, max = 500, required = false, multiline = false } = {}) {
  if (v == null || v === "") {
    if (required || min > 0) fail(field, "This field is required.");
    return "";
  }
  if (typeof v !== "string" && typeof v !== "number") fail(field, "Must be text.");
  let s = String(v).replace(/\r\n?/g, "\n");
  // Strip control characters; keep newlines only in multi-line fields.
  s = s.replace(multiline ? /[\u0000-\u0009\u000b-\u001f\u007f]/g : /[\u0000-\u001f\u007f]/g, "").trim();
  if (s.length < min) fail(field, min > 0 && !s.length ? "This field is required." : `Use at least ${min} characters.`);
  if (s.length > max) fail(field, `Use at most ${max} characters.`);
  return s;
}

export function num(v, field, { min = -Infinity, max = Infinity, required = false, integer = false } = {}) {
  if (v == null || v === "") {
    if (required) fail(field, "This field is required.");
    return null;
  }
  const n = typeof v === "number" ? v : Number(String(v).replace(/[,\s₹]/g, ""));
  if (!Number.isFinite(n)) fail(field, "Must be a number.");
  if (integer && !Number.isInteger(n)) fail(field, "Must be a whole number.");
  if (n < min) fail(field, `Must be at least ${min.toLocaleString("en-IN")}.`);
  if (n > max) fail(field, `Must be at most ${max.toLocaleString("en-IN")}.`);
  return n;
}

export function oneOf(v, field, list, { required = true } = {}) {
  if ((v == null || v === "") && !required) return null;
  if (!list.includes(v)) fail(field, `Must be one of: ${list.join(", ")}.`);
  return v;
}

export function bool(v) {
  return v === true || v === 1 || v === "1" || v === "true";
}

export function email(v, field, { required = false } = {}) {
  const s = text(v, field, { max: 120, required });
  if (s && !/^[^\s@<>()",;]+@[^\s@<>()",;]+\.[a-z]{2,}$/i.test(s)) fail(field, "Enter a valid e-mail address.");
  return s.toLowerCase();
}

/** Indian mobile number -> "+91XXXXXXXXXX". */
export function mobile(v, field, { required = true } = {}) {
  const s = text(v, field, { max: 20, required });
  if (!s) return "";
  let d = s.replace(/\D/g, "");
  if (d.length === 12 && d.startsWith("91")) d = d.slice(2);
  if (d.length === 11 && d[0] === "0") d = d.slice(1);
  if (!/^[6-9]\d{9}$/.test(d)) fail(field, "Enter a valid 10-digit Indian mobile number.");
  return "+91" + d;
}

export function color(v, field) {
  const s = text(v, field, { max: 7, required: true });
  if (!/^#[0-9a-f]{6}$/i.test(s)) fail(field, "Use a colour like #1f9d55.");
  return s.toLowerCase();
}

/** A link: a site path (/..., #...) or an http(s) URL. Never javascript: or data:. */
export function link(v, field, { required = false } = {}) {
  const s = text(v, field, { max: 500, required });
  if (!s) return "";
  if (/^(#|\/(?!\/))/.test(s)) return s;
  try {
    const u = new URL(s);
    if (u.protocol === "https:" || u.protocol === "http:") return u.href;
  } catch { /* fall through */ }
  fail(field, "Use a link starting with https:// or a page path like /#plots.");
}

/** An image the admin uploaded: must be one of ours under /uploads/. */
export function uploadUrl(v, field) {
  const s = text(v, field, { max: 200, required: true });
  if (!/^\/uploads\/[a-z0-9-]+\.(webp|jpg|png)$/.test(s) && !BLOB_URL.test(s)) fail(field, "Choose an uploaded image.");
  return s;
}

export function list(v, field, { max = 50 } = {}) {
  if (v == null) return [];
  if (!Array.isArray(v)) fail(field, "Must be a list.");
  if (v.length > max) fail(field, `At most ${max} items.`);
  return v;
}

/** Plot outline in plan (PDF point) coordinates: 3 to 40 points inside the page. */
export function polygon(v, field, page) {
  const pts = list(v, field, { max: 40 });
  if (pts.length < 3) fail(field, "An outline needs at least 3 corners.");
  return pts.map((q) => {
    if (!Array.isArray(q) || q.length !== 2) fail(field, "Each corner must be [x, y].");
    const x = Number(q[0]), y = Number(q[1]);
    if (!Number.isFinite(x) || !Number.isFinite(y) || x < 0 || y < 0 || x > page[0] || y > page[1]) fail(field, "A corner is outside the plan.");
    return [Math.round(x * 10) / 10, Math.round(y * 10) / 10];
  });
}

export const FACINGS = ["North", "South", "East", "West", "North-East", "North-West", "South-East", "South-West"];
