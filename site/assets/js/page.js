/* Fills business details on secondary pages (privacy, 404) from config.js. */
(function () {
  var C = window.SITE_CONFIG || {};
  function each(sel, fn) { Array.prototype.forEach.call(document.querySelectorAll(sel), fn); }
  each("[data-tel]", function (a) { a.href = "tel:" + C.phone; });
  each("[data-mailto]", function (a) { a.href = "mailto:" + C.email; });
  each("[data-phone-display]", function (e) { e.textContent = C.phoneDisplay; });
  each("[data-email]", function (e) { e.textContent = C.email; });
  each("[data-office-address]", function (e) { e.textContent = C.officeAddress; });
  each("[data-year]", function (e) { e.textContent = new Date().getFullYear(); });
})();
