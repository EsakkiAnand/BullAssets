/**
 * First-run defaults. They are copied into the database once, the first time the server
 * starts, and from then on everything is managed from the admin panel.
 * The values reproduce what the website showed before the admin panel existed.
 */

/** The company and project names, used by the server wherever they appear. */
export const BRAND = {
  company: "The Bull Assets",
  project: "Nellai Emirates",
  mapQuery: "Narasinganallur, Tirunelveli, Tamil Nadu"
};

export const DEFAULT_CATEGORIES = [
  { id: "commercial", name: "Commercial Plot", color: "#e0d7bc", base_price: 700000,
    blurb: "Facing the existing road on the eastern edge of the layout. Suited to shops, clinics and services." },
  { id: "signature", name: "Signature Plot", color: "#f1b475", base_price: 690000,
    blurb: "Corner plots and generous plots along the main layout roads, with the widest frontages." },
  { id: "premium", name: "Premium Plot", color: "#9cd3b3", base_price: 675000,
    blurb: "Well-proportioned plots in the heart of the layout, along the internal roads." },
  { id: "elite", name: "Elite Plot", color: "#90cfe6", base_price: 660000,
    blurb: "Compact, efficient plots for a smart first home, along the internal roads." },
  { id: "classic", name: "Classic Plot", color: "#edbacb", base_price: 640000,
    blurb: "Our most affordable plots, at the north-west and southern ends of the layout." }
];

export const DEFAULT_SITE = {
  contact: {
    phone: "+916385543849",
    phoneDisplay: "+91 63855 43849",
    whatsapp: "916385543849",
    email: "thebullassets01@gmail.com",
    officeAddress: "Sales Office, Tirunelveli, Tamil Nadu",
    hours: "Mon to Sun, 9:00 AM to 7:00 PM"
  },
  announcement: { enabled: false, text: "", link: "" },
  hero: {
    eyebrow: "Residential house sites · Tirunelveli",
    title: "Your own plot in *Narasinganallur*, Tirunelveli.",
    lead: "Nellai Emirates, by The Bull Assets, is a planned layout of house sites inside Tirunelveli Corporation limits, with wide layout roads, two parks and five plot types to suit every budget.",
    images: [],
    stats: [
      { label: "Roads up to", value: "18", small: "m wide" },
      { label: "Green parks", value: "2", small: "" }
    ]
  },
  project: {
    eyebrow: "Why Nellai Emirates",
    heading: "A layout planned for how families live",
    intro: "Every plot fronts a layout road, the parks sit at both ends of the layout, and the site lies within the city's corporation limits.",
    about: "Developers of Nellai Emirates: residential house sites in U-Narasinganallur, inside Tirunelveli Corporation limits."
  },
  amenities: [
    { icon: "building", title: "Inside corporation limits", text: "Located in Ward No. 19, Block No. 06 of Tirunelveli Corporation, at Narasinganallur Village." },
    { icon: "road", title: "Wide layout roads", text: "A road grid of 7.2 m to 18.0 m layout roads, with an 18 m spine road running through the layout." },
    { icon: "tree", title: "Two parks", text: "Park-1 and Park-2 set aside as open green space, at opposite ends of the layout." },
    { icon: "list", title: "Five plot types", text: "Classic, Elite, Premium, Signature and Commercial plots, each with one clear price." },
    { icon: "shop", title: "Commercial frontage", text: "Commercial plots placed along the existing road on the eastern edge for shops and services." },
    { icon: "document", title: "Clear survey details", text: "Every survey number of the layout is listed on the master plan, so you can verify them before you buy." }
  ],
  location: {
    heading: "In U-Narasinganallur, Tirunelveli",
    siteAddress: "U-Narasinganallur, Narasinganallur Village, Tirunelveli Taluk, Tirunelveli Corporation, Tamil Nadu",
    lat: 8.7114772,
    lng: 77.656405,
    facts: [
      { label: "Block No.", value: "06" },
      { label: "Ward No.", value: "19" },
      { label: "Taluk", value: "Tirunelveli" },
      { label: "Local body", value: "Tirunelveli Corporation" }
    ],
    surveyNumbers: "S.F. Nos. 144/1, 2, 145, 148, 149, 151/1, 152, 153, 154, 155/1, 156, 157/1, 158/1, 159/2, 160/3, 161/2 & 169/3"
  },
  gallery: [],
  featuredPlots: [],
  emi: { interestRate: 9.5, tenureYears: 10, downPaymentPercent: 20 },
  // Off: the website shows no prices at all ("Price on request"), and the server doesn't send them.
  pricing: { showPrices: true },
  seo: {
    description: "Nellai Emirates by The Bull Assets: residential house sites in U-Narasinganallur, inside Tirunelveli Corporation limits. Five plot types, layout roads up to 18 m wide and two parks. Explore the master plan and book a site visit."
  }
};

// Icons the website can show next to an amenity. Paths are 24x24 stroke icons.
export const AMENITY_ICONS = {
  building: "M3 21h18M5 21V10l7-5 7 5v11M9 21v-6h6v6",
  road: "M4 21 8 3M20 21 16 3M12 4v3M12 10v3M12 16v3",
  tree: "M12 22v-6M12 16c-4 0-6-2.7-6-6a6 6 0 0 1 12 0c0 3.3-2 6-6 6zM5 22h14",
  list: "M4 7h16M4 12h16M4 17h10M19 15a2 2 0 1 0 0 4 2 2 0 0 0 0-4",
  shop: "M3 9h18v12H3zM3 9l3-6h12l3 6M9 21v-6h6v6",
  document: "M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9zM14 3v6h6M8 13h8M8 17h5",
  water: "M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z",
  power: "M13 2 4 14h7l-1 8 9-12h-7z",
  shield: "M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6z",
  light: "M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2V16h5v-.1c0-.8.4-1.5 1-2A6 6 0 0 0 12 3z",
  gate: "M3 21V5h4v16M17 21V5h4v16M7 9h10M7 14h10",
  pin: "M12 22s7-6.2 7-12a7 7 0 0 0-14 0c0 5.8 7 12 7 12zM12 7.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5"
};
