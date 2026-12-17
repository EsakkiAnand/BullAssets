// Sign-in page: sign in, then choose a new password when the account still has a temporary one.
const $ = (s, r = document) => r.querySelector(s);

let csrf = null;
let tempPassword = "";

async function post(url, body) {
  const headers = { "Content-Type": "application/json" };
  if (csrf) headers["X-CSRF-Token"] = csrf;
  const r = await fetch(url, { method: "POST", headers, credentials: "same-origin", body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error || "Something went wrong. Please try again."), { status: r.status, fields: j.fields });
  return j;
}
function showError(el, msg) { el.textContent = msg; el.hidden = !msg; }
function busy(btn, on, label) {
  btn.disabled = on;
  if (on) { btn.dataset.label = btn.textContent; btn.innerHTML = '<span class="spinner"></span> ' + label; }
  else btn.textContent = btn.dataset.label || btn.textContent;
}

document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-toggle-pw]");
  if (!b) return;
  const input = b.parentElement.querySelector("input");
  const show = input.type === "password";
  input.type = show ? "text" : "password";
  b.textContent = show ? "Hide" : "Show";
  b.setAttribute("aria-label", show ? "Hide password" : "Show password");
});

const login = $("#login-form");
login.addEventListener("submit", async (e) => {
  e.preventDefault();
  const err = $("#login-error");
  const email = login.email.value.trim();
  const password = login.password.value;
  if (!email || !password) return showError(err, "Enter your e-mail and password.");
  const btn = $("button[type=submit]", login);
  busy(btn, true, "Signing in…");
  showError(err, "");
  try {
    const r = await post("/api/admin/login", { email, password });
    csrf = r.csrf;
    if (r.admin.mustChange) {
      tempPassword = password;
      login.hidden = true;
      $("#change-form").hidden = false;
      $("#change-form").password.focus();
      return;
    }
    location.replace("/admin/");
  } catch (ex) {
    showError(err, ex.message);
    login.password.select();
  } finally {
    busy(btn, false);
  }
});

function strength(pw) {
  let s = 0;
  if (pw.length >= 10) s++;
  if (pw.length >= 14) s++;
  if (/[a-z]/.test(pw) && /[A-Z]/.test(pw)) s++;
  if (/\d/.test(pw)) s++;
  if (/[^a-zA-Z0-9]/.test(pw)) s++;
  return s;
}
const change = $("#change-form");
change.password.addEventListener("input", () => {
  const s = strength(change.password.value);
  const bar = $(".pw-meter i", change);
  bar.style.width = (s / 5) * 100 + "%";
  bar.style.background = s < 2 ? "var(--st-sold)" : s < 4 ? "var(--st-reserved)" : "var(--st-available)";
});
change.addEventListener("submit", async (e) => {
  e.preventDefault();
  const err = $("#change-error");
  const pw = change.password.value, pw2 = change.password2.value;
  if (pw.length < 10 || !/[a-zA-Z]/.test(pw) || !/\d/.test(pw)) return showError(err, "Use at least 10 characters, with letters and a number.");
  if (pw !== pw2) return showError(err, "The two passwords don't match.");
  const btn = $("button[type=submit]", change);
  busy(btn, true, "Saving…");
  showError(err, "");
  try {
    await post("/api/admin/password", { current: tempPassword, password: pw });
    location.replace("/admin/");
  } catch (ex) {
    showError(err, ex.message);
  } finally {
    busy(btn, false);
  }
});
