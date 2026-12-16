// Admin calibration for the satellite overlay. See calibrate.html.
import { init, makeTransform, fitSimilarity, lngLatToWorld } from "./satmap.js";

const C = window.SITE_CONFIG || {};
const $ = (s) => document.querySelector(s);

const [geo, plots] = await Promise.all([
  fetch("assets/data/geo.json").then((r) => r.json()),
  fetch("assets/data/plots.json").then((r) => r.json())
]);

// Start from the saved calibration if there is one, else from the published control points.
function startPoints() {
  const src = C.geoCalibration && C.geoCalibration.points && C.geoCalibration.points.length >= 2 ? C.geoCalibration.points : geo.controlPoints;
  return src.map((p, i) => ({ name: p.name || "Point " + (i + 1), pdf: p.pdf.slice(), lngLat: p.lngLat.slice() }));
}
let points = startPoints();
let T = makeTransform(geo, { points });

const api = await init({
  container: $("#sat-map"), viewer: $(".cal-map"), tooltip: null, geo, plots,
  apiKey: C.googleMapsApiKey || "", calibration: { points },
  leafletBase: new URL("assets/vendor/leaflet/", document.baseURI).href,
  onPickPlot: () => {}, describePlot: () => ""
});
if (window.L) window.L.Icon.Default.imagePath = new URL("assets/vendor/leaflet/images/", document.baseURI).href;
api.setMode("both");
api.setOpacity(0.55);
api.showPlots(false); // clicks go to the map, so points can be picked anywhere on the plan
$("#engine").textContent = api.engine === "google"
  ? "Imagery: Google Maps satellite (the imagery customers see)."
  : "Imagery: Esri World Imagery (no Google Maps key set in config.js). To calibrate against Google imagery, set googleMapsApiKey first.";

let markers = [];
function drawMarkers() {
  markers.forEach((m) => m.remove());
  markers = points.map((p, i) => api.addMarker(p.lngLat, {
    title: p.name, label: String(i + 1),
    onMove: (ll) => { p.lngLat = ll; refit(); }
  }));
}
function refit() {
  T = makeTransform(geo, { points });
  api.refreshTransform(T);
  render();
}
function render() {
  const fit = fitSimilarity(points.map((p) => ({ pdf: p.pdf, w: lngLatToWorld(p.lngLat) })));
  const rows = $("#rows");
  rows.innerHTML = points.map((p, i) => {
    const r = fit ? fit.residuals[i] : 0;
    return `<tr><td>${i + 1}</td><td>${p.name}</td><td class="num ${r > 3 ? "bad" : ""}">${fit ? r.toFixed(2) + " m" : "–"}</td><td><button class="x" data-del="${i}" title="Remove">×</button></td></tr>`;
  }).join("");
  if (fit) {
    const rms = Math.sqrt(fit.residuals.reduce((s, r) => s + r * r, 0) / fit.residuals.length);
    const ratio = fit.metresPerPt / geo.metresPerPdfPoint;
    $("#stats").innerHTML =
      `<div class="${rms > 3 ? "is-bad" : ""}"><b>${rms.toFixed(2)} m</b>RMS error</div>` +
      `<div><b>${points.length}</b>control points</div>` +
      `<div class="${Math.abs(ratio - 1) > 0.02 ? "is-bad" : ""}"><b>${fit.metresPerPt.toFixed(4)} m</b>per PDF point</div>` +
      `<div><b>${fit.rotationDeg.toFixed(2)}°</b>rotation</div>`;
  }
  const out = { points: points.map((p) => ({ name: p.name, pdf: p.pdf.map((v) => +v.toFixed(2)), lngLat: p.lngLat.map((v) => +v.toFixed(8)) })) };
  $("#out").value = "geoCalibration: " + JSON.stringify(out, null, 1) + ",";
}

let armed = false;
$("#add").addEventListener("click", () => { armed = !armed; $("#add").classList.toggle("is-armed", armed); $("#add").textContent = armed ? "Click a corner on the plan…" : "Add point"; });
api.onClick((ll) => {
  if (!armed) return;
  armed = false;
  $("#add").classList.remove("is-armed");
  $("#add").textContent = "Add point";
  const pdf = T.fromLngLat(ll);
  points.push({ name: "Point " + (points.length + 1), pdf, lngLat: ll.slice() });
  drawMarkers();
  render();
});
$("#rows").addEventListener("click", (e) => {
  const b = e.target.closest("[data-del]");
  if (!b) return;
  if (points.length <= 2) { alert("Keep at least two points (three or more is better)."); return; }
  points.splice(Number(b.dataset.del), 1);
  drawMarkers();
  refit();
});
$("#reset").addEventListener("click", () => {
  points = geo.controlPoints.map((p) => ({ name: p.name, pdf: p.pdf.slice(), lngLat: p.lngLat.slice() }));
  drawMarkers();
  refit();
});
$("#copy").addEventListener("click", () => {
  navigator.clipboard.writeText($("#out").value).then(() => { $("#copy").textContent = "Copied"; setTimeout(() => { $("#copy").textContent = "Copy settings"; }, 1500); });
});
$("#op").addEventListener("input", (e) => { api.setOpacity(e.target.value / 100); $("#opv").textContent = e.target.value + "%"; });

drawMarkers();
render();
