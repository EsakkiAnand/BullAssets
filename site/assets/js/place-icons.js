/**
 * Category icons and colours for Nearby Places, shared by the website (nearby.js) and the admin panel.
 * Paths are 24×24 line icons drawn with stroke="currentColor".
 */
export const PLACE_CATEGORIES = {
  school: { label: "School", color: "#2f6fde", d: "M2 9l10-5 10 5-10 5zM6 11v5c0 1.7 2.7 3 6 3s6-1.3 6-3v-5M22 9v6" },
  college: { label: "College", color: "#5a49c9", d: "M3 21h18M5 21V10M19 21V10M9 21v-7h6v7M2 10l10-6 10 6z" },
  hospital: { label: "Hospital", color: "#d6453d", d: "M4 21V5a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v16M2 21h20M12 7v6M9 10h6M10 21v-4h4v4" },
  bus: { label: "Bus stand", color: "#e08a14", d: "M5 17V6a3 3 0 0 1 3-3h8a3 3 0 0 1 3 3v11zM5 12h14M7 20v-3M17 20v-3M8.5 14.5h.01M15.5 14.5h.01" },
  railway: { label: "Railway station", color: "#3d4f6b", d: "M6 3h12a2 2 0 0 1 2 2v9a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3V5a2 2 0 0 1 2-2zM4 10h16M8 21l2-4M16 21l-2-4M8.5 13.5h.01M15.5 13.5h.01" },
  airport: { label: "Airport", color: "#1b8bb4", d: "M17.8 19.2 16 11l3.5-3.5a2.1 2.1 0 0 0-3-3L13 8 4.8 6.2a.5.5 0 0 0-.5.1l-.8.8a.5.5 0 0 0 .1.8L9 11l-2 3H4l-1 1 3 2 2 3 1-1v-3l3-2 3.1 5.4a.5.5 0 0 0 .8.1l.8-.8a.5.5 0 0 0 .1-.5z" },
  shopping: { label: "Shopping", color: "#c2417a", d: "M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4zM3 6h18M16 10a4 4 0 0 1-8 0" },
  market: { label: "Market", color: "#b5651d", d: "M3 9l1.5-5h15L21 9M3 9h18v2a3 3 0 0 1-6 0 3 3 0 0 1-6 0 3 3 0 0 1-6 0zM5 12v9h14v-9M10 21v-5h4v5" },
  temple: { label: "Temple", color: "#d07a1c", d: "M12 2v3M8 9l4-4 4 4M6 13l6-4 6 4M4 21V13h16v8M10 21v-4h4v4M2 21h20" },
  worship: { label: "Place of worship", color: "#8a6d3b", d: "M12 2v5M10 4h4M5 21V11l7-4 7 4v10M3 21h18M10 21v-5a2 2 0 0 1 4 0v5" },
  bank: { label: "Bank / ATM", color: "#1e7a4c", d: "M3 21h18M4 10h16M12 3l9 5H3zM6 10v8M10 10v8M14 10v8M18 10v8" },
  town: { label: "Town centre", color: "#153256", d: "M3 21h18M5 21V8l5-3v16M10 21V5M14 21V11h6v10M17 14h.01M17 17h.01M7 11h.01M7 14h.01M7 17h.01" },
  park: { label: "Park", color: "#2e8b57", d: "M12 22v-6M7 16h10a4 4 0 0 0 1-7.9A6 6 0 0 0 6.1 8 4 4 0 0 0 7 16z" },
  restaurant: { label: "Restaurant", color: "#c0532b", d: "M3 2v7a3 3 0 0 0 6 0V2M6 2v20M21 15V2a5 5 0 0 0-5 5v6a2 2 0 0 0 2 2h3zM21 15v7" },
  fuel: { label: "Fuel station", color: "#6b7280", d: "M3 22V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v18M2 22h14M7 7h4M15 10h2a2 2 0 0 1 2 2v5a1.5 1.5 0 0 0 3 0V8l-3-3" },
  office: { label: "Government office", color: "#4b5563", d: "M3 21h18M5 21V9h14v12M12 3 4 9h16zM9 13v4M15 13v4M12 13v4" },
  other: { label: "Place", color: "#b5985e", d: "M12 22s7-6.2 7-12a7 7 0 0 0-14 0c0 5.8 7 12 7 12zM12 12.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5" }
};

export const MODE_ICONS = {
  drive: "M5 17h14M5 17a2 2 0 1 0 4 0M15 17a2 2 0 1 0 4 0M3 17v-5l2-5h14l2 5v5M3 12h18",
  two_wheeler: "M5 18a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19 18a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM5 15l4-6h5l2 3h3M12 9l-1-3H8M14 12l-3 3H5",
  walk: "M13 4a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3zM9 21l2-6 3 3v3M8 11l2-4 4 1 2 3 2 1M10 7l-1 6"
};

export function categoryOf(id) {
  return PLACE_CATEGORIES[id] || PLACE_CATEGORIES.other;
}
export function categoryIcon(id, cls = "") {
  return `<svg viewBox="0 0 24 24" class="${cls}" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${categoryOf(id).d}"/></svg>`;
}
export function modeIcon(id, cls = "") {
  return `<svg viewBox="0 0 24 24" class="${cls}" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${MODE_ICONS[id] || ""}"/></svg>`;
}

/** "400 m", "1.2 km", "14 km". Rounded the way people read distances; the value itself comes from the router. */
export function formatDistance(m) {
  if (m == null) return "";
  if (m < 950) return Math.max(10, Math.round(m / 10) * 10) + " m";
  if (m < 9950) return (m / 1000).toFixed(1).replace(/\.0$/, "") + " km";
  return Math.round(m / 1000) + " km";
}
/** "3 min", "1 hr 5 min". */
export function formatDuration(s) {
  if (s == null) return "";
  const min = Math.max(1, Math.round(s / 60));
  if (min < 60) return min + " min";
  const h = Math.floor(min / 60), r = min % 60;
  return h + " hr" + (r ? " " + r + " min" : "");
}

/** Decode a Google-format encoded polyline (precision 5) to [[lng, lat], …]. */
export function decodePolyline(str) {
  const out = [];
  let i = 0, lat = 0, lng = 0;
  while (i < str.length) {
    for (const k of [0, 1]) {
      let shift = 0, result = 0, b;
      do { b = str.charCodeAt(i++) - 63; result |= (b & 0x1f) << shift; shift += 5; } while (b >= 0x20);
      const d = result & 1 ? ~(result >> 1) : result >> 1;
      if (k === 0) lat += d; else lng += d;
    }
    out.push([lng / 1e5, lat / 1e5]);
  }
  return out;
}
