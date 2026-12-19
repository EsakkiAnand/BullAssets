/* =========================================================
   THE BULL ASSETS (Nellai Emirates): 3D layout view
   Loaded only when a visitor opens the 3D view.
   Geometry comes from assets/data/layout-3d.json, which was
   traced from the master plan PDF (units are PDF points;
   1 pt is about 0.36 m on site).
   ========================================================= */
import * as THREE from "three";
import { OrbitControls } from "three/addons/OrbitControls.js";

const HEIGHT = { road: 0.6, park: 1.0, plot: 2.4, raised: 9 };
const LIFT_SPEED = 0.14;

export function webglAvailable() {
  try {
    const c = document.createElement("canvas");
    return !!(window.WebGLRenderingContext && (c.getContext("webgl2") || c.getContext("webgl")));
  } catch (e) {
    return false;
  }
}

export async function init(opts) {
  const { container, viewer, tooltip, plots = [], onInteract } = opts;
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const coarse = window.matchMedia("(pointer: coarse)").matches;
  const priceOf = Object.fromEntries(plots.map((p) => [p.id, p]));

  /* ---------- Renderer, scene, camera ---------- */
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, coarse ? 1.75 : 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.domElement.className = "plan-3d-canvas";
  renderer.domElement.setAttribute("aria-label", "3D model of the Nellai Emirates layout. Drag to turn, scroll or pinch to zoom.");
  renderer.domElement.setAttribute("role", "img");
  container.appendChild(renderer.domElement);

  const sky = new THREE.Color("#e7ede4");
  const scene = new THREE.Scene();
  scene.background = sky;
  scene.fog = new THREE.Fog(sky, 2600, 6200);

  const camera = new THREE.PerspectiveCamera(38, 1, 5, 12000);

  scene.add(new THREE.HemisphereLight("#fffdf5", "#8d8366", 1.25));
  const sun = new THREE.DirectionalLight("#fff3dc", 2.3);
  sun.position.set(-900, 1500, 700);
  sun.castShadow = true;
  sun.shadow.mapSize.set(coarse ? 1024 : 2048, coarse ? 1024 : 2048);
  Object.assign(sun.shadow.camera, { left: -1250, right: 1250, top: 1250, bottom: -1250, near: 100, far: 4000 });
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.6;
  scene.add(sun);

  /* ---------- Data and plan texture ---------- */
  const maxTex = renderer.capabilities.maxTextureSize;
  const texUrl = maxTex >= 4096 && !coarse ? "assets/img/plan-texture.webp" : "assets/img/plan-texture-sm.webp";
  const [data, texture] = await Promise.all([
    fetch("assets/data/layout-3d.json").then((r) => {
      if (!r.ok) throw new Error("Layout data HTTP " + r.status);
      return r.json();
    }),
    new THREE.TextureLoader().loadAsync(texUrl)
  ]);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());

  const plotsData = opts.plotsData ? await opts.plotsData : null;
  const plotList = plotsData ? plotsData.plots.map((p) => {
    const xs = p.poly.map((q) => q[0]), ys = p.poly.map((q) => q[1]);
    return { p, minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };
  }) : [];
  const [x0, y0, x1, y1] = data.bbox;
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  const bw = x1 - x0, bh = y1 - y0;

  // Shapes are built in (x, -y) so that after rotating flat, PDF "down" (south) faces the default camera.
  const toShapePts = (pts) => pts.map(([x, y]) => new THREE.Vector2(x - cx, -(y - cy)));
  const uvOf = (sx, sy) => new THREE.Vector2((sx + cx - x0) / bw, 1 - (cy - sy - y0) / bh);
  const planUV = {
    generateTopUV(g, v, a, b, c) {
      return [uvOf(v[a * 3], v[a * 3 + 1]), uvOf(v[b * 3], v[b * 3 + 1]), uvOf(v[c * 3], v[c * 3 + 1])];
    },
    generateSideWallUV(g, v, a, b, c, d) {
      return [a, b, c, d].map((i) => uvOf(v[i * 3], v[i * 3 + 1]));
    }
  };

  function buildShapes(list, withHoles) {
    return list.map((s) => {
      const shape = new THREE.Shape(toShapePts(s.o));
      if (withHoles) s.h.forEach((h) => shape.holes.push(new THREE.Path(toShapePts(h))));
      return shape;
    });
  }
  function extrude(list, depth, withHoles) {
    const geo = new THREE.ExtrudeGeometry(buildShapes(list, withHoles), {
      depth, bevelEnabled: false, curveSegments: 4, UVGenerator: planUV
    });
    geo.rotateX(-Math.PI / 2);
    return geo;
  }

  const world = new THREE.Group();
  scene.add(world);

  // Ground around the layout.
  const ground = new THREE.Mesh(
    new THREE.CircleGeometry(7000, 64).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: "#cfc7a8", roughness: 1 })
  );
  ground.position.y = -0.05;
  ground.receiveShadow = true;
  world.add(ground);

  // Roads: the plan's black road network, draped with the plan so road names and markings show.
  const roadMat = new THREE.MeshStandardMaterial({ map: texture, roughness: 0.95 });
  const roadSide = new THREE.MeshStandardMaterial({ color: "#2a2a28", roughness: 1 });
  const roads = new THREE.Mesh(extrude(data.shapes.road, HEIGHT.road, false), [roadMat, roadSide]);
  roads.receiveShadow = true;
  world.add(roads);

  // Plot blocks, one mesh per plot type.
  const catMeshes = {};
  const sideColor = { commercial: "#b8ad8c", signature: "#d0915a", premium: "#78b192", elite: "#6fb0c8", classic: "#cf98ab", owners: "#b9b94a" };
  Object.keys(sideColor).forEach((id) => {
    const list = data.shapes[id];
    if (!list || !list.length) return;
    const top = new THREE.MeshStandardMaterial({ map: texture, roughness: 0.8 });
    const side = new THREE.MeshStandardMaterial({ color: sideColor[id], roughness: 0.9 });
    const mesh = new THREE.Mesh(extrude(list, HEIGHT.plot, true), [top, side]);
    mesh.position.y = HEIGHT.road;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData = { cat: id, targetY: HEIGHT.road, dim: 0, targetDim: 0 };
    catMeshes[id] = mesh;
    world.add(mesh);
  });

  // Parks with trees.
  const parkMat = new THREE.MeshStandardMaterial({ map: texture, roughness: 1 });
  const parkSide = new THREE.MeshStandardMaterial({ color: "#3e6b35", roughness: 1 });
  const parks = new THREE.Mesh(extrude(data.shapes.park, HEIGHT.park, false), [parkMat, parkSide]);
  parks.position.y = HEIGHT.road;
  parks.receiveShadow = true;
  parks.userData = { cat: "park" };
  world.add(parks);
  addTrees(data.shapes.park);

  function insidePoly(x, y, poly) {
    let c = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, yi] = poly[i], [xj, yj] = poly[j];
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
    }
    return c;
  }
  function addTrees(parkList) {
    let seed = 7;
    const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const spots = [];
    parkList.forEach((s) => {
      const xs = s.o.map((p) => p[0]), ys = s.o.map((p) => p[1]);
      const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
      const step = 17;
      for (let x = minX + 8; x < maxX - 6; x += step) {
        for (let y = minY + 8; y < maxY - 6; y += step) {
          const jx = x + (rand() - 0.5) * step * 0.8, jy = y + (rand() - 0.5) * step * 0.8;
          // Keep trees off the edges and leave some open lawn.
          if (!insidePoly(jx, jy, s.o)) continue;
          if (!insidePoly(jx + 8, jy, s.o) || !insidePoly(jx - 8, jy, s.o) || !insidePoly(jx, jy + 8, s.o) || !insidePoly(jx, jy - 8, s.o)) continue;
          if (rand() < 0.38) continue;
          spots.push([jx, jy, 0.7 + rand() * 0.6, rand()]);
        }
      }
    });
    const trunkGeo = new THREE.CylinderGeometry(0.9, 1.3, 9, 6).translate(0, 4.5, 0);
    const crownGeo = new THREE.IcosahedronGeometry(7.5, 1).translate(0, 14, 0);
    const trunks = new THREE.InstancedMesh(trunkGeo, new THREE.MeshStandardMaterial({ color: "#6b4f35", roughness: 1 }), spots.length);
    const crowns = new THREE.InstancedMesh(crownGeo, new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 0.9, flatShading: true }), spots.length);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), pos = new THREE.Vector3();
    const greens = ["#3f7a3a", "#4d8a3f", "#2f6a36", "#5d9447", "#3a7245"].map((c) => new THREE.Color(c));
    spots.forEach(([x, y, s, r], i) => {
      pos.set(x - cx, HEIGHT.road + HEIGHT.park, y - cy);
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), r * Math.PI * 2);
      sc.set(s, s * (0.9 + r * 0.3), s);
      m.compose(pos, q, sc);
      trunks.setMatrixAt(i, m);
      crowns.setMatrixAt(i, m);
      crowns.setColorAt(i, greens[i % greens.length]);
    });
    [trunks, crowns].forEach((im) => { im.castShadow = true; im.receiveShadow = true; world.add(im); });
  }

  /* ---------- Labels ---------- */
  const labelLayer = document.createElement("div");
  labelLayer.className = "plan-3d-labels";
  container.appendChild(labelLayer);
  const labels = [];
  function centroid(pts) {
    let x = 0, y = 0;
    pts.forEach((p) => { x += p[0]; y += p[1]; });
    return [x / pts.length, y / pts.length];
  }
  // Park-2 is the western park, Park-1 the eastern one (as named on the plan).
  data.shapes.park
    .map((s) => centroid(s.o))
    .sort((a, b) => a[0] - b[0])
    .forEach(([x, y], i) => addLabel(i === 0 ? "Park-2" : "Park-1", x, y, 30));
  function addLabel(text, x, y, h) {
    const el = document.createElement("span");
    el.textContent = text;
    labelLayer.appendChild(el);
    labels.push({ el, pos: new THREE.Vector3(x - cx, h, y - cy) });
  }

  /* ---------- Controls ---------- */
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.screenSpacePanning = false;
  controls.minDistance = 90;
  controls.maxDistance = 5200;
  controls.maxPolarAngle = Math.PI * 0.44;
  controls.autoRotateSpeed = 0.55;
  controls.target.set(0, 0, 0);

  const HOME = { pos: new THREE.Vector3(260, 1250, 1550), target: new THREE.Vector3(0, 0, 60) };
  const TOP = { pos: new THREE.Vector3(0, 2650, 1), target: new THREE.Vector3(0, 0, 0) };
  // Narrow (portrait) screens need the camera further back to fit the whole layout.
  const fitScale = () => Math.max(1, 1.15 / (camera.aspect || 1));
  const scaled = (v) => {
    const k = fitScale();
    return new THREE.Vector3(v.pos.x * k, v.pos.y * k, v.pos.z * k);
  };

  let tween = null;
  function flyTo(pos, target, ms = 1400) {
    if (reduceMotion) ms = 0;
    tween = { fromP: camera.position.clone(), toP: pos.clone(), fromT: controls.target.clone(), toT: target.clone(), t0: performance.now(), ms };
  }
  function stepTween(now) {
    if (!tween) return;
    const k = tween.ms ? Math.min(1, (now - tween.t0) / tween.ms) : 1;
    const e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
    camera.position.lerpVectors(tween.fromP, tween.toP, e);
    controls.target.lerpVectors(tween.fromT, tween.toT, e);
    if (k >= 1) tween = null;
  }

  // Intro: drop in from above, then turn slowly until the visitor takes over.
  resize();
  camera.position.set(0, 3400 * fitScale(), 900 * fitScale());
  controls.target.copy(HOME.target);
  flyTo(scaled(HOME), HOME.target, 2600);
  controls.autoRotate = !reduceMotion;
  const stopSpin = () => {
    controls.autoRotate = false;
    tween = null;
    if (onInteract) onInteract();
  };
  controls.addEventListener("start", stopSpin);

  /* ---------- Hover and tap ---------- */
  const ray = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const pickables = [...Object.values(catMeshes), parks];
  let downAt = null;

  function pick(clientX, clientY) {
    const r = renderer.domElement.getBoundingClientRect();
    ndc.set(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const hit = ray.intersectObjects(pickables, false)[0];
    if (!hit) return null;
    const px = hit.point.x + cx, py = hit.point.z + cy;
    const found = plotList.find((b) => px >= b.minX && px <= b.maxX && py >= b.minY && py <= b.maxY && insidePoly(px, py, b.p.poly));
    return found ? { no: found.p.no, cat: found.p.type } : { cat: hit.object.userData.cat };
  }
  function showTip(hit, clientX, clientY) {
    if (!hit) { tooltip.hidden = true; renderer.domElement.style.cursor = ""; return; }
    const vr = viewer.getBoundingClientRect();
    if (hit.no && opts.describePlot) {
      tooltip.innerHTML = opts.describePlot(hit.no);
      tooltip.style.left = clientX - vr.left + "px";
      tooltip.style.top = clientY - vr.top + "px";
      tooltip.hidden = false;
      renderer.domElement.style.cursor = "pointer";
      return;
    }
    const cat = hit.cat;
    const p = priceOf[cat];
    const price = p && p.price != null ? " · <b>₹" + (p.price / 100000).toFixed(p.price % 100000 ? 2 : 0) + " Lakhs</b>" : "";
    const name = p ? p.name : cat === "park" ? "Park (open green space)" : "Owner's use";
    tooltip.innerHTML = name + price;
    tooltip.style.left = clientX - vr.left + "px";
    tooltip.style.top = clientY - vr.top + "px";
    tooltip.hidden = false;
    renderer.domElement.style.cursor = p ? "pointer" : "";
  }
  renderer.domElement.addEventListener("pointermove", (e) => {
    if (e.pointerType !== "mouse" || e.buttons) { if (e.buttons) tooltip.hidden = true; return; }
    showTip(pick(e.clientX, e.clientY), e.clientX, e.clientY);
  });
  renderer.domElement.addEventListener("pointerleave", () => { tooltip.hidden = true; });
  renderer.domElement.addEventListener("pointerdown", (e) => { downAt = [e.clientX, e.clientY]; });
  renderer.domElement.addEventListener("pointerup", (e) => {
    if (!downAt || Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]) > 6) return;
    const hit = pick(e.clientX, e.clientY);
    if (hit && hit.no && opts.onPickPlot) {
      tooltip.hidden = true;
      opts.onPickPlot(hit.no);
      return;
    }
    showTip(hit, e.clientX, e.clientY);
    if (opts.onPick && hit && priceOf[hit.cat]) opts.onPick(hit.cat);
  });

  /* ---------- Highlight a plot type ---------- */
  const dimColor = new THREE.Color("#7d7d78"), white = new THREE.Color("#ffffff");
  function filter(id) {
    Object.values(catMeshes).forEach((m) => {
      const on = id === "all" || m.userData.cat === id;
      m.userData.targetDim = on ? 0 : 1;
      m.userData.targetY = HEIGHT.road + (id !== "all" && on ? HEIGHT.raised : 0);
    });
  }
  function stepFilter() {
    let moving = false;
    Object.values(catMeshes).forEach((m) => {
      const u = m.userData;
      const dy = u.targetY - m.position.y, dd = u.targetDim - u.dim;
      if (Math.abs(dy) > 0.01 || Math.abs(dd) > 0.005) {
        moving = true;
        m.position.y += reduceMotion ? dy : dy * LIFT_SPEED;
        u.dim += reduceMotion ? dd : dd * LIFT_SPEED;
        m.material[0].color.copy(white).lerp(dimColor, u.dim);
        m.material[1].color.set(sideColor[u.cat]).lerp(dimColor, u.dim * 0.8);
      }
    });
    return moving;
  }

  /* ---------- Size, loop, visibility ---------- */
  function resize() {
    const w = container.clientWidth, h = container.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  const ro = new ResizeObserver(resize);
  ro.observe(container);
  resize();

  const compass = opts.compass;
  const v = new THREE.Vector3();
  function frame(now) {
    stepTween(now);
    if (pin) pin.position.y = pin.userData.baseY + Math.sin(now / 380) * 3;
    stepFilter();
    controls.update();
    const dist = camera.position.distanceTo(controls.target);
    scene.fog.near = dist * 1.25;
    scene.fog.far = dist * 3.4;
    renderer.render(scene, camera);
    const w = container.clientWidth, h = container.clientHeight;
    labels.forEach((l) => {
      v.copy(l.pos).project(camera);
      const vis = v.z < 1 && Math.abs(v.x) < 1.1 && Math.abs(v.y) < 1.1;
      l.el.style.opacity = vis ? "1" : "0";
      l.el.style.transform = `translate(${((v.x + 1) / 2) * w}px, ${((1 - v.y) / 2) * h}px) translate(-50%, -100%)`;
    });
    if (compass) compass.style.transform = `rotate(${THREE.MathUtils.radToDeg(controls.getAzimuthalAngle())}deg)`;
  }
  let running = false;
  function setRunning(on) {
    if (on === running) return;
    running = on;
    renderer.setAnimationLoop(on ? frame : null);
  }
  const io = new IntersectionObserver((en) => setRunning(en[0].isIntersecting && !container.hidden));
  io.observe(container);
  setRunning(true);

  /* ---------- Individual plots: highlight, sold, selected ---------- */
  const asShape = (p) => ({ o: p.poly, h: [] });
  const goldSide = new THREE.MeshStandardMaterial({ color: "#c9a35a", roughness: 0.5, emissive: "#6b4f12", emissiveIntensity: 0.35 });
  const brightTop = new THREE.MeshStandardMaterial({ map: texture, roughness: 0.7 });
  const soldMat = new THREE.MeshStandardMaterial({ color: "#c9302c", roughness: 1, transparent: true, opacity: 0.7, depthWrite: false });
  const reservedMat = new THREE.MeshStandardMaterial({ color: "#e8871e", roughness: 1, transparent: true, opacity: 0.6, depthWrite: false });
  let hlMesh = null, hlSold = null, soldMesh = null, resMesh = null, selMesh = null, pin = null;
  let soldSet = new Set(), hlList = null;
  const LIFT = 5;
  function drop(m) { if (m) { world.remove(m); m.geometry.dispose(); } return null; }

  // Sold plots are tinted red, reserved plots orange.
  function markSold(list, reserved) {
    reserved = reserved || [];
    soldSet = new Set(list.concat(reserved).map((p) => p.no));
    soldMesh = drop(soldMesh);
    resMesh = drop(resMesh);
    if (list.length) {
      soldMesh = new THREE.Mesh(extrude(list.map(asShape), 0.3, false), soldMat);
      soldMesh.position.y = HEIGHT.road + HEIGHT.plot + 0.05;
      soldMesh.renderOrder = 2;
      world.add(soldMesh);
    }
    if (reserved.length) {
      resMesh = new THREE.Mesh(extrude(reserved.map(asShape), 0.3, false), reservedMat);
      resMesh.position.y = HEIGHT.road + HEIGHT.plot + 0.05;
      resMesh.renderOrder = 2;
      world.add(resMesh);
    }
    if (hlList) highlight(hlList);
  }
  function highlight(list) {
    hlList = list;
    hlMesh = drop(hlMesh);
    hlSold = drop(hlSold);
    Object.values(catMeshes).forEach((m) => {
      m.userData.targetDim = list ? 1 : 0;
      m.userData.targetY = HEIGHT.road;
    });
    if (!list || !list.length) return;
    hlMesh = new THREE.Mesh(extrude(list.map(asShape), HEIGHT.plot, false), [brightTop, goldSide]);
    hlMesh.position.y = HEIGHT.road + LIFT;
    hlMesh.castShadow = true;
    world.add(hlMesh);
    const sold = list.filter((p) => soldSet.has(p.no));
    if (sold.length) {
      hlSold = new THREE.Mesh(extrude(sold.map(asShape), 0.3, false), soldMat);
      hlSold.position.y = HEIGHT.road + LIFT + HEIGHT.plot + 0.05;
      hlSold.renderOrder = 2;
      world.add(hlSold);
    }
  }
  function select(p) {
    selMesh = drop(selMesh);
    if (pin) { world.remove(pin); pin = null; }
    if (!p) return;
    selMesh = new THREE.Mesh(extrude([asShape(p)], HEIGHT.plot, false), [
      new THREE.MeshStandardMaterial({ map: texture, roughness: 0.6, emissive: "#c9a35a", emissiveIntensity: 0.18 }),
      goldSide
    ]);
    selMesh.position.y = HEIGHT.road + 14;
    selMesh.castShadow = true;
    world.add(selMesh);
    const c = new THREE.Vector3(p.c[0] - cx, 0, p.c[1] - cy);
    pin = new THREE.Group();
    const head = new THREE.Mesh(new THREE.SphereGeometry(8, 24, 18), new THREE.MeshStandardMaterial({ color: "#d9b35f", roughness: 0.35, emissive: "#8a6414", emissiveIntensity: 0.5 }));
    head.position.y = 22;
    const tip = new THREE.Mesh(new THREE.ConeGeometry(5, 15, 16).rotateX(Math.PI), new THREE.MeshStandardMaterial({ color: "#d9b35f", roughness: 0.35, emissive: "#8a6414", emissiveIntensity: 0.5 }));
    tip.position.y = 12;
    const dotM = new THREE.Mesh(new THREE.TorusGeometry(10, 1.6, 10, 40).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: "#153256" }));
    dotM.position.set(0, 1, 0);
    pin.add(head, tip, dotM);
    pin.position.copy(c).setY(HEIGHT.road + 14 + HEIGHT.plot);
    pin.userData.baseY = pin.position.y;
    world.add(pin);
    // Fly to the plot, keeping the current viewing direction.
    stopSpin();
    const dir = camera.position.clone().sub(controls.target);
    const len = Math.min(dir.length(), 520);
    if (dir.y < len * 0.45) dir.y = len * 0.6;
    flyTo(c.clone().add(dir.setLength(len)), c, 1100);
  }

  /* ---------- Public API ---------- */
  return {
    filter,
    highlight,
    markSold,
    select,
    zoom(factor) {
      stopSpin();
      const dir = camera.position.clone().sub(controls.target);
      const len = THREE.MathUtils.clamp(dir.length() / factor, controls.minDistance, controls.maxDistance);
      flyTo(controls.target.clone().add(dir.setLength(len)), controls.target.clone(), 450);
    },
    reset() { flyTo(scaled(HOME), HOME.target); },
    top() { stopSpin(); flyTo(scaled(TOP), TOP.target); },
    toggleSpin() { controls.autoRotate = !controls.autoRotate; tween = null; return controls.autoRotate; },
    isSpinning: () => controls.autoRotate,
    setActive(on) { setRunning(on); if (on) resize(); },
    resize
  };
}
