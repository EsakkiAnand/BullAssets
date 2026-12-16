/* =========================================================
   THE BULL ASSETS (Nellai Emirates): site behaviour
   ========================================================= */
(function () {
  "use strict";

  var C = window.SITE_CONFIG || {};
  var plots = C.plots || [];
  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  var $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };
  var reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  // Individual plots (outlines, sizes, facing), traced from the master plan.
  var plotsReady = fetch("assets/data/plots.json").then(function (r) {
    if (!r.ok) throw new Error("plots.json HTTP " + r.status);
    return r.json();
  });
  plotsReady.catch(function () {});

  var inr = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 });
  function lakhs(n) {
    var l = n / 100000;
    return "₹" + (Number.isInteger(l) ? l : l.toFixed(2)) + " Lakhs";
  }
  function plotById(id) { return plots.filter(function (p) { return p.id === id; })[0]; }
  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  /* ---------- 1. Business details from config ---------- */
  function bindConfig() {
    var waText = encodeURIComponent("Hello The Bull Assets, I'd like to know more about the plots at Nellai Emirates.");
    $$("[data-tel]").forEach(function (a) { a.href = "tel:" + C.phone; });
    $$("[data-mailto]").forEach(function (a) { a.href = "mailto:" + C.email + "?subject=" + encodeURIComponent("Enquiry: Nellai Emirates plots (The Bull Assets)"); });
    $$("[data-whatsapp]").forEach(function (a) { a.href = "https://wa.me/" + C.whatsapp + "?text=" + waText; });
    $$("[data-phone-display]").forEach(function (el) { el.textContent = C.phoneDisplay; });
    $$("[data-email]").forEach(function (el) { el.textContent = C.email; });
    $$("[data-office-address]").forEach(function (el) { el.textContent = C.officeAddress; });
    $$("[data-site-address]").forEach(function (el) { el.textContent = C.siteAddress; });
    $$("[data-hours]").forEach(function (el) { el.textContent = C.hours; });
    $$("[data-year]").forEach(function (el) { el.textContent = new Date().getFullYear(); });

    var dest = C.mapCoordinates ? C.mapCoordinates.lat + "," + C.mapCoordinates.lng : C.mapQuery;
    $$("[data-directions]").forEach(function (a) {
      a.href = "https://www.google.com/maps/dir/?api=1&destination=" + encodeURIComponent(dest);
    });
    var map = $("#map-embed");
    if (map) {
      // Load the map only when it scrolls near view.
      var src = "https://maps.google.com/maps?q=" + encodeURIComponent(dest) + "&z=" + (C.mapCoordinates ? 16 : 14) + "&output=embed";
      onVisible(map, function () { map.src = src; }, "400px");
    }

    if (/0{8,}/.test(C.phone || "") && window.console) {
      console.warn("[The Bull Assets] Placeholder phone number in assets/js/config.js. Set the real number before launch.");
    }
  }

  /* ---------- 2. Structured data (SEO) ---------- */
  function injectSchema() {
    var org = {
      "@context": "https://schema.org",
      "@type": "RealEstateAgent",
      name: C.brand,
      url: location.origin + "/",
      image: location.origin + "/assets/img/og-cover.jpg",
      telephone: C.phone,
      email: C.email,
      openingHours: "Mo-Su 09:00-19:00",
      areaServed: "Tirunelveli",
      address: {
        "@type": "PostalAddress",
        streetAddress: "U-Narasinganallur, Narasinganallur Village",
        addressLocality: "Tirunelveli",
        addressRegion: "Tamil Nadu",
        addressCountry: "IN"
      },
      makesOffer: plots.map(function (p) {
        return {
          "@type": "Offer",
          name: p.name + ": Nellai Emirates",
          price: p.price,
          priceCurrency: "INR",
          availability: "https://schema.org/InStock",
          itemOffered: { "@type": "Product", name: p.name, description: p.blurb }
        };
      })
    };
    if (C.mapCoordinates) org.geo = { "@type": "GeoCoordinates", latitude: C.mapCoordinates.lat, longitude: C.mapCoordinates.lng };

    var faq = {
      "@context": "https://schema.org",
      "@type": "FAQPage",
      mainEntity: $$(".faq-list details").map(function (d) {
        return {
          "@type": "Question",
          name: $("summary", d).textContent.trim(),
          acceptedAnswer: { "@type": "Answer", text: $("p", d).textContent.trim() }
        };
      })
    };
    [org, faq].forEach(function (obj) {
      var s = document.createElement("script");
      s.type = "application/ld+json";
      s.textContent = JSON.stringify(obj);
      document.head.appendChild(s);
    });
  }

  /* ---------- 3. Header, navigation, scroll spy ---------- */
  function initHeader() {
    var header = $(".site-header");
    var toggle = $(".nav-toggle");
    var nav = $("#site-nav");
    if (!header) return;

    function onScroll() { header.classList.toggle("is-scrolled", window.scrollY > 40); }
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });

    function setMenu(open) {
      toggle.setAttribute("aria-expanded", String(open));
      toggle.setAttribute("aria-label", open ? "Close menu" : "Open menu");
      nav.classList.toggle("is-open", open);
      header.classList.toggle("menu-open", open);
    }
    if (toggle && nav) {
      toggle.addEventListener("click", function () { setMenu(toggle.getAttribute("aria-expanded") !== "true"); });
      $$("a", nav).forEach(function (a) { a.addEventListener("click", function () { setMenu(false); }); });
      document.addEventListener("keydown", function (e) { if (e.key === "Escape") setMenu(false); });
    }

    var links = $$(".nav ul a");
    if (!("IntersectionObserver" in window)) return;
    var spy = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (!en.isIntersecting) return;
        links.forEach(function (a) { a.classList.toggle("is-current", a.getAttribute("href") === "#" + en.target.id); });
      });
    }, { rootMargin: "-45% 0px -50% 0px" });
    links.forEach(function (a) { var s = $(a.getAttribute("href")); if (s) spy.observe(s); });
  }

  /* ---------- 4. Reveal on scroll ---------- */
  function onVisible(el, cb, margin) {
    if (!("IntersectionObserver" in window)) { cb(); return; }
    var io = new IntersectionObserver(function (entries) {
      if (entries[0].isIntersecting) { io.disconnect(); cb(); }
    }, { rootMargin: margin || "0px" });
    io.observe(el);
  }
  function initReveal() {
    var els = $$(".reveal");
    if (reduceMotion || !("IntersectionObserver" in window)) { els.forEach(function (e) { e.classList.add("is-visible"); }); return; }
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (en.isIntersecting) { en.target.classList.add("is-visible"); io.unobserve(en.target); }
      });
    }, { threshold: 0.12, rootMargin: "0px 0px -40px 0px" });
    els.forEach(function (e, i) {
      e.style.transitionDelay = (i % 5) * 60 + "ms";
      io.observe(e);
    });
  }

  /* ---------- 5. Plot cards, chips and selects ---------- */
  function renderPlots() {
    var grid = $("#plot-grid");
    if (grid) {
      // Show from most affordable upward.
      var ordered = plots.slice().sort(function (a, b) { return a.price - b.price; });
      grid.innerHTML = ordered.map(function (p) {
        var featured = p.id === "signature";
        return (
          '<article class="plot-card reveal' + (featured ? " is-featured" : "") + '" style="--swatch:' + p.color + '">' +
            (featured ? '<span class="tag">Popular</span>' : "") +
            '<div class="swatch" aria-hidden="true"></div>' +
            "<h3>" + escapeHtml(p.name) + "</h3>" +
            '<div class="price">' + lakhs(p.price) + " <small>per plot</small></div>" +
            "<p>" + escapeHtml(p.blurb || "") + "</p>" +
            '<div class="card-actions">' +
              '<a class="btn ' + (featured ? "btn-gold" : "btn-primary") + '" href="#enquire" data-enquire-plot="' + p.id + '">Enquire now</a>' +
              '<a class="btn btn-outline" href="#master-plan" data-show-on-plan="' + p.id + '">View on plan</a>' +
            "</div>" +
          "</article>"
        );
      }).join("");
    }

    var toolbar = $(".plan-toolbar");
    if (toolbar) {
      plots.forEach(function (p) {
        var b = document.createElement("button");
        b.className = "chip";
        b.type = "button";
        b.dataset.filter = p.id;
        b.setAttribute("aria-pressed", "false");
        b.style.setProperty("--swatch", p.color);
        b.innerHTML = '<i aria-hidden="true"></i>' + escapeHtml(p.name.replace(" Plot", "")) + ' <span class="chip-price">' + lakhs(p.price) + "</span>";
        toolbar.appendChild(b);
      });
    }

    var opts = plots.map(function (p) { return '<option value="' + p.id + '">' + escapeHtml(p.name) + " (" + lakhs(p.price) + ")</option>"; }).join("");
    var enq = $("#enquiry-plot");
    if (enq) enq.insertAdjacentHTML("beforeend", opts);
    var emi = $("#emi-plot");
    if (emi) emi.innerHTML = opts + '<option value="custom">Custom amount</option>';

    document.addEventListener("click", function (e) {
      var enqBtn = e.target.closest("[data-enquire-plot]");
      if (enqBtn && enq) { enq.value = enqBtn.dataset.enquirePlot; }
      var planBtn = e.target.closest("[data-show-on-plan]");
      if (planBtn && window.__plan) { window.__plan.filter(planBtn.dataset.showOnPlan, true); }
    });
  }

  /* ---------- 6. Interactive master plan ---------- */
  function initPlan() {
    var viewer = $("#plan-viewer");
    var stage = $("#plan-stage");
    var canvas = $("#plan-canvas");
    var overlay = $("#plan-overlay");
    var tooltip = $("#plan-tooltip");
    var hint = $("#plan-hint");
    if (!viewer || !stage || !canvas) return;

    var IMG_W = 3508, IMG_H = 4967, PAGE_W = 1683.78;
    var st = { x: 0, y: 0, s: 1 };
    var fit = 1, maxS = 1.4;
    var active = "all";
    var isTouch = window.matchMedia("(pointer: coarse)").matches;

    canvas.style.width = IMG_W + "px";
    canvas.style.height = IMG_H + "px";
    hint.textContent = isTouch ? "Drag to move · Pinch to zoom" : "Drag to move · Ctrl + scroll to zoom";

    function apply(animate) {
      clamp();
      canvas.style.transition = animate && !reduceMotion ? "transform .55s cubic-bezier(.2,.7,.2,1)" : "none";
      canvas.style.transform = "translate(" + st.x + "px," + st.y + "px) scale(" + st.s + ")";
      // Allow page scrolling on touch when the plan isn't zoomed.
      stage.style.touchAction = st.s <= fit * 1.02 ? "pan-y" : "none";
    }
    function clamp() {
      st.s = Math.min(maxS, Math.max(fit * 0.9, st.s));
      var w = stage.clientWidth, h = stage.clientHeight;
      var cw = IMG_W * st.s, ch = IMG_H * st.s;
      st.x = cw <= w ? (w - cw) / 2 : Math.min(0, Math.max(w - cw, st.x));
      st.y = ch <= h ? (h - ch) / 2 : Math.min(0, Math.max(h - ch, st.y));
    }
    function reset(animate) {
      var w = stage.clientWidth, h = stage.clientHeight;
      fit = Math.min(w / IMG_W, h / IMG_H);
      // Open slightly zoomed in on the plot area rather than the page margins.
      st.s = fit * 1.12;
      st.x = (w - IMG_W * st.s) / 2;
      st.y = (h - IMG_H * st.s) / 2 - IMG_H * st.s * 0.06;
      apply(animate);
    }
    function zoomAt(factor, px, py, animate) {
      var ns = Math.min(maxS, Math.max(fit * 0.9, st.s * factor));
      st.x = px - (px - st.x) * (ns / st.s);
      st.y = py - (py - st.y) * (ns / st.s);
      st.s = ns;
      apply(animate);
    }
    function center() { return [stage.clientWidth / 2, stage.clientHeight / 2]; }
    function hideHint() { hint.classList.add("is-hidden"); }

    // Zoom to a region in image pixels.
    function focusBox(x, y, w, h) {
      var pad = 0.12;
      var sw = stage.clientWidth, sh = stage.clientHeight;
      st.s = Math.min(maxS * 0.6, Math.max(fit, Math.min(sw / (w * (1 + pad * 2)), sh / (h * (1 + pad * 2)))));
      st.x = sw / 2 - (x + w / 2) * st.s;
      st.y = sh / 2 - (y + h / 2) * st.s;
      apply(true);
    }

    // Overlay SVG: one clickable shape per plot (from plots.json), grouped by plot type.
    // Falls back to the plot-type overlay if the plot data can't load.
    var svgReady = plotsReady
      .then(function (data) {
        var groups = {};
        data.plots.forEach(function (p) {
          (groups[p.type] = groups[p.type] || []).push(
            '<path data-no="' + p.no + '" d="M' + p.poly.map(function (q) { return q[0] + " " + q[1]; }).join("L") + 'Z"/>'
          );
        });
        overlay.innerHTML =
          '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + data.page[0] + " " + data.page[1] + '">' +
          '<defs><pattern id="hatch-sold" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">' +
          '<rect width="6" height="6" fill="rgba(40,40,40,.55)"/><line x1="0" y1="0" x2="0" y2="6" stroke="rgba(255,255,255,.55)" stroke-width="1.4"/></pattern>' +
          '<pattern id="hatch-booked" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">' +
          '<rect width="6" height="6" fill="rgba(201,120,20,.45)"/><line x1="0" y1="0" x2="0" y2="6" stroke="rgba(255,255,255,.6)" stroke-width="1.4"/></pattern></defs>' +
          Object.keys(groups).map(function (k) {
            return '<g class="cat cat-' + k + '" data-cat="' + k + '">' + groups[k].join("") + "</g>";
          }).join("") + "</svg>";
        return $("svg", overlay);
      })
      .catch(function () {
        return fetch("assets/img/plot-overlay.svg")
          .then(function (r) { if (!r.ok) throw new Error(r.status); return r.text(); })
          .then(function (txt) { overlay.innerHTML = txt; return $("svg", overlay); })
          .catch(function () { return null; });
      });

    // Zoom the 2D plan to a box given in PDF points.
    function focusRegion(x, y, w, h, minSize) {
      var k = IMG_W / PAGE_W;
      var m = minSize || 0;
      if (w < m) { x -= (m - w) / 2; w = m; }
      if (h < m) { y -= (m - h) / 2; h = m; }
      focusBox(x * k, y * k, w * k, h * k);
    }

    function filter(id, scroll) {
      active = id;
      $$(".plan-toolbar .chip").forEach(function (c) {
        var on = c.dataset.filter === id;
        c.classList.toggle("is-active", on);
        c.setAttribute("aria-pressed", String(on));
      });
      if (window.__finder) window.__finder.setType(id);
      svgReady.then(function (svg) {
        if (!svg) return;
        if (!window.__finder) {
          viewer.classList.toggle("is-filtering", id !== "all");
          $$(".cat", svg).forEach(function (g) { g.classList.toggle("is-on", g.dataset.cat === id); });
        }
        if (mode !== "2d") return;
        if (id === "all") { reset(true); return; }
        var g = $(".cat-" + id, svg);
        if (!g) return;
        var b = g.getBBox();
        var k = IMG_W / svg.viewBox.baseVal.width;
        focusBox(b.x * k, b.y * k, b.width * k, b.height * k);
      });
      if (scroll) $("#master-plan").scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth" });
    }
    window.__plan = {
      filter: filter,
      view: setView,
      overlay: svgReady,
      focusRegion: focusRegion,
      reset: function () { reset(true); },
      mode: function () { return mode; },
      api3d: function () { return api3d; },
      apiSat: function () { return apiSat; },
      load3d: function () { return load3d(); },
      viewer: viewer
    };

    /* ----- 2D / 3D switch ----- */
    var mode = "2d", api3d = null, loading3d = null;
    var apiSat = null, loadingSat = null, satVisible = false;
    var box3d = $("#plan-3d"), status3d = $("#plan-3d-status");
    var boxSat = $("#plan-sat"), statusSat = $("#sat-status");
    var hintSat = isTouch ? "Two fingers to move and zoom · Tap a plot" : "Drag to move · Ctrl + scroll to zoom · Click a plot";
    var hint2d = hint.textContent;
    var hint3d = isTouch ? "Drag to turn · Pinch to zoom · Two fingers to move" : "Drag to turn · Scroll to zoom · Right-drag to move";

    function setView(next) {
      if (next === mode) return;
      mode = next;
      var is3d = mode === "3d", isSat = mode === "sat";
      viewer.classList.toggle("is-3d", is3d);
      viewer.classList.toggle("is-sat", isSat);
      box3d.hidden = !is3d;
      boxSat.hidden = !isSat;
      $$(".view-toggle button").forEach(function (b) {
        var on = b.dataset.view === mode;
        b.classList.toggle("is-active", on);
        b.setAttribute("aria-pressed", String(on));
      });
      tooltip.hidden = true;
      hint.textContent = is3d ? hint3d : isSat ? hintSat : hint2d;
      hint.classList.remove("is-hidden");
      setTimeout(hideHint, 6000);
      if (api3d) api3d.setActive(is3d);
      if (is3d) load3d();
      else if (isSat) {
        // Load the map only once the section is on screen.
        if (satVisible) loadSat(); else onVisible(viewer, function () { satVisible = true; if (mode === "sat") loadSat(); }, "300px");
        if (apiSat) setTimeout(function () { apiSat.resize(); }, 30);
      } else {
        reset(false);
        if (active !== "all") filter(active);
      }
    }
    function loadSat() {
      if (loadingSat) return loadingSat;
      var url = new URL("assets/js/satmap.js", document.baseURI).href;
      var geoReady = fetch("assets/data/geo.json").then(function (r) { if (!r.ok) throw new Error("geo " + r.status); return r.json(); });
      loadingSat = Promise.all([import(url), geoReady, plotsReady])
        .then(function (res) {
          var mod = res[0];
          return mod.init({
            container: $("#sat-map"),
            viewer: viewer,
            tooltip: tooltip,
            geo: res[1],
            plots: res[2],
            apiKey: C.googleMapsApiKey || "",
            calibration: C.geoCalibration || null,
            leafletBase: new URL("assets/vendor/leaflet/", document.baseURI).href,
            onPickPlot: function (no, at) { hideHint(); if (window.__finder) window.__finder.select(no, { from: "sat", at: at }); },
            onPopupClose: function () {},
            describePlot: function (no) { return window.__finder ? window.__finder.describe(no) : ""; },
            reservedHtml: function (r) {
              return '<div class="sat-pop"><p class="sat-pop-no">Owners\' use</p><dl>' +
                '<div><dt>Area</dt><dd>≈ ' + Math.round(r.area).toLocaleString("en-IN") + " sq ft</dd></div>" +
                "<div><dt>Dimensions</dt><dd>≈ " + r.w + " × " + r.d + " ft</dd></div>" +
                '<div><dt>Availability</dt><dd><span class="status-pill is-owners">Owners\' use</span></dd></div></dl>' +
                '<p class="sat-pop-fine">Reserved for the land owners. Not for sale.</p></div>';
            }
          });
        })
        .then(function (api) {
          apiSat = api;
          statusSat.hidden = true;
          if (api.engine !== "google") $("#sat-note").textContent = "Updated master plan laid over Esri satellite imagery, which may be older than the layout.";
          api.setMode(satMode);
          api.setOpacity(satOpacity);
          if (window.__finder) window.__finder.syncSat(true);
        })
        .catch(function (err) {
          loadingSat = null;
          statusSat.innerHTML = 'Sorry, the satellite view couldn\'t load. <button type="button" class="btn btn-outline" data-retry-sat>Try again</button>';
          if (window.console) console.error("[Satellite view]", err);
        });
      return loadingSat;
    }
    var satMode = "both", satOpacity = 0.85;
    boxSat.addEventListener("click", function (e) {
      var b = e.target.closest("[data-sat-mode]");
      if (b) {
        satMode = b.dataset.satMode;
        $$("[data-sat-mode]", boxSat).forEach(function (x) { x.classList.toggle("is-active", x === b); x.setAttribute("aria-pressed", String(x === b)); });
        boxSat.classList.toggle("is-plan-only", satMode === "plan");
        boxSat.classList.toggle("is-sat-only", satMode === "sat");
        if (apiSat) apiSat.setMode(satMode);
        return;
      }
      if (e.target.closest("[data-retry-sat]")) {
        statusSat.innerHTML = '<span class="spinner" aria-hidden="true"></span>Loading the satellite view…';
        loadSat();
      }
    });
    $("#sat-opacity").addEventListener("input", function (e) {
      satOpacity = e.target.value / 100;
      $("#sat-opacity-val").textContent = e.target.value + "%";
      if (apiSat) apiSat.setOpacity(satOpacity);
    });
    function load3d() {
      if (loading3d) return loading3d;
      var url = new URL("assets/js/plan3d.js", document.baseURI).href;
      loading3d = import(url)
        .then(function (mod) {
          if (!mod.webglAvailable()) throw new Error("no-webgl");
          return mod.init({
            container: box3d,
            viewer: viewer,
            tooltip: tooltip,
            plots: plots,
            compass: $("#compass"),
            plotsData: plotsReady.catch(function () { return null; }),
            onInteract: function () { hideHint(); setSpinButton(false); },
            onPick: function (cat) { var enq = $("#enquiry-plot"); if (enq) enq.value = cat; },
            onPickPlot: function (no) { if (window.__finder) window.__finder.select(no, { from: "3d" }); },
            describePlot: function (no) { return window.__finder ? window.__finder.describe(no) : ""; }
          });
        })
        .then(function (api) {
          api3d = api;
          status3d.hidden = true;
          if (window.__finder) window.__finder.sync3d();
          else api.filter(active);
          api.setActive(mode === "3d");
          setSpinButton(api.isSpinning());
        })
        .catch(function (err) {
          loading3d = null;
          status3d.innerHTML = err && err.message === "no-webgl"
            ? "Your browser can't show 3D graphics. Please use the 2D plan instead."
            : 'Sorry, the 3D view couldn\'t load. <button type="button" class="btn btn-outline" data-retry-3d>Try again</button>';
          if (window.console) console.error("[3D view]", err);
        });
      return loading3d;
    }
    function setSpinButton(on) {
      var b = $('[data-zoom="spin"]');
      if (!b) return;
      b.classList.toggle("is-off", !on);
      b.setAttribute("aria-label", on ? "Pause turning" : "Resume turning");
    }
    $(".view-toggle").addEventListener("click", function (e) {
      var b = e.target.closest("[data-view]");
      if (b) setView(b.dataset.view);
    });
    box3d.addEventListener("click", function (e) {
      if (!e.target.closest("[data-retry-3d]")) return;
      status3d.innerHTML = '<span class="spinner" aria-hidden="true"></span>Loading the 3D layout…';
      load3d();
    });
    document.addEventListener("click", function (e) {
      if (e.target.closest("[data-open-3d]")) setView("3d");
    });
    // The satellite view opens first. ?view=2d, ?view=3d (or #3d) and ?view=map pick a view for shared links.
    var vq = /[?&]view=(2d|3d|map|sat)\b/.exec(location.search);
    var startView = vq ? (vq[1] === "map" ? "sat" : vq[1]) : location.hash === "#3d" ? "3d" : "sat";
    if (startView !== "2d") setView(startView);
    if (vq || location.hash === "#3d") setTimeout(function () { $("#master-plan").scrollIntoView(); }, 50);

    $(".plan-toolbar").addEventListener("click", function (e) {
      var chip = e.target.closest(".chip");
      if (chip) filter(chip.dataset.filter);
    });

    $(".plan-controls").addEventListener("click", function (e) {
      var b = e.target.closest("button");
      if (!b) return;
      var c = center();
      var a = b.dataset.zoom;
      if (mode === "sat") {
        if (a === "full") toggleFullscreen();
        else if (apiSat) {
          if (a === "in") apiSat.zoom(2);
          else if (a === "out") apiSat.zoom(0.5);
          else if (a === "reset") apiSat.reset();
        }
        hideHint();
        return;
      }
      if (mode === "3d") {
        if (a === "full") toggleFullscreen();
        else if (api3d) {
          if (a === "in") api3d.zoom(1.5);
          else if (a === "out") api3d.zoom(1 / 1.5);
          else if (a === "top") api3d.top();
          else if (a === "spin") setSpinButton(api3d.toggleSpin());
          else if (a === "reset") { filter("all"); api3d.reset(); }
        }
        hideHint();
        return;
      }
      if (a === "in") zoomAt(1.5, c[0], c[1], true);
      else if (a === "out") zoomAt(1 / 1.5, c[0], c[1], true);
      else if (a === "reset") filter("all");
      else if (a === "full") toggleFullscreen();
      hideHint();
    });

    function toggleFullscreen() {
      var d = document;
      if (d.fullscreenElement || d.webkitFullscreenElement) {
        (d.exitFullscreen || d.webkitExitFullscreen).call(d);
      } else if (viewer.requestFullscreen) {
        viewer.requestFullscreen();
      } else if (viewer.webkitRequestFullscreen) {
        viewer.webkitRequestFullscreen();
      } else {
        window.open("assets/img/master-plan.webp", "_blank", "noopener");
      }
    }
    document.addEventListener("fullscreenchange", function () { setTimeout(function () { if (mode === "2d") reset(false); else if (mode === "sat") { if (apiSat) apiSat.resize(); } else if (api3d) api3d.resize(); }, 60); });

    // Wheel zoom: always in full screen, otherwise with Ctrl/Cmd so normal page scrolling isn't trapped.
    stage.addEventListener("wheel", function (e) {
      var fs = document.fullscreenElement === viewer;
      if (!fs && !e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      var r = stage.getBoundingClientRect();
      zoomAt(Math.exp(-e.deltaY * 0.0022), e.clientX - r.left, e.clientY - r.top, false);
      hideHint();
    }, { passive: false });

    stage.addEventListener("dblclick", function (e) {
      var r = stage.getBoundingClientRect();
      zoomAt(2, e.clientX - r.left, e.clientY - r.top, true);
    });

    // Drag and pinch with pointer events.
    var pts = new Map();
    var last = null, pinch = null, moved = 0;
    stage.addEventListener("pointerdown", function (e) {
      if (e.button !== 0 && e.pointerType === "mouse") return;
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      moved = 0;
      if (pts.size === 1) last = { x: e.clientX, y: e.clientY };
      if (pts.size === 2) {
        var p = Array.from(pts.values());
        pinch = { d: Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y), s: st.s };
      }
      // Capture only when the gesture belongs to the plan (mouse, pinch, or zoomed in).
      if (e.pointerType === "mouse" || pts.size === 2 || st.s > fit * 1.02) {
        stage.setPointerCapture(e.pointerId);
        stage.classList.add("is-dragging");
      }
    });
    stage.addEventListener("pointermove", function (e) {
      if (!pts.has(e.pointerId)) { hover(e); return; }
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      var r = stage.getBoundingClientRect();
      if (pts.size === 2 && pinch) {
        var p = Array.from(pts.values());
        var d = Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y);
        var mx = (p[0].x + p[1].x) / 2 - r.left, my = (p[0].y + p[1].y) / 2 - r.top;
        zoomAt((pinch.s * d / pinch.d) / st.s, mx, my, false);
        moved += 10;
        hideHint();
      } else if (pts.size === 1 && last && stage.hasPointerCapture(e.pointerId)) {
        var dx = e.clientX - last.x, dy = e.clientY - last.y;
        moved += Math.abs(dx) + Math.abs(dy);
        st.x += dx; st.y += dy;
        last = { x: e.clientX, y: e.clientY };
        apply(false);
        if (moved > 6) { hideHint(); tooltip.hidden = true; }
      }
    });
    function endPointer(e) {
      var wasTap = pts.size === 1 && moved < 6;
      pts.delete(e.pointerId);
      if (pts.size < 2) pinch = null;
      if (pts.size === 1) { var p = Array.from(pts.values())[0]; last = { x: p.x, y: p.y }; }
      if (pts.size === 0) { stage.classList.remove("is-dragging"); last = null; }
      if (wasTap && e.type === "pointerup") hover(e, true);
    }
    stage.addEventListener("pointerup", endPointer);
    stage.addEventListener("pointercancel", endPointer);
    stage.addEventListener("pointerleave", function (e) { if (!pts.size && e.pointerType === "mouse") tooltip.hidden = true; });

    // Show plot type and price under the cursor, or on tap.
    function hover(e, tap) {
      if (e.pointerType !== "mouse" && !tap) return;
      stage.style.cursor = "";
      var el = document.elementFromPoint(e.clientX, e.clientY);
      var g = el && el.closest && el.closest(".cat");
      if (!g || !stage.contains(g)) { tooltip.hidden = true; return; }
      var r = viewer.getBoundingClientRect();
      var plotEl = el.closest("[data-no]");
      if (plotEl && window.__finder) {
        var no = Number(plotEl.dataset.no);
        if (tap) { tooltip.hidden = true; window.__finder.select(no, { from: "2d" }); return; }
        tooltip.innerHTML = window.__finder.describe(no);
        tooltip.style.left = e.clientX - r.left + "px";
        tooltip.style.top = e.clientY - r.top + "px";
        tooltip.hidden = false;
        stage.style.cursor = "pointer";
        return;
      }
      var cat = g.dataset.cat;
      var p = plotById(cat);
      tooltip.innerHTML = p ? escapeHtml(p.name) + " · <b>" + lakhs(p.price) + "</b>" : "Owner's use";
      tooltip.style.left = e.clientX - r.left + "px";
      tooltip.style.top = e.clientY - r.top + "px";
      tooltip.hidden = false;
    }

    // Keyboard support.
    stage.addEventListener("keydown", function (e) {
      var c = center(), step = 80;
      var map = {
        "+": function () { zoomAt(1.25, c[0], c[1], true); },
        "=": function () { zoomAt(1.25, c[0], c[1], true); },
        "-": function () { zoomAt(0.8, c[0], c[1], true); },
        "0": function () { filter("all"); },
        ArrowLeft: function () { st.x += step; apply(true); },
        ArrowRight: function () { st.x -= step; apply(true); },
        ArrowUp: function () { st.y += step; apply(true); },
        ArrowDown: function () { st.y -= step; apply(true); }
      };
      if (map[e.key]) { e.preventDefault(); map[e.key](); hideHint(); }
    });

    var rt;
    window.addEventListener("resize", function () { clearTimeout(rt); rt = setTimeout(function () { if (mode === "2d") reset(false); else if (mode === "sat" && apiSat) apiSat.resize(); }, 120); });
    reset(false);
    setTimeout(hideHint, 6000);
  }

  /* ---------- 7. EMI estimator ---------- */
  function initEmi() {
    var form = $("#emi-form");
    if (!form) return;
    var el = {
      plot: $("#emi-plot"), price: $("#emi-price"), dp: $("#emi-dp"), rate: $("#emi-rate"), tenure: $("#emi-tenure"),
      dpOut: $("#emi-dp-out"), rateOut: $("#emi-rate-out"), tenureOut: $("#emi-tenure-out"),
      value: $("#emi-value"), loan: $("#emi-loan"), interest: $("#emi-interest"), down: $("#emi-down")
    };
    var d = C.emi || {};
    var start = plotById("signature") || plots[0];
    el.plot.value = start ? start.id : "custom";
    el.price.value = start ? start.price : 600000;
    el.dp.value = d.downPaymentPercent != null ? d.downPaymentPercent : 20;
    el.rate.value = d.interestRate || 9.5;
    el.tenure.value = d.tenureYears || 10;

    function fill(r) { var pct = ((r.value - r.min) / (r.max - r.min)) * 100; r.style.setProperty("--fill", pct + "%"); }
    function calc() {
      var price = Math.max(0, Number(el.price.value) || 0);
      var dpPct = Number(el.dp.value), rate = Number(el.rate.value), yrs = Number(el.tenure.value);
      var down = price * dpPct / 100, loan = price - down;
      var r = rate / 1200, n = yrs * 12;
      var emi = loan > 0 ? (r === 0 ? loan / n : loan * r * Math.pow(1 + r, n) / (Math.pow(1 + r, n) - 1)) : 0;
      el.dpOut.textContent = dpPct + "%";
      el.rateOut.textContent = rate.toFixed(2).replace(/\.?0+$/, "") + "% p.a.";
      el.tenureOut.textContent = yrs + (yrs === 1 ? " year" : " years");
      el.value.textContent = inr.format(Math.round(emi));
      el.loan.textContent = inr.format(Math.round(loan));
      el.interest.textContent = inr.format(Math.round(emi * n - loan));
      el.down.textContent = inr.format(Math.round(down));
      [el.dp, el.rate, el.tenure].forEach(fill);
    }
    el.plot.addEventListener("change", function () {
      var p = plotById(el.plot.value);
      if (p) el.price.value = p.price;
      else el.price.focus();
      calc();
    });
    el.price.addEventListener("input", function () {
      var p = plotById(el.plot.value);
      if (p && Number(el.price.value) !== p.price) el.plot.value = "custom";
      calc();
    });
    [el.dp, el.rate, el.tenure].forEach(function (i) { i.addEventListener("input", calc); });
    form.addEventListener("submit", function (e) { e.preventDefault(); });
    calc();
  }

  /* ---------- 8. Enquiry and booking forms ---------- */
  function normalisePhone(v) {
    var digits = String(v).replace(/\D/g, "");
    if (digits.length === 12 && digits.indexOf("91") === 0) digits = digits.slice(2);
    if (digits.length === 11 && digits[0] === "0") digits = digits.slice(1);
    return /^[6-9]\d{9}$/.test(digits) ? digits : null;
  }
  function whatsappText(d) {
    var lines = [
      d.kind === "enquiry"
        ? "Hello The Bull Assets, I have an enquiry about Plot No. " + d.plotNo + " at Nellai Emirates."
        : d.plotNo ? "Hello The Bull Assets, I'd like to book a site visit for Plot No. " + d.plotNo + " at Nellai Emirates." : "Hello The Bull Assets, I'd like to book a site visit to Nellai Emirates.",
      "Name: " + d.name,
      "Phone: " + d.phone,
      d.email ? "E-mail: " + d.email : "",
      "Interested in: " + d.plot,
      d.visitDate ? "Preferred visit date: " + d.visitDate : "",
      "Best time to call: " + d.callTime,
      d.message ? "Message: " + d.message : ""
    ].filter(Boolean);
    return "https://wa.me/" + C.whatsapp + "?text=" + encodeURIComponent(lines.join("\n"));
  }

  function setupForm(form, opts) {
    if (!form) return;
    opts = opts || {};
    var status = $(".form-status", form);
    var btn = $("button[type=submit]", form);
    var el = form.elements;
    $$('input[type="date"]', form).forEach(function (d) {
      var t = new Date();
      t.setMinutes(t.getMinutes() - t.getTimezoneOffset());
      d.min = t.toISOString().slice(0, 10);
    });

    function setError(name, msg) {
      var err = $('[data-error-for="' + name + '"]', form);
      var field = el[name];
      if (err) err.textContent = msg || "";
      if (field && field.closest && field.closest(".field")) field.closest(".field").classList.toggle("has-error", !!msg);
      if (field && field.setAttribute) field.setAttribute("aria-invalid", msg ? "true" : "false");
    }
    function validate() {
      var ok = true, first = null;
      function fail(n, m) { setError(n, m); ok = false; first = first || el[n]; }
      ["name", "phone", "email", "consent"].forEach(function (n) { if (el[n]) setError(n, ""); });
      if (el.name.value.trim().length < 2) fail("name", "Please enter your name.");
      if (!normalisePhone(el.phone.value)) fail("phone", "Please enter a valid 10-digit Indian mobile number.");
      if (el.email && el.email.value.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(el.email.value.trim())) fail("email", "Please check your e-mail address.");
      if (!el.consent.checked) fail("consent", "Please agree so that we can contact you.");
      if (first) first.focus();
      return ok;
    }
    function show(msg, kind) {
      status.className = "form-status " + (kind ? "is-" + kind : "");
      status.innerHTML = msg;
    }
    function payload() {
      var type = plotById(el.plot ? el.plot.value : "");
      var plotNo = el.plotNo ? el.plotNo.value.trim() : "";
      var finderInfo = plotNo && window.__finder ? window.__finder.summary(parseInt(plotNo, 10)) : "";
      return {
        name: el.name.value.trim(),
        phone: "+91" + normalisePhone(el.phone.value),
        email: el.email ? el.email.value.trim() : "",
        plotNo: plotNo,
        plot: finderInfo || (type ? type.name + " (" + lakhs(type.price) + ")" : "Not sure yet"),
        visitDate: el.visitDate ? el.visitDate.value : "",
        callTime: (el.callTime && el.callTime.value) || "Any time",
        message: el.message ? el.message.value.trim() : "",
        kind: el.kind ? el.kind.value : "visit",
        source: "Website enquiry: " + location.hostname,
        submittedAt: new Date().toISOString()
      };
    }
    ["name", "phone", "email"].forEach(function (n) {
      if (el[n]) el[n].addEventListener("blur", function () { if (el[n].getAttribute("aria-invalid") === "true") validate(); });
    });
    function done(data, msg) {
      show(msg, "ok");
      var keep = { plotNo: el.plotNo && el.plotNo.value, plot: el.plot && el.plot.value, kind: el.kind && el.kind.value };
      form.reset();
      if (opts.keepPlot) { if (el.plotNo) el.plotNo.value = keep.plotNo; if (el.plot) el.plot.value = keep.plot; if (el.kind) el.kind.value = keep.kind; }
      if (opts.onDone) opts.onDone(data);
    }

    form.addEventListener("submit", function (e) {
      e.preventDefault();
      if (el.company.value) return; // Spam bot filled the hidden field.
      if (!validate()) return;
      var data = payload();
      var who = escapeHtml(data.name);
      var plotTxt = data.plotNo ? (data.kind === "enquiry" ? " about" : " for") + " Plot No. " + escapeHtml(data.plotNo) : "";
      var what = data.kind === "enquiry" ? "enquiry" : "site visit request";

      if (!C.formEndpoint) {
        window.open(whatsappText(data), "_blank", "noopener");
        done(data, "Thank you, " + who + ". WhatsApp has opened with your " + what + plotTxt + ". Just press send and our team will reply shortly.");
        return;
      }
      btn.disabled = true;
      var label = btn.textContent;
      btn.textContent = "Sending…";
      var body = Object.assign({}, data);
      if (C.formAccessKey) { body.access_key = C.formAccessKey; body.subject = (data.kind === "enquiry" ? "Plot enquiry" : "Site visit request") + (data.plotNo ? ": Plot " + data.plotNo : "") + ": " + data.name; }
      fetch(C.formEndpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify(body)
      })
        .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); })
        .then(function () { done(data, "Thank you, " + who + ". We've received your " + what + plotTxt + " and will call you soon."); })
        .catch(function () {
          show('Sorry, we couldn\'t send your request. Please <a href="' + whatsappText(data) + '" target="_blank" rel="noopener">send it on WhatsApp</a> or call <a href="tel:' + C.phone + '">' + escapeHtml(C.phoneDisplay) + "</a>.", "error");
        })
        .finally(function () { btn.disabled = false; btn.textContent = label; });
    });
    return { show: show };
  }

  function initForms() {
    setupForm($("#enquiry-form"));
    var dlg = $("#booking-dialog");
    var bookForm = $("#booking-form");
    if (!dlg || !bookForm) return;
    var ctl = setupForm(bookForm, { keepPlot: true });
    $$("[data-close-dialog]", dlg).forEach(function (b) { b.addEventListener("click", function () { dlg.close(); }); });
    dlg.addEventListener("click", function (e) { if (e.target === dlg) dlg.close(); }); // click on backdrop
    window.__booking = {
      open: function (plot, kind) {
        kind = kind === "enquiry" ? "enquiry" : "visit";
        bookForm.elements.kind.value = kind;
        $("[data-dialog-kind]", dlg).textContent = kind === "enquiry" ? "Enquire about this plot" : "Book a site visit";
        $("[data-submit-label]", dlg).textContent = kind === "enquiry" ? "Send my enquiry" : "Book my site visit";
        $$("[data-visit-only]", dlg).forEach(function (x) { x.hidden = kind !== "visit"; });
        $$("[data-enquiry-only]", dlg).forEach(function (x) { x.hidden = kind !== "enquiry"; });
        var lbl = window.__finder ? window.__finder.label(plot.no) : String(plot.no);
        bookForm.elements.plotNo.value = lbl;
        bookForm.elements.plot.value = plot.type;
        $("[data-booking-plot]", dlg).textContent = lbl;
        $("#booking-summary", dlg).textContent = window.__finder ? window.__finder.summary(plot.no) : "";
        ctl.show("", "");
        if (dlg.showModal) dlg.showModal(); else dlg.setAttribute("open", "");
        setTimeout(function () { bookForm.elements.name.focus(); }, 50);
      }
    };
  }

  /* ---------- 9. Plot finder: select a plot, see details, book or ask ---------- */
  function initFinder() {
    var panel = $("#plot-panel-body");
    var panelBox = $("#plot-panel");
    if (!panel) return;
    var plan = window.__plan;
    var data = null, byNo = {}, status = {};
    var f = { type: "all", status: "all", size: "" };
    var selected = null;
    var STATUS_LABEL = { available: "Available", booked: "Booked", sold: "Sold", owners: "Owner's use (not for sale)" };
    var SIZE_BANDS = [
      { id: "s1", label: "Under 1,500 sq ft", min: 0, max: 1500 },
      { id: "s2", label: "1,500 to 2,000 sq ft", min: 1500, max: 2000 },
      { id: "s3", label: "2,000 to 2,500 sq ft", min: 2000, max: 2500 },
      { id: "s4", label: "2,500 to 3,000 sq ft", min: 2500, max: 3000 },
      { id: "s5", label: "3,000 sq ft and above", min: 3000, max: 1e9 }
    ];

    panel.innerHTML = '<div class="panel-empty"><span class="spinner" aria-hidden="true"></span> Loading plots…</div>';

    function typeOf(p) { return plotById(p.type); }
    // Some outlines carry two or three plot numbers on the master plan (e.g. "529 / 530").
    function numsOf(p) { return [p.no].concat(p.also || []); }
    function label(p) { return numsOf(p).join(" / "); }
    function isSaleable(p) { return p.type !== "owners"; }
    function sqft(n) { return Math.round(n).toLocaleString("en-IN"); }
    function facingText(p) { return p.facing && p.facing.length ? p.facing.join(" & ") : "Internal"; }
    function sizeText(p) { return p.w && p.d ? p.w + " × " + p.d + " ft" : ""; }

    function summary(no) {
      var p = byNo[no];
      if (!p) return "";
      var t = typeOf(p);
      return [
        "Plot No. " + label(p),
        t ? t.name + " (" + lakhs(t.price) + ")" : "Owner's use",
        sizeText(p) ? "approx. " + sizeText(p) : "",
        p.area ? "≈ " + sqft(p.area) + " sq ft" : "",
        p.facing && p.facing.length ? facingText(p) + " facing" : ""
      ].filter(Boolean).join(", ");
    }
    function describe(no) {
      var p = byNo[no];
      if (!p) return "";
      var t = typeOf(p);
      return "Plot " + label(p) + " · " + (t ? escapeHtml(t.name.replace(" Plot", "")) + " · <b>" + lakhs(t.price) + "</b>" : "Owner's use") +
        ' · <span class="tip-status is-' + status[p.no] + '">' + STATUS_LABEL[status[p.no]] + "</span>";
    }
    function plotLink(no) {
      return location.origin + location.pathname + "?plot=" + no + "#master-plan";
    }
    function whatsappAsk(p) {
      var msg = "Hello The Bull Assets, I'm interested in " + summary(p.no) + " at Nellai Emirates. Is it available? Please share the details.\n" + plotLink(p.no);
      return "https://wa.me/" + C.whatsapp + "?text=" + encodeURIComponent(msg);
    }

    function matches(p) {
      if (f.type !== "all" && p.type !== f.type) return false;
      var s = status[p.no];
      if (f.status !== "all" && s !== f.status) return false;
      if (f.size) {
        var b = SIZE_BANDS.filter(function (x) { return x.id === f.size; })[0];
        if (b && !(p.area >= b.min && p.area < b.max)) return false;
      }
      return true;
    }
    function filtering() { return f.type !== "all" || f.status !== "all" || !!f.size; }

    /* ----- Status: config lists, then optional Google Sheet ----- */
    function applyConfigStatus() {
      data.plots.forEach(function (p) { status[p.no] = isSaleable(p) ? "available" : "owners"; });
      function mark(n, st) { var p = byNo[n]; if (p && status[p.no] !== "owners") status[p.no] = st; }
      (C.bookedPlots || []).forEach(function (n) { mark(n, "booked"); });
      (C.soldPlots || []).forEach(function (n) { mark(n, "sold"); });
    }
    function loadSheet() {
      if (!C.statusSheetCsv) return Promise.resolve();
      return fetch(C.statusSheetCsv, { cache: "no-store" })
        .then(function (r) { if (!r.ok) throw new Error(r.status); return r.text(); })
        .then(function (csv) {
          var rows = csv.split(/\r?\n/).map(function (l) { return l.split(",").map(function (c) { return c.replace(/^"|"$/g, "").trim(); }); });
          var head = rows.shift().map(function (h) { return h.toLowerCase(); });
          var ip = head.indexOf("plot"), is = head.indexOf("status");
          if (ip < 0 || is < 0) throw new Error("Sheet needs 'plot' and 'status' columns");
          // Start again from the plan + config each time, so a row removed from the sheet takes effect too.
          applyConfigStatus();
          rows.forEach(function (r) {
            var no = parseInt(r[ip], 10), st = (r[is] || "").toLowerCase().replace(/[^a-z]/g, "");
            if (st === "ownersuse" || st === "owner" || st === "ownerssuse") st = "owners";
            var q = byNo[no];
            if (q && /^(available|booked|sold|owners)$/.test(st)) status[q.no] = st;
          });
        })
        .catch(function (e) { if (window.console) console.warn("[Plot status] Could not read the status sheet:", e); });
    }

    /* ----- Map styling ----- */
    function paintMap() {
      var on = filtering();
      plan.viewer.classList.toggle("is-filtering", on);
      plan.overlay.then(function (svg) {
        if (!svg) return;
        $$("[data-no]", svg).forEach(function (el) {
          var p = byNo[el.dataset.no];
          if (!p) return;
          var s = status[p.no];
          el.classList.toggle("is-sold", s === "sold");
          el.classList.toggle("is-booked", s === "booked");
          el.classList.toggle("is-out", on && !matches(p));
          el.classList.toggle("is-selected", !!selected && selected.no === p.no);
        });
      });
      sync3d();
      syncSat();
    }
    function syncSat(first) {
      var api = plan.apiSat && plan.apiSat();
      if (!api || !data) return;
      var on = filtering();
      api.paint({
        status: function (no) { return status[no]; },
        out: function (no) { return on && !matches(byNo[no]); },
        selected: selected ? selected.no : null
      });
      if (first && selected) api.select(selected, window.matchMedia("(max-width: 900px)").matches ? null : popupHtml(selected), null, true);
    }
    function popupHtml(p) {
      var t = typeOf(p), s = status[p.no];
      var rows = [
        ["Category", t ? '<span class="type-badge" style="--swatch:' + t.color + '"><i></i>' + escapeHtml(t.name) + "</span>" : "Owners' use"],
        ["Area", p.area ? "≈ " + sqft(p.area) + " sq ft" : "–"],
        ["Dimensions", sizeText(p) ? "≈ " + sizeText(p) : "–"],
        t ? ["Price", "<b>" + lakhs(t.price) + "</b>"] : null,
        ["Availability", '<span class="status-pill is-' + s + '">' + STATUS_LABEL[s] + "</span>"]
      ].filter(Boolean);
      var btns = s === "available" || s === "booked"
        ? '<button type="button" class="btn btn-gold btn-sm" data-enquire-now="' + p.no + '">Enquire now</button>' +
          '<a class="btn btn-whatsapp btn-sm" href="' + whatsappAsk(p) + '" target="_blank" rel="noopener">WhatsApp</a>'
        : s === "sold"
          ? '<button type="button" class="btn btn-outline btn-sm" data-enquire-now="' + p.no + '">Ask about similar plots</button>'
          : "";
      return '<div class="sat-pop"><p class="sat-pop-no">Plot No. ' + label(p) + "</p>" +
        "<dl>" + rows.map(function (r) { return "<div><dt>" + r[0] + "</dt><dd>" + r[1] + "</dd></div>"; }).join("") + "</dl>" +
        (btns ? '<div class="sat-pop-btns">' + btns + "</div>" : "") + "</div>";
    }
    function sync3d() {
      var api = plan.api3d();
      if (!api || !api.highlight) return;
      api.markSold(data.plots.filter(function (p) { return status[p.no] === "sold" || status[p.no] === "booked"; }));
      api.highlight(filtering() ? data.plots.filter(matches) : null);
      api.select(selected);
    }

    /* ----- Counts, size options ----- */
    function renderCounts() {
      var saleable = data.plots.filter(isSaleable);
      var inType = saleable.filter(function (p) { return f.type === "all" || p.type === f.type; });
      var c = { all: inType.length, available: 0, booked: 0, sold: 0 };
      inType.forEach(function (p) { var s = status[p.no]; if (c[s] !== undefined) c[s]++; });
      $$("[data-count]").forEach(function (el) { el.textContent = c[el.dataset.count]; });
    }
    function renderSizeOptions() {
      var sel = $("#size-filter");
      if (!sel) return;
      SIZE_BANDS.forEach(function (b) {
        var n = data.plots.filter(function (p) { return isSaleable(p) && p.area >= b.min && p.area < b.max; }).length;
        if (!n) return;
        var o = document.createElement("option");
        o.value = b.id;
        o.textContent = b.label + " (" + n + ")";
        sel.appendChild(o);
      });
      sel.addEventListener("change", function () { f.size = sel.value; refresh(); });
    }

    /* ----- Block tabs and plot list ----- */
    var activeBlock = null;
    function renderBlocks() {
      var tabs = $("#block-tabs");
      tabs.innerHTML = data.blocks.map(function (b) {
        var open = b.nos.filter(function (n) { return byNo[n] && matches(byNo[n]) && status[n] === "available"; }).length;
        var shown = b.nos.filter(function (n) { return byNo[n] && matches(byNo[n]); }).length;
        return '<button type="button" role="tab" class="block-tab' + (b.id === activeBlock ? " is-active" : "") + (shown ? "" : " is-empty") +
          '" data-block="' + b.id + '" aria-selected="' + (b.id === activeBlock) + '">' +
          "<b>" + escapeHtml(b.label) + "</b><span>" + open + " open</span></button>";
      }).join("");
      renderBlockPlots();
    }
    function renderBlockPlots() {
      var box = $("#plot-grid-list");
      var b = data.blocks.filter(function (x) { return x.id === activeBlock; })[0];
      if (!b) { box.innerHTML = '<p class="muted">Choose a block to see its plots.</p>'; return; }
      box.innerHTML =
        '<p class="block-caption">' + escapeHtml(b.label) + " · tap a plot to see its size and book a site visit for it.</p>" +
        '<div class="plot-chips">' + b.nos.map(function (n) {
          var p = byNo[n];
          if (!p) return "";
          var t = typeOf(p);
          var s = status[n];
          return '<button type="button" class="plot-chip is-' + s + (matches(p) ? "" : " is-out") + (selected && selected.no === n ? " is-selected" : "") +
            '" data-plot="' + n + '" style="--swatch:' + (t ? t.color : "#dfdf55") + '" aria-label="Plot ' + label(p) + ", " + STATUS_LABEL[s] + '">' +
            "<b>" + numsOf(p).join("/") + "</b><small>" + (p.area ? sqft(p.area) + " sq ft" : "") + "</small></button>";
        }).join("") + "</div>";
    }

    /* ----- Details panel ----- */
    function renderPanel() {
      if (!selected) {
        var saleable = data.plots.filter(isSaleable);
        var avail = saleable.filter(function (p) { return status[p.no] === "available"; }).length;
        panel.innerHTML =
          '<div class="panel-empty">' +
          '<svg class="panel-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 22s7-6.2 7-12a7 7 0 0 0-14 0c0 5.8 7 12 7 12z"/><circle cx="12" cy="10" r="2.5"/></svg>' +
          "<h3>Select a plot</h3><p>Tap any plot on the map, or search for a plot number, to see its size, facing and price.</p>" +
          '<p class="panel-stat"><b>' + avail + "</b> of " + saleable.length + " plots available</p>" +
          '<ul class="panel-types">' + plots.map(function (t) {
            var n = saleable.filter(function (p) { return p.type === t.id && status[p.no] === "available"; }).length;
            return '<li style="--swatch:' + t.color + '"><i></i>' + escapeHtml(t.name) + "<span>" + n + " available · " + lakhs(t.price) + "</span></li>";
          }).join("") + "</ul></div>";
        panelBox.classList.remove("has-plot");
        return;
      }
      var p = selected, t = typeOf(p), s = status[p.no];
      var corner = p.facing && p.facing.length > 1;
      var rows = [
        ["Plot type", t ? '<span class="type-badge" style="--swatch:' + t.color + '"><i></i>' + escapeHtml(t.name) + "</span>" : "Owner's use"],
        t ? ["Price", "<b>" + lakhs(t.price) + "</b>"] : null,
        sizeText(p) ? ["Size (approx.)", sizeText(p)] : null,
        p.area ? ["Area (approx.)", sqft(p.area) + " sq ft"] : null,
        ["Road facing", facingText(p) + (corner ? ' <span class="pill">Corner plot</span>' : "")],
        ["Block", escapeHtml(p.blockLabel || "")]
      ].filter(Boolean);
      var multi = p.also && p.also.length
        ? '<p class="panel-note">This plot carries ' + (p.also.length === 1 ? "two" : "three") + " numbers on the master plan (" + numsOf(p).join(", ") + "). Ask our team how it is sold.</p>"
        : "";
      var actions;
      if (s === "available") {
        actions =
          '<button type="button" class="btn btn-gold btn-block" data-book="' + p.no + '">Book a site visit for this plot</button>' +
          '<a class="btn btn-whatsapp btn-block" href="' + whatsappAsk(p) + '" target="_blank" rel="noopener">' +
          '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2z"/></svg>Ask on WhatsApp</a>' +
          '<div class="panel-row-btns"><button type="button" class="btn btn-outline" data-enquire-now="' + p.no + '">Enquire now</button>' +
          '<a class="btn btn-outline" href="tel:' + C.phone + '">Call us</a>' +
          '<button type="button" class="btn btn-outline" data-share="' + p.no + '">Share</button></div>';
      } else if (s === "owners") {
        actions = '<p class="panel-note">This plot is reserved for the owners and is not for sale.</p>';
      } else {
        var similar = data.plots.filter(function (q) { return q.type === p.type && status[q.no] === "available"; })
          .sort(function (a, b) { return dist(a, p) - dist(b, p); }).slice(0, 6);
        actions = '<p class="panel-note">This plot is ' + s + ". Here are similar " + (t ? t.name.toLowerCase() + "s" : "plots") + " that are still available:</p>" +
          '<div class="plot-chips">' + similar.map(function (q) {
            return '<button type="button" class="plot-chip is-available" data-plot="' + q.no + '" style="--swatch:' + t.color + '"><b>' + numsOf(q).join("/") + "</b><small>" + sqft(q.area) + " sq ft</small></button>";
          }).join("") + "</div>" +
          '<a class="btn btn-whatsapp btn-block" href="https://wa.me/' + C.whatsapp + "?text=" + encodeURIComponent("Hello The Bull Assets, I'm looking for a plot at Nellai Emirates similar to Plot No. " + label(p) + ". Please share what's available.") + '" target="_blank" rel="noopener">Ask about similar plots</a>';
      }
      panel.innerHTML =
        '<div class="panel-head">' +
        '<button type="button" class="panel-nav" data-step="-1" aria-label="Previous plot">‹</button>' +
        '<div><p class="eyebrow">Plot details</p><h3>Plot No. ' + label(p) + "</h3></div>" +
        '<button type="button" class="panel-nav" data-step="1" aria-label="Next plot">›</button>' +
        '<button type="button" class="panel-close" data-close-plot aria-label="Close plot details">×</button></div>' +
        '<span class="status-pill is-' + s + '">' + STATUS_LABEL[s] + "</span>" +
        '<dl class="plot-facts">' + rows.map(function (r) { return "<div><dt>" + r[0] + "</dt><dd>" + r[1] + "</dd></div>"; }).join("") + "</dl>" + multi +
        '<div class="panel-actions">' + actions + "</div>" +
        '<p class="panel-fine">Size, area and facing are approximate, read from the master plan. Exact dimensions as per the approved plan and sale documents.</p>';
      panelBox.classList.add("has-plot");
    }
    function dist(a, b) { return Math.hypot(a.c[0] - b.c[0], a.c[1] - b.c[1]); }

    /* ----- Selecting ----- */
    function select(no, opt) {
      opt = opt || {};
      var p = byNo[no];
      if (!p) return false;
      selected = p;
      no = p.no;
      if (p.block !== activeBlock) { activeBlock = p.block; renderBlocks(); } else renderBlockPlots();
      renderPanel();
      paintMap();
      var sat = plan.apiSat && plan.apiSat();
      // On phones the details open in the bottom sheet, so the map only moves to the plot.
      var phone = window.matchMedia("(max-width: 900px)").matches;
      if (sat && plan.mode() === "sat") sat.select(p, phone ? null : popupHtml(p), opt.at || null, opt.from !== "sat");
      if (opt.from !== "2d" && plan.mode() === "2d") {
        var xs = p.poly.map(function (q) { return q[0]; }), ys = p.poly.map(function (q) { return q[1]; });
        var x0 = Math.min.apply(null, xs), y0 = Math.min.apply(null, ys);
        plan.focusRegion(x0, y0, Math.max.apply(null, xs) - x0, Math.max.apply(null, ys) - y0, 260);
      }
      if (history.replaceState) history.replaceState(null, "", "?plot=" + p.no + location.hash);
      if (opt.scroll) $("#master-plan").scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth" });
      // On phones the panel is a sheet at the bottom of the screen.
      if (window.matchMedia("(max-width: 900px)").matches) panelBox.classList.add("is-open");
      return true;
    }
    function clearSelection() {
      selected = null;
      var sat = plan.apiSat && plan.apiSat();
      if (sat) sat.closePopup();
      panelBox.classList.remove("is-open");
      renderPanel();
      renderBlockPlots();
      paintMap();
      if (history.replaceState) history.replaceState(null, "", location.pathname + location.hash);
    }
    function step(dir) {
      if (!selected) return;
      var nos = data.plots.map(function (p) { return p.no; }).sort(function (a, b) { return a - b; });
      var i = nos.indexOf(selected.no) + dir;
      if (i >= 0 && i < nos.length) select(nos[i]);
    }

    function refresh() {
      renderCounts();
      renderBlocks();
      paintMap();
      if (!selected) renderPanel();
    }

    /* ----- Events ----- */
    document.addEventListener("click", function (e) {
      var t = e.target.closest("[data-plot]");
      if (t) { select(Number(t.dataset.plot)); return; }
      t = e.target.closest("[data-block]");
      if (t) { activeBlock = t.dataset.block; renderBlocks(); return; }
      t = e.target.closest("[data-book]");
      if (t && window.__booking) { window.__booking.open(byNo[t.dataset.book]); return; }
      t = e.target.closest("[data-enquire-now]");
      if (t && window.__booking) { window.__booking.open(byNo[t.dataset.enquireNow], "enquiry"); return; }
      t = e.target.closest("[data-step]");
      if (t) { step(Number(t.dataset.step)); return; }
      if (e.target.closest("[data-close-plot]")) { clearSelection(); return; }
      t = e.target.closest("[data-share]");
      if (t) {
        var url = plotLink(t.dataset.share);
        if (navigator.share) navigator.share({ title: "Nellai Emirates by The Bull Assets: Plot No. " + t.dataset.share, url: url }).catch(function () {});
        else if (navigator.clipboard) navigator.clipboard.writeText(url).then(function () { t.textContent = "Link copied"; });
      }
    });
    $$("#finder-bar [data-status]").forEach(function (b) {
      b.addEventListener("click", function () {
        f.status = b.dataset.status;
        $$("#finder-bar [data-status]").forEach(function (x) {
          x.classList.toggle("is-active", x === b);
          x.setAttribute("aria-pressed", String(x === b));
        });
        refresh();
      });
    });
    var msg = $("#finder-msg");
    $("#plot-search").addEventListener("submit", function (e) {
      e.preventDefault();
      var v = parseInt($("#plot-search-input").value, 10);
      if (!v) { msg.textContent = "Type a plot number."; return; }
      if (select(v)) msg.textContent = "";
      else msg.textContent = "Plot " + v + " isn't on this plan. Plot numbers run from " + data.minNo + " to " + data.maxNo + ".";
    });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && selected && !$("#booking-dialog[open]")) clearSelection();
    });

    window.__finder = {
      select: select,
      describe: describe,
      summary: summary,
      label: function (no) { return byNo[no] ? label(byNo[no]) : String(no); },
      setType: function (id) { f.type = id; if (data) refresh(); },
      sync3d: function () { if (data) sync3d(); },
      syncSat: function (first) { if (data) syncSat(first); },
      status: function (no) { return byNo[no] ? status[byNo[no].no] : null; }
    };

    plotsReady
      .then(function (d) {
        data = d;
        data.plots.forEach(function (p) { numsOf(p).forEach(function (n) { byNo[n] = p; }); });
        data.blocks.forEach(function (b) { b.nos.forEach(function (n) { if (byNo[n]) byNo[n].blockLabel = b.label; }); });
        var nos = Object.keys(byNo).map(Number);
        data.minNo = Math.min.apply(null, nos);
        data.maxNo = Math.max.apply(null, nos);
        applyConfigStatus();
        activeBlock = data.blocks[0] && data.blocks[0].id;
        renderSizeOptions();
        refresh();
        renderPanel();
        var m = /[?&]plot=(\d+)/.exec(location.search);
        if (m && byNo[m[1]]) setTimeout(function () { select(Number(m[1]), { scroll: true }); }, 300);
        function reload() { return loadSheet().then(function () { refresh(); if (selected) renderPanel(); }); }
        if (!C.statusSheetCsv) return;
        // Re-read the sheet now and then, so a status change shows on every view without a reload.
        var every = Math.max(20, Number(C.statusRefreshSeconds) || 60) * 1000;
        setInterval(function () { if (!document.hidden) reload(); }, every);
        return reload();
      })
      .catch(function (err) {
        if (window.console) console.error("[Plot finder]", err);
        $("#finder-bar").hidden = true;
        $("#plot-browser").hidden = true;
        panel.innerHTML = '<div class="panel-empty"><h3>Plot details unavailable</h3><p>Please call or WhatsApp us for plot availability.</p></div>';
      });
  }

  /* ---------- Start ---------- */
  function start() {
    bindConfig();
    renderPlots();
    initHeader();
    initReveal();
    initPlan();
    initEmi();
    initForms();
    initFinder();
    injectSchema();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
