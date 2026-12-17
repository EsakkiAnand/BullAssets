// Website content: everything the public site shows that isn't plot data.
import { $, $$, api, can, esc, icon, toast, toastError, setBusy, showFieldErrors, uploadImage, confirmDialog, loadPlots, loadingHtml, errorHtml, lakhs, statusPill } from "./core.js";

const SECTIONS = [
  ["contact", "Contact information"],
  ["announcement", "Announcement"],
  ["hero", "Homepage banner"],
  ["project", "Project description"],
  ["amenities", "Amenities & facilities"],
  ["location", "Location details"],
  ["gallery", "Gallery"],
  ["featuredPlots", "Featured plots"],
  ["categories", "Plot categories"],
  ["emi", "EMI calculator"],
  ["seo", "Search engines"]
];

export async function render(view, { params }) {
  let site, icons, plotsData;
  let current = params[0] && SECTIONS.some(([k]) => k === params[0]) ? params[0] : "contact";
  view.innerHTML = loadingHtml("Loading website content…");
  try {
    const [s, p] = await Promise.all([api("GET", "/api/admin/settings"), loadPlots()]);
    site = s.site; icons = s.icons; plotsData = p;
  } catch (e) {
    view.innerHTML = errorHtml(e, false);
    return;
  }

  view.innerHTML = `<div class="page-head"><div><h1>Website content</h1><p>What visitors see on the public website. Saved changes appear on the site within seconds, without reloading.</p></div>
      <div class="page-actions"><a class="btn btn-outline" href="/" target="_blank" rel="noopener">${icon("external")}View website</a></div></div>
    <div class="content-layout">
      <nav class="subnav" aria-label="Sections">${SECTIONS.map(([k, l]) => `<a href="#/website/${k}" data-sec="${k}">${esc(l)}</a>`).join("")}</nav>
      <div id="sec"></div>
    </div>`;

  function show(key) {
    current = key;
    $$("[data-sec]", view).forEach((a) => a.classList.toggle("is-active", a.dataset.sec === key));
    const box = $("#sec", view);
    box.innerHTML = `<form class="card" id="sec-form" novalidate><div class="card-head"><div><h2>${esc(SECTIONS.find(([k]) => k === key)[1])}</h2><p>${esc(HELP[key] || "")}</p></div></div><div class="card-body">${FORMS[key]()}</div></form>`;
    const form = $("#sec-form", view);
    if (BIND[key]) BIND[key](form);
    form.addEventListener("input", () => { form.dataset.dirty = "1"; });
    form.addEventListener("submit", (e) => { e.preventDefault(); save(key, form); });
  }

  async function save(key, form) {
    const btn = $("button[type=submit]", form);
    setBusy(btn, true);
    try {
      if (key === "categories") {
        for (const c of plotsData.categories) {
          const row = $(`[data-cat="${c.id}"]`, form);
          const body = { name: $("[name=name]", row).value, color: $("[name=color]", row).value, blurb: $("[name=blurb]", row).value };
          if (body.name !== c.name || body.color !== c.color || body.blurb !== c.blurb) {
            await api("PATCH", `/api/admin/categories/${c.id}`, body);
            Object.assign(c, body);
          }
        }
      } else {
        const r = await api("PUT", `/api/admin/settings/${key}`, COLLECT[key](form));
        site = r.site;
      }
      delete form.dataset.dirty;
      showFieldErrors(form, null);
      toast("Saved. The website is updated.");
      show(key);
    } catch (err) {
      if (err.fields) showFieldErrors(form, err.fields);
      toastError(err);
    } finally {
      setBusy(btn, false);
    }
  }

  const val = (form, n) => form.elements[n] ? form.elements[n].value : "";
  const saveRow = (label = "Save changes") => `<div class="save-row"><span class="status"></span><button class="btn btn-primary" type="submit" ${can("content.write") ? "" : "disabled"}>${label}</button></div>`;
  const field = (name, label, value, opts = {}) => `<label class="field"><span>${esc(label)}${opts.req ? " <i>*</i>" : ""}</span>
    ${opts.area ? `<textarea name="${name}" rows="${opts.rows || 3}" maxlength="${opts.max || 400}">${esc(value)}</textarea>` : `<input name="${name}" value="${esc(value)}" maxlength="${opts.max || 200}" ${opts.type ? `type="${opts.type}"` : ""} ${opts.mode ? `inputmode="${opts.mode}"` : ""} placeholder="${esc(opts.ph || "")}">`}
    ${opts.hint ? `<small class="hint">${opts.hint}</small>` : ""}<small class="err"></small></label>`;

  const HELP = {
    contact: "Shown in the header, footer, contact section and on every call and WhatsApp button.",
    announcement: "A short highlighted message at the top of the homepage banner, for offers or news.",
    hero: "The first thing visitors see. Add photos to show them behind the headline.",
    project: "The introduction to the highlights section and the line in the footer.",
    amenities: "The cards in the highlights section. Change the order with the arrows.",
    location: "The location section and the map pin used for directions.",
    gallery: "Photos of the site. The gallery section and its menu link appear when there is at least one photo.",
    featuredPlots: "Plots promoted in the Plots & prices section, with their photo, size, price and live status.",
    categories: "The name, colour and description of each plot category. Prices are on the Pricing page.",
    emi: "Starting values for the EMI estimator.",
    seo: "The description search engines and link previews show for the website."
  };

  const FORMS = {
    contact: () => {
      const c = site.contact;
      return `<div class="grid-2">${field("phone", "Sales phone number", c.phone, { req: true, mode: "tel", hint: "10-digit mobile, e.g. 63855 43849" })}${field("phoneDisplay", "Phone as shown on the site", c.phoneDisplay, { ph: "+91 63855 43849" })}
        ${field("whatsapp", "WhatsApp number", c.whatsapp, { req: true, mode: "tel", hint: "Enquiries and WhatsApp buttons go to this number." })}${field("email", "E-mail", c.email, { req: true, type: "email" })}</div>
        ${field("officeAddress", "Sales office address", c.officeAddress, { req: true, max: 200 })}${field("hours", "Office hours", c.hours, { max: 80 })}${saveRow()}`;
    },
    announcement: () => {
      const a = site.announcement;
      return `<label class="check" style="margin-bottom:1rem"><input type="checkbox" name="enabled" ${a.enabled ? "checked" : ""}> Show the announcement on the homepage</label>
        ${field("text", "Message", a.text, { max: 160, ph: "e.g. Booking open for Phase 2 corner plots" })}${field("link", "Link (optional)", a.link, { max: 500, ph: "#master-plan or https://…", hint: "Where the announcement goes when tapped." })}${saveRow()}`;
    },
    hero: () => {
      const h = site.hero;
      return `${field("eyebrow", "Small heading", h.eyebrow, { max: 80 })}${field("title", "Headline", h.title, { req: true, max: 120, hint: "Put *stars* around a word to show it in the gold accent, e.g. Your own plot in *Narasinganallur*." })}
        ${field("lead", "Introduction", h.lead, { area: true, max: 400 })}
        <p class="field-label">Banner photos</p><p class="small muted">Shown behind the headline, fading from one to the next. Leave empty to show the master plan.</p>
        ${imageList("images", h.images.map((u) => ({ url: u })), false)}
        <p class="field-label">Headline figures</p><p class="small muted">"Plots from" (the lowest live price) and "Plot types" are worked out automatically. Add up to three more.</p>
        <div class="repeat" id="stats">${h.stats.map(statRow).join("")}</div>
        <button type="button" class="btn btn-outline btn-sm" data-add-stat style="margin-bottom:1rem">${icon("plus")}Add figure</button>${saveRow()}`;
    },
    project: () => {
      const p = site.project;
      return `${field("eyebrow", "Small heading", p.eyebrow, { max: 60 })}${field("heading", "Heading", p.heading, { req: true, max: 120 })}${field("intro", "Introduction", p.intro, { area: true, max: 400 })}${field("about", "Footer description", p.about, { area: true, max: 300, rows: 2 })}${saveRow()}`;
    },
    amenities: () => `<div class="repeat" id="amen">${site.amenities.map(amenRow).join("")}</div>
      <button type="button" class="btn btn-outline btn-sm" data-add-amen style="margin-bottom:1rem">${icon("plus")}Add amenity</button>${saveRow()}`,
    location: () => {
      const l = site.location;
      return `${field("heading", "Heading", l.heading, { req: true, max: 100 })}${field("siteAddress", "Site address", l.siteAddress, { req: true, max: 250, area: true, rows: 2 })}
        <div class="grid-2">${field("lat", "Map pin latitude", l.lat, { req: true, mode: "decimal" })}${field("lng", "Map pin longitude", l.lng, { req: true, mode: "decimal", hint: "In Google Maps, right-click the site and click the numbers to copy them." })}</div>
        <p class="field-label">Facts</p><div class="repeat" id="facts">${l.facts.map(factRow).join("")}</div>
        <button type="button" class="btn btn-outline btn-sm" data-add-fact style="margin-bottom:1rem">${icon("plus")}Add fact</button>
        ${field("surveyNumbers", "Survey numbers", l.surveyNumbers, { area: true, max: 600 })}${saveRow()}`;
    },
    gallery: () => `${imageList("gallery", site.gallery, true)}${saveRow()}`,
    featuredPlots: () => `<div class="chips" id="feat">${site.featuredPlots.map(featChip).join("") || '<p class="muted small" data-none>No featured plots yet.</p>'}</div>
      <div class="field" data-field="nos"><span>Add a plot</span><span class="input-group" style="max-width:280px"><input id="feat-no" inputmode="numeric" placeholder="Plot number"><button type="button" class="btn btn-primary" data-add-feat style="border-radius:0 8px 8px 0">Add</button></span><small class="hint">Up to 8 plots. Sold and reserved plots show their status.</small><small class="err"></small></div>${saveRow()}`,
    categories: () => `${plotsData.categories.map((c) => `<div class="repeat-row" data-cat="${c.id}" style="grid-template-columns:1fr;margin-bottom:.7rem">
        <div class="grid-2">${field("name", "Name", c.name, { req: true, max: 40 })}<label class="field"><span>Colour on the plan legend</span><input name="color" type="color" value="${esc(c.color)}" style="height:38px;padding:.2rem"><small class="err"></small></label></div>
        ${field("blurb", "Description", c.blurb, { area: true, max: 300, rows: 2 })}<p class="small muted" style="margin-top:-.5rem">Price: ${c.pricing === "sqft" ? "₹" + c.rate_sqft + " per sq ft" : lakhs(c.base_price) + " per plot"} · <a href="#/pricing">Change on the Pricing page</a></p></div>`).join("")}${saveRow()}`,
    emi: () => {
      const m = site.emi;
      return `<div class="grid-3">${field("interestRate", "Interest rate (% a year)", m.interestRate, { mode: "decimal", hint: "6 to 16" })}${field("tenureYears", "Tenure (years)", m.tenureYears, { mode: "numeric", hint: "1 to 20" })}${field("downPaymentPercent", "Down payment (%)", m.downPaymentPercent, { mode: "numeric", hint: "0 to 90" })}</div>${saveRow()}`;
    },
    seo: () => `${field("description", "Search description", site.seo.description, { area: true, max: 300, hint: "50 to 300 characters. Shown under the site's name in Google and in link previews on WhatsApp." })}${saveRow()}`
  };

  // Repeating rows
  const tools = `<div class="row-tools"><button type="button" class="btn btn-ghost btn-icon btn-sm" data-up aria-label="Move up">${icon("up")}</button><button type="button" class="btn btn-ghost btn-icon btn-sm" data-down aria-label="Move down">${icon("down")}</button><button type="button" class="btn btn-ghost btn-icon btn-sm" data-remove aria-label="Remove">${icon("trash")}</button></div>`;
  function statRow(s) { return `<div class="repeat-row"><div class="grid-3">${field("label", "Label", s.label, { max: 24 })}${field("value", "Value", s.value, { max: 10 })}${field("small", "Unit", s.small, { max: 16 })}</div>${tools}</div>`; }
  function factRow(f) { return `<div class="repeat-row"><div class="grid-2">${field("label", "Label", f.label, { max: 30 })}${field("value", "Value", f.value, { max: 60 })}</div>${tools}</div>`; }
  function amenRow(a) {
    return `<div class="repeat-row"><div>
      <div class="field"><span>Icon</span><div class="icon-pick">${Object.entries(icons).map(([k, d]) => `<button type="button" data-icon="${k}" aria-pressed="${a.icon === k}" title="${k}"><svg viewBox="0 0 24 24"><path d="${d}"/></svg></button>`).join("")}</div></div>
      ${field("title", "Title", a.title, { max: 60 })}${field("text", "Text", a.text, { area: true, max: 240, rows: 2 })}</div>${tools}</div>`;
  }
  function featChip(n) {
    const p = plotsData.plots.find((x) => x.no === n);
    return `<span class="chip" data-no="${n}">Plot ${n}${p ? " " + statusPill(p.status) : ""}<button type="button" data-unfeat="${n}" aria-label="Remove plot ${n}">×</button></span>`;
  }
  function imageList(name, items, captions) {
    return `<div class="img-grid" data-images="${name}">${items.map((it) => imgTile(it, captions)).join("")}</div>
      <label class="dropzone" data-upload="${name}">${icon("upload")}<br><b>Upload photos</b> or drop them here<br><small>JPEG, PNG or WebP. Large photos are resized before upload.</small><input type="file" accept="image/jpeg,image/png,image/webp" multiple></label>`;
  }
  function imgTile(it, captions) {
    return `<div class="img-tile" data-url="${esc(it.url)}" style="${captions ? "aspect-ratio:auto" : ""}"><img src="${esc(it.url)}" alt="" style="${captions ? "aspect-ratio:4/3" : ""}">
      ${captions ? `<input class="input" name="caption" value="${esc(it.caption || "")}" maxlength="140" placeholder="Caption" style="border-radius:0;border:0;border-top:1px solid var(--line)">` : ""}
      <div class="tile-actions" style="${captions ? "bottom:2.9rem" : ""}"><button type="button" data-img-left>◀</button><button type="button" data-img-right>▶</button><button type="button" data-img-remove>Remove</button></div></div>`;
  }

  const BIND = {
    hero: (form) => { bindRepeat(form, "#stats", () => statRow({ label: "", value: "", small: "" }), "[data-add-stat]", 3); bindImages(form, false); },
    amenities: (form) => {
      bindRepeat(form, "#amen", () => amenRow({ icon: "pin", title: "", text: "" }), "[data-add-amen]", 12);
      form.addEventListener("click", (e) => {
        const b = e.target.closest("[data-icon]");
        if (!b) return;
        $$("[data-icon]", b.parentElement).forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
        form.dataset.dirty = "1";
      });
    },
    location: (form) => bindRepeat(form, "#facts", () => factRow({ label: "", value: "" }), "[data-add-fact]", 8),
    gallery: (form) => bindImages(form, true),
    featuredPlots: (form) => {
      const add = () => {
        const n = Number($("#feat-no", form).value);
        const box = $("#feat", form);
        if (!plotsData.plots.some((p) => p.no === n)) return showFieldErrors(form, { nos: `Plot ${n || ""} doesn't exist.` });
        if ($(`[data-no="${n}"]`, box)) return showFieldErrors(form, { nos: "Already featured." });
        if ($$("[data-no]", box).length >= 8) return showFieldErrors(form, { nos: "Up to 8 plots." });
        const none = $("[data-none]", box);
        if (none) none.remove();
        box.insertAdjacentHTML("beforeend", featChip(n));
        $("#feat-no", form).value = "";
        showFieldErrors(form, null);
        form.dataset.dirty = "1";
      };
      $("[data-add-feat]", form).addEventListener("click", add);
      $("#feat-no", form).addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); add(); } });
      form.addEventListener("click", (e) => { const b = e.target.closest("[data-unfeat]"); if (b) { b.closest(".chip").remove(); form.dataset.dirty = "1"; } });
    }
  };

  function bindRepeat(form, sel, make, addSel, max) {
    const box = $(sel, form);
    $(addSel, form).addEventListener("click", () => {
      if (box.children.length >= max) return toast(`Up to ${max}.`, "info");
      box.insertAdjacentHTML("beforeend", make());
      form.dataset.dirty = "1";
    });
    box.addEventListener("click", (e) => {
      const row = e.target.closest(".repeat-row");
      if (!row) return;
      if (e.target.closest("[data-remove]")) row.remove();
      else if (e.target.closest("[data-up]") && row.previousElementSibling) row.parentElement.insertBefore(row, row.previousElementSibling);
      else if (e.target.closest("[data-down]") && row.nextElementSibling) row.parentElement.insertBefore(row.nextElementSibling, row);
      else return;
      form.dataset.dirty = "1";
    });
  }
  function bindImages(form, captions) {
    const grid = $("[data-images]", form), dz = $("[data-upload]", form);
    const upload = async (files) => {
      for (const file of files) {
        const ph = document.createElement("div");
        ph.className = "img-tile is-uploading";
        ph.innerHTML = '<span class="spinner"></span>';
        grid.appendChild(ph);
        try {
          const r = await uploadImage(file);
          ph.outerHTML = imgTile({ url: r.url, caption: "" }, captions);
          form.dataset.dirty = "1";
        } catch (err) { ph.remove(); toastError(err); }
      }
      toast("Uploaded. Press Save to publish.", "info");
    };
    dz.querySelector("input").addEventListener("change", (e) => { upload([...e.target.files]); e.target.value = ""; });
    dz.addEventListener("dragover", (e) => { e.preventDefault(); dz.classList.add("is-over"); });
    dz.addEventListener("dragleave", () => dz.classList.remove("is-over"));
    dz.addEventListener("drop", (e) => { e.preventDefault(); dz.classList.remove("is-over"); upload([...e.dataTransfer.files]); });
    grid.addEventListener("click", (e) => {
      const tile = e.target.closest(".img-tile");
      if (!tile) return;
      if (e.target.closest("[data-img-remove]")) tile.remove();
      else if (e.target.closest("[data-img-left]") && tile.previousElementSibling) grid.insertBefore(tile, tile.previousElementSibling);
      else if (e.target.closest("[data-img-right]") && tile.nextElementSibling) grid.insertBefore(tile.nextElementSibling, tile);
      else return;
      form.dataset.dirty = "1";
    });
  }

  const rows = (form, sel, fn) => $$(`${sel} > .repeat-row`, form).map(fn);
  const COLLECT = {
    contact: (f) => ({ phone: val(f, "phone"), phoneDisplay: val(f, "phoneDisplay"), whatsapp: val(f, "whatsapp"), email: val(f, "email"), officeAddress: val(f, "officeAddress"), hours: val(f, "hours") }),
    announcement: (f) => ({ enabled: f.elements.enabled.checked, text: val(f, "text"), link: val(f, "link") }),
    hero: (f) => ({
      eyebrow: val(f, "eyebrow"), title: val(f, "title"), lead: val(f, "lead"),
      images: $$("[data-images] .img-tile", f).map((t) => t.dataset.url),
      stats: rows(f, "#stats", (r) => ({ label: $("[name=label]", r).value, value: $("[name=value]", r).value, small: $("[name=small]", r).value }))
    }),
    project: (f) => ({ eyebrow: val(f, "eyebrow"), heading: val(f, "heading"), intro: val(f, "intro"), about: val(f, "about") }),
    amenities: (f) => ({ items: rows(f, "#amen", (r) => ({ icon: ($("[data-icon][aria-pressed=true]", r) || {}).dataset?.icon || "pin", title: $("[name=title]", r).value, text: $("[name=text]", r).value })) }),
    location: (f) => ({
      heading: val(f, "heading"), siteAddress: val(f, "siteAddress"), lat: val(f, "lat"), lng: val(f, "lng"), surveyNumbers: val(f, "surveyNumbers"),
      facts: rows(f, "#facts", (r) => ({ label: $("[name=label]", r).value, value: $("[name=value]", r).value }))
    }),
    gallery: (f) => ({ items: $$("[data-images] .img-tile", f).map((t) => ({ url: t.dataset.url, caption: ($("[name=caption]", t) || {}).value || "" })) }),
    featuredPlots: (f) => ({ nos: $$("#feat [data-no]", f).map((c) => Number(c.dataset.no)) }),
    emi: (f) => ({ interestRate: val(f, "interestRate"), tenureYears: val(f, "tenureYears"), downPaymentPercent: val(f, "downPaymentPercent") }),
    seo: (f) => ({ description: val(f, "description") })
  };

  view.addEventListener("click", async (e) => {
    const a = e.target.closest("[data-sec]");
    if (!a) return;
    e.preventDefault();
    const form = $("#sec-form", view);
    if (form && form.dataset.dirty && !(await confirmDialog({ title: "Leave without saving?", message: "Your changes to this section haven't been saved.", confirmLabel: "Leave", danger: true }))) return;
    history.replaceState(null, "", "#/website/" + a.dataset.sec);
    show(a.dataset.sec);
  });
  show(current);
}
