# The Bull Assets website (Nellai Emirates)

The website of **The Bull Assets**, selling plots in its **Nellai Emirates** residential layout in U-Narasinganallur, Tirunelveli.
The brand (logo, navy #153256 and gold #B5985E) comes from `Logo.jpeg` in the project folder. Logo files:
`assets/img/logo.png` (for light backgrounds), `logo-light.png` (white and gold, for dark backgrounds), `logo-mark.png`
(the bull mark alone), `favicon.ico`, `icon-192.png`, `icon-512.png`, `apple-touch-icon.png` and `og-cover.jpg`.
It uses plain HTML, CSS and JavaScript, with no build step and no server code, so it runs on any web host.

## What's on the site

- **Hero**, with headline figures: plots from ₹6.40 Lakhs, 5 plot types, roads up to 18 m, 2 parks.
- **Highlights**: corporation limits, road widths, parks, plot types, commercial frontage, survey details.
- **Plots & prices**: the five plot types from the master plan legend. Each card has "Enquire" and "View on plan" buttons.
- **Interactive master plan**: drag, zoom (buttons, Ctrl + scroll, pinch, double-click, keyboard) and full screen.
  Picking a plot type highlights those plots on the plan, and hovering or tapping a plot shows its type and price.
  The PDF can be downloaded.
- **3D layout view**: a "2D plan / 3D view" switch above the plan, and a "See the layout in 3D" button in the hero.
  The 3D model is built from the master plan: roads, the five plot types as raised blocks with the plan draped on top
  (plot numbers and dimensions are readable when zoomed in), and both parks with illustrative trees.
  Visitors drag to turn, pinch or scroll to zoom, view from above, and pick a plot type to raise and highlight it.
  Hovering or tapping a block shows its type and price. Link straight to it with `/?view=3d`.
  The 3D code loads only when someone opens the 3D view, so it doesn't slow down the page.
- **Satellite view** (the first view in "Find a Plot"): the updated master plan laid over satellite imagery of the
  actual site, georeferenced to the ground (see "Satellite view" below). Visitors switch between **Satellite**,
  **Satellite + plan** and **Plan only**, set the plan's opacity, zoom, pan and go full screen. Every plot is a
  clickable shape on the map: clicking one shows its number, category, area, dimensions, price and availability with
  **Enquire now** and **WhatsApp** buttons. The three Owners' use areas are shown and marked "not for sale".
  Category comes from the plan's colours; availability is drawn on top (outline for available, amber for booked,
  dark for sold), so the two never mix. Link straight to it with `/?view=map`.
- **Find your plot** (the plot finder): every individual plot on the master plan is clickable, on the satellite view, the 2D plan and in 3D.
  Clicking a plot opens its details (plot number, type, price, approximate size and area, road facing, corner plot,
  block, status) with **Book a site visit for this plot** (a short form, already filled in with the plot) and
  **Ask on WhatsApp** (a message naming the plot, with a link back to it). Sold plots suggest similar available ones.
  Visitors can filter by status (all, available, booked, sold), plot type and size, search by plot number, and browse plots
  block by block. Each plot has its own link: `/?plot=240`.
- **EMI estimator**: plot price, down payment, interest rate and tenure.
- **Location**: site address, block and ward, survey numbers, an embedded Google Map and a directions link.
- **How to buy, FAQ, and an enquiry form** that books a site visit.
- **Privacy policy**, a 404 page, SEO metadata, structured data (RealEstateAgent, offers, FAQ), a sitemap,
  robots.txt, a social share image, a favicon and app icons.

## Before you go live: fill these in

Open `assets/js/config.js`. Every business detail the site shows comes from that one file.

| Setting | What to put |
|---|---|
| `phone`, `phoneDisplay` | Sales phone number. Set to `+91 63855 43849`. |
| `whatsapp` | WhatsApp number, digits only, e.g. `919876543210`. |
| `email` | Sales e-mail address. |
| `officeAddress` | Sales office address. |
| `mapCoordinates` | Set to the client's Google Maps pin (8.7114772, 77.656405). Used by the Location map and directions. |
| `googleMapsApiKey` | **Needed for Google satellite imagery.** A Google Maps JavaScript API key restricted to your domain. Without it the satellite view uses Esri World Imagery instead (fine for previewing; use Google for the live site). |
| `formEndpoint` | Optional. See "Enquiry form" below. |
| `soldPlots`, `bookedPlots` | Plot numbers that are sold or booked, e.g. `[12, 13, 240]`. Everything else shows as available. **Fill these in before launch.** |
| `statusSheetCsv` | Recommended: a published Google Sheet (CSV) with columns `plot` and `status` (`available`, `booked`, `sold` or `owners`). This is the plot status database: the sales team edits the sheet and every open page picks up the change within `statusRefreshSeconds` (60 s), on the satellite map, 2D plan, 3D view and plot lists. It overrides the two lists above. |
| `plots` | Prices and descriptions. Change them here and every card, chip, dropdown and tooltip updates. |

**Domain.** The pages use `https://www.thebullassets.com` (an assumption) for the canonical URL, social image, sitemap and robots.txt.
If your domain is different, find and replace it in `index.html`, `privacy.html`, `sitemap.xml` and `robots.txt`.

**Check the wording.** The plot descriptions and FAQ answers were written from the master plan.
Confirm them, and add your layout approval number (DTCP/LP) and RERA number if you have them;
buyers look for those first. A natural place for them is the "Clear survey details" highlight and the footer.

## Enquiry form

- With `formEndpoint` empty (the default), pressing submit opens WhatsApp with the buyer's details already typed in, addressed to your WhatsApp number. This needs no server.
- To receive enquiries by e-mail instead, create a free form at [Formspree](https://formspree.io) or [Web3Forms](https://web3forms.com)
  and put its URL in `formEndpoint` (for Web3Forms, also set `formAccessKey`). The form sends JSON.
  If sending fails, the buyer sees links to WhatsApp and your phone number instead.
- The form checks names, Indian mobile numbers and e-mail addresses, requires consent, and has a hidden field that catches spam bots.

## Running it locally

```bash
cd site
python -m http.server 8000
# open http://localhost:8000
```

Serve the folder; don't open `index.html` straight from disk, because the plan overlay is loaded with `fetch`.

## Deploying

Upload the contents of the `site` folder to any static host:

- **Netlify / Cloudflare Pages / Vercel**: drag and drop the folder, or connect a repository with no build command and `site` as the output folder. `_headers` sets security and caching headers on Netlify and Cloudflare.
- **cPanel / Apache hosting**: upload to `public_html`. `.htaccess` sets the 404 page, caching and compression.

After launch, submit `sitemap.xml` in Google Search Console and create a Google Business Profile for the sales office.

## Files

```
site/
├── index.html                  Home page (all sections)
├── privacy.html, 404.html
├── favicon.ico, site.webmanifest, robots.txt, sitemap.xml, _headers, .htaccess
└── assets/
    ├── css/styles.css
    ├── js/config.js            Business details, prices (edit this)
    ├── js/main.js              Site behaviour
    ├── js/satmap.js            Satellite view (Google Maps, or Leaflet + Esri without a key)
    ├── js/calibrate.js         Admin calibration page logic (calibrate.html)
    ├── data/geo.json           Georeference: PDF -> map transform, control points, residuals
    ├── data/plots.json         Every plot (number, type, outline, size, facing) and the Owners' use areas
    ├── vendor/leaflet/         Leaflet 1.9.4 (BSD-2 licence)
    ├── js/page.js              Fills contact details on secondary pages
    ├── nellai-emirates-master-plan.pdf
    └── img/
        ├── master-plan.webp           Plan for the interactive viewer (3508 × 4967)
        ├── plot-overlay.svg           Plot-type shapes taken from the PDF, for highlighting
        ├── plan-overlay*.webp         The PDF clipped to the layout, for the satellite view
        ├── hero-plan.webp, og-cover.jpg, icon-*.png, apple-touch-icon.png
```

### If the master plan changes

Regenerate the 3D data and textures from the project folder (the one that contains `site` and `tools`):

```bash
pip install pymupdf shapely pillow
python tools/build_3d_assets.py "Nellai Emirates Master Plan A1.pdf"
```

This rewrites `assets/data/layout-3d.json`, `assets/img/plan-texture.webp` and `plan-texture-sm.webp`.
Plot types are recognised by their fill colour, so keep the same legend colours in the new PDF.

### Individual plots

`assets/data/plots.json` holds every plot: number, type, outline, approximate size, area and road facing.
It was produced from the PDF in two steps, run from the project folder:

```bash
pip install pymupdf shapely pillow numpy opencv-python-headless rapidocr_onnxruntime
python tools/build_plots.py      # finds each plot and reads its number with OCR (takes several minutes)
python tools/finalize_plots.py   # checks the numbers, works out sizes and blocks, writes plots.json
```

`finalize_plots.py` reports any plot it couldn't number and saves `tools/out/plots-final-review.png`,
the plan with every plot outlined and labelled. Fix mistakes in `tools/plot-corrections.json`
(`"set": {"<id>": <plot number>}`, `"drop": [<id>]`) and run it again; there's no need to redo the OCR.

Sizes are worked out from the plan's scale, so treat them as approximate. When you have the official plot schedule
(the list of plot sizes from the approved plan), the exact figures can replace them.

### Satellite view: how the plan is placed on the ground

The client's Google Maps link resolves to **8.7114772° N, 77.656405° E** (U-Narasinganallur). At that spot the
satellite imagery shows a cleared site inside a compound wall whose outline matches the master plan's boundary:
the sloping north edge, the west wall, the Park-2 diagonal, the notch south of Park-2 and the southern lobe.

`tools/build_geo.py` fits the plan to the ground using six corners of that wall, read both on the PDF and on
Esri World Imagery (zoom 18, about 0.6 m per pixel), listed in `tools/geo/control-points.json`.
The fit is a **similarity transform**: one uniform scale, one rotation and one shift. The plan is never stretched.

| Check | Result |
|---|---|
| Scale from the ground fit | 0.3393 m per PDF point (1.113 ft) |
| Scale from the plot dimensions printed on the plan | 1.119 ft per point (0.5 % apart, independent check) |
| Rotation | +0.36° (the plan's north arrow points to true north) |
| Error at the six control points | RMS 1.8 m, largest 2.8 m |

Checked visually at zoom 16 to 19: the plan boundary sits on the wall along the north, west and south sides and
around Park-2. One wall segment on the upper west side of the southern lobe stands up to about 6 m outside the plan
line while the segments either side match, so it looks like the wall, not the fit. `tools/geo/check-full.jpg`
shows the fitted outline and every plot on the imagery.

**Limits.** The alignment was measured against Esri imagery. Google's imagery of the same place can be shifted by a
few metres. After adding the Google key, open **`/calibrate.html`** (admin page, not linked or indexed): it shows
the overlay on Google imagery with a draggable marker at each control point. Drag any marker that is off its
wall corner, or add points, watch the residuals, then copy the result into `config.js` as `geoCalibration`.
The satellite imagery is older than the layout, so roads and plots are not yet visible on the ground.

To refit from scratch (for example after a new PDF): correct `tools/geo/control-points.json`, then

```bash
python tools/build_geo.py    # writes assets/data/geo.json, assets/img/plan-overlay*.webp, tools/geo/check-full.jpg
```

### 3D files

- `assets/js/plan3d.js`: the 3D viewer
- `assets/vendor/three/`: Three.js 0.170 (MIT licence), served from the site itself, not a CDN
- `assets/data/layout-3d.json`, `assets/img/plan-texture*.webp`: generated by `tools/build_3d_assets.py`

### 2D overlay


The images and `plot-overlay.svg` were generated from `Nellai Emirates Master Plan A1.pdf`: each plot type is
found by its fill colour in the PDF. With a new PDF, re-render the images at 150 dpi, then regenerate the overlay
with the same method, or ask your developer to.
