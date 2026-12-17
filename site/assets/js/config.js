/**
 * THE BULL ASSETS: site configuration (project: Nellai Emirates)
 * ------------------------------------------------------------------
 * Business details, plot prices, plot availability and website content are NOT set here.
 * They are managed in the admin panel (/admin) and delivered by the server in
 * /api/public/site-config.js, which loads right after this file and overrides it.
 *
 * Only technical settings that the admin panel doesn't manage live here.
 */
window.SITE_CONFIG = {
  brand: "The Bull Assets",
  project: "Nellai Emirates",

  /**
   * Satellite view of the plot layout ("Find a Plot" > Satellite).
   * The master plan is georeferenced to the ground in assets/data/geo.json (see tools/build_geo.py).
   *
   * googleMapsApiKey: a Google Maps JavaScript API key, restricted to your domain
   *   (console.cloud.google.com > APIs & Services > Credentials). With a key the view uses
   *   Google satellite imagery. Without one it falls back to Esri World Imagery.
   * geoCalibration: leave null. If the overlay ever needs fine-tuning against Google's
   *   imagery, open calibrate.html, adjust, and paste the result here.
   */
  googleMapsApiKey: "",
  geoCalibration: null,

  // Fallbacks used only if the server can't be reached.
  mapQuery: "Narasinganallur, Tirunelveli, Tamil Nadu",
  mapCoordinates: { lat: 8.7114772, lng: 77.656405 },
  emi: { interestRate: 9.5, tenureYears: 10, downPaymentPercent: 20 },
  plots: [],

  // How often (seconds) the page re-checks plot status if live updates are blocked by the network.
  statusRefreshSeconds: 30
};
