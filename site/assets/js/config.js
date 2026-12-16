/**
 * THE BULL ASSETS: site configuration (project: Nellai Emirates)
 * ------------------------------------------------------------------
 * Every business detail the website shows is set here, in one place.
 * Replace each value marked TODO before going live.
 */
window.SITE_CONFIG = {
  brand: "The Bull Assets",
  // The layout being sold, as named on the approved master plan.
  project: "Nellai Emirates",

  // Sales phone number, in international format (digits only after +).
  phone: "+916385543849",
  // How the phone number is shown on the page.
  phoneDisplay: "+91 63855 43849",

  // WhatsApp number, digits only with country code (no +, no spaces).
  whatsapp: "916385543849",

  // Sales e-mail address.
  email: "thebullassets01@gmail.com",

  // TODO: sales office address (shown in the footer and contact section).
  officeAddress: "Sales Office, Tirunelveli, Tamil Nadu",

  // Site address, taken from the approved plan title.
  siteAddress:
    "U-Narasinganallur, Narasinganallur Village, Tirunelveli Taluk, Tirunelveli Corporation, Tamil Nadu",

  // Site location, from the Google Maps pin supplied by the client (maps.app.goo.gl/Akc7Yj2HC9wAFxFa9).
  mapQuery: "Narasinganallur, Tirunelveli, Tamil Nadu",
  mapCoordinates: { lat: 8.7114772, lng: 77.656405 },

  /**
   * Satellite view of the plot layout ("Find a Plot" > Satellite).
   * The master plan is georeferenced to the ground in assets/data/geo.json (see tools/build_geo.py).
   *
   * googleMapsApiKey: TODO. A Google Maps JavaScript API key, restricted to your domain
   *   (console.cloud.google.com > APIs & Services > Credentials). With a key the view uses
   *   Google satellite imagery. Without one it falls back to Esri World Imagery so the
   *   page still works; use the Google key for the live site.
   * geoCalibration: leave null. If the overlay ever needs fine-tuning against Google's
   *   imagery, open calibrate.html, adjust, and paste the result here.
   */
  googleMapsApiKey: "",
  geoCalibration: null,

  // Office hours shown in the contact section.
  hours: "Mon to Sun, 9:00 AM to 7:00 PM",

  /**
   * Enquiry form delivery.
   * Leave empty to send enquiries as a pre-filled WhatsApp message (works with no server).
   * Or set a form endpoint that accepts a JSON POST, for example:
   *   Formspree:  "https://formspree.io/f/xxxxxxx"
   *   Web3Forms:  "https://api.web3forms.com/submit"  (also set formAccessKey)
   *   Your own API endpoint.
   */
  formEndpoint: "",
  formAccessKey: "",

  /**
   * Plot availability.
   * Every plot on the master plan is shown as available unless listed here.
   * TODO: list the plot numbers that are already sold or booked.
   */
  soldPlots: [],
  bookedPlots: [],
  /**
   * Optional: keep availability in a Google Sheet so the sales team can update it
   * without touching this file. Make a sheet with two columns, "plot" and "status"
   * (status: available, booked, sold or owners), then File > Share > Publish to web > CSV,
   * and paste the link here. The sheet overrides the lists above. Status may also be
   * "owners" (owners' use). Category (Signature, Premium...) always comes from the plan.
   */
  statusSheetCsv: "",
  // How often (seconds) the page re-reads the sheet, so status changes show without a reload.
  statusRefreshSeconds: 60,

  // Default values for the EMI estimator.
  emi: { interestRate: 9.5, tenureYears: 10, downPaymentPercent: 20 },

  // Plot categories and prices, from the master plan legend.
  plots: [
    { id: "commercial", name: "Commercial Plot", price: 700000, color: "#e0d7bc",
      blurb: "Facing the existing road on the eastern edge of the layout. Suited to shops, clinics and services." },
    { id: "signature", name: "Signature Plot", price: 690000, color: "#f1b475",
      blurb: "Corner plots and generous plots along the main layout roads, with the widest frontages." },
    { id: "premium", name: "Premium Plot", price: 675000, color: "#9cd3b3",
      blurb: "Well-proportioned plots in the heart of the layout, along the internal roads." },
    { id: "elite", name: "Elite Plot", price: 660000, color: "#90cfe6",
      blurb: "Compact, efficient plots for a smart first home, along the internal roads." },
    { id: "classic", name: "Classic Plot", price: 640000, color: "#edbacb",
      blurb: "Our most affordable plots, at the north-west and southern ends of the layout." }
  ]
};
