import { byId } from "./common.js";

// ===== Elements =====
const stage = byId("stage");
const c_fw  = byId("c_fw");
const hl_p = byId("hl_p");  // <-- add this for the new slider
const ss_i    = byId("ss_i");    // already used for noise slider
const col_div = byId("col_div"); // LAST slider (Collectivity ↔ Diversity)

// which sprite file is currently used (or null for pure circles)
let currentFlowerSprite = null;   // e.g. "./sprites/flower1.svg"
let currentFruitSprite  = null;   // e.g. "./sprites/root3.svg"

// simple sprite size multipliers (you already increased sizes, keep these if you have them)
const FLOWER_SPRITE_SCALE = 1.4;
const FRUIT_SPRITE_SCALE  = 1.4;
// 🧬 sprite files (adjust the path if needed!)
const flowerSpriteUrls = [
  "./svg/flower1.svg",
  "./svg/flower2.svg",
  "./svg/flower3.svg",
  "./svg/flower4.svg",
  "./svg/flower5.svg",
];

const rootSpriteUrls = [
  "./svg/root1.svg",
  "./svg/root2.svg",
  "./svg/root3.svg",
  "./svg/root4.svg",
  "./svg/root5.svg",
];

const SVG_NS   = "http://www.w3.org/2000/svg";
const XLINK_NS = "http://www.w3.org/1999/xlink";

// ---- TUNING KNOBS ----
const UP_EMITTER_MIN = 3;   // fewest emitters along contour
const UP_EMITTER_MAX = 12;  // most emitters along contour

const BR_MIN = 1;           // branches per emitter (min)
const BR_MAX = 3;           // branches per emitter (max)

const SEG_MIN = 6;          // segments per branch (min)
const SEG_MAX = 8;         // segments per branch (max)

const STEP_MIN = 2;         // px per segment (min)
const STEP_MAX = 30;         // px per segment (max)

const GROW_MS_MIN = 800;    // how long to reveal a path (min)
const GROW_MS_MAX = 1600;   // (max). larger = slower growth

// helpers
const lerp    = (a, b, t) => a + (b - a) * t;
const clamp01 = (t)       => Math.max(0, Math.min(1, t));
// gentler curve so small slider moves don’t explode count
const easeIn  = (t)       => Math.pow(clamp01(t), 1.6);
// --- FLOWERS / ROOT FRUITS SETTINGS ---
const FLOWER_COUNT = 10;  // how many potential flower spots
const FRUIT_COUNT  = 10;  // how many potential fruit spots
const FLOWER_SIZE  = 12;   // circle radius (px)
const FRUIT_SIZE   = 15;

const flowerPositions = [
  { x: 74,  y: 79 },
  { x: 132, y: 72 },
  { x: 190, y: 66 },
  { x: 53,  y: 69 },
  { x: 158, y: 116 },
  { x: 111, y: 58 },
  { x: 202, y: 106 },
  { x: 99,  y: 122 },
  { x: 148, y: 36 },
  { x: 167, y: 86 }
];

const fruitPositions = [
  { x: 65,  y: 355 },
  { x: 117, y: 367 },
  { x: 169, y: 379 },
  { x: 91,  y: 392 },
  { x: 143, y: 405 },
  { x: 195, y: 379 },
  { x: 52,  y: 419 },
  { x: 104, y: 432 },
  { x: 156, y: 445 },
  { x: 208, y: 458 }
];



// ===== Inline SVG loader =====
async function inlineSVG(targetEl, url) {
  const res = await fetch(url, { cache: "no-cache" });
  if (!res.ok) throw new Error(`${url} → HTTP ${res.status}`);
  targetEl.innerHTML = await res.text();
  const svg = targetEl.querySelector("svg");
  if (!svg) throw new Error(`No <svg> in ${url}`);

  // Let CSS size it
  svg.removeAttribute("width");
  svg.removeAttribute("height");
  svg.style.display = "block";
  svg.setAttribute("preserveAspectRatio", "xMidYMid meet");

  return svg;
}

// ===== Helpers for mapping SVG coords to canvas coords =====
function svgToCanvas(svg, x, y) {
  const stageRect = stage.getBoundingClientRect();
  const svgRect   = svg.getBoundingClientRect();

  let vb = svg.viewBox && svg.viewBox.baseVal;
  if (!vb) {
    const [vx, vy, vw, vh] = (svg.getAttribute("viewBox") || "0 0 1 1")
      .trim().split(/\s+|,/).map(parseFloat);
    vb = { x: vx || 0, y: vy || 0, width: vw || 1, height: vh || 1 };
  }
  const sx = svgRect.width  / vb.width;
  const sy = svgRect.height / vb.height;

  return {
    x: (svgRect.left - stageRect.left) + (x - vb.x) * sx,
    y: (svgRect.top  - stageRect.top ) + (y - vb.y) * sy
  };
}

function samplePathPoints(pathEl, count = 5) {
  const len = pathEl.getTotalLength();
  const pts = [];
  for (let i = 0; i < count; i++) {
    const p = pathEl.getPointAtLength((i / (count - 1)) * len);
    pts.push({ x: p.x, y: p.y });
  }
  return pts;
}

// emitters along the contour for branches-up
function contourEmitters(contourPath, count) {
  const L = contourPath.getTotalLength();
  const pts = [];
  for (let i = 0; i < count; i++) {
    const p = contourPath.getPointAtLength((i / count) * L);
    pts.push({ __fake: true, __p: { x: p.x, y: p.y } });
  }
  return pts;
}

// Tip detection: supports circles or tiny paths named *_tip / *_x5F_tip
function getRefs(svg) {
  const contour = svg.querySelector("#contour");
  let tips = [
    ...svg.querySelectorAll('[id$="_tip"]'),
    ...svg.querySelectorAll('[id$="_x5F_tip"]')
  ];
  // Fallback: if no tips in file, use a few contour points
  if ((!tips || tips.length === 0) && contour) {
    const pts = samplePathPoints(contour, 5);
    tips = pts.map(p => ({ __fake: true, __p: p }));
  }
  return { contour, tips };
}

function getTipCanvasPoint(svg, el) {
  if (el.__fake) return svgToCanvas(svg, el.__p.x, el.__p.y);
  const tag = el.tagName.toLowerCase();
  if (tag === "circle") {
    const cx = parseFloat(el.getAttribute("cx"));
    const cy = parseFloat(el.getAttribute("cy"));
    return svgToCanvas(svg, cx, cy);
  }
  if (typeof el.getTotalLength === "function") {
    const L  = el.getTotalLength();
    const pt = el.getPointAtLength(L * 0.5);
    return svgToCanvas(svg, pt.x, pt.y);
  }
  const bb = el.getBBox();
  return svgToCanvas(svg, bb.x + bb.width / 2, bb.y + bb.height / 2);
}

// ===== FX layer (SVG) for branches/roots =====
const fxSVG = byId("fx-svg");

// Directional growth generator
// dir = "up" (negative y bias) or "down" (positive y bias)
function growFromTipsDirectional(svg, tips, strength, dir, opts = {}) {
  if (!tips || tips.length === 0 || strength <= 0) return;

  const sr = stage.getBoundingClientRect();
  const cx = sr.width * 0.5, cy = sr.height * 0.5;
  const branchesPerTip = Math.floor(opts.branchesPerTip ?? (6 + 12 * strength));
  const segs            = Math.floor(opts.segs ?? (7 + 10 * strength));
  const stepBase        = opts.stepBase ?? (6 + 10 * strength);
  const wobbleScale     = opts.wobbleScale ?? (0.6 + 0.6 * strength);

  // how much of each branch is visible (0..1); default: tie to strength
  const visibleFactor   = clamp01(opts.visibleFactor ?? strength);

  const dirSign = (dir === "down") ? 1 : -1;
  const dirBias = 0.7;

  for (const t of tips) {
    const E = getTipCanvasPoint(svg, t);

    for (let b = 0; b < branchesPerTip; b++) {
      let x = E.x, y = E.y;
      let ang = Math.atan2(y - cy, x - cx);
      ang = ang * (1 - dirBias) + (Math.PI / 2 * dirSign) * dirBias;

      let d = `M ${x.toFixed(1)} ${y.toFixed(1)}`;
      for (let s = 0; s < segs; s++) {
        const step = stepBase;
        const wob  = (Math.random() - 0.5) * step * wobbleScale;
        x += Math.cos(ang) * step + wob * 0.35;
        y += Math.sin(ang) * step + wob * 0.35;
        d += ` L ${x.toFixed(1)} ${y.toFixed(1)}`;
        ang += (Math.random() - 0.5) * 0.22;
      }

      const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
      path.setAttribute("d", d);
      path.setAttribute("fill", "none");
      path.setAttribute("stroke", "#fff");
      path.setAttribute("stroke-width", "1");
      path.setAttribute("opacity", "0.95");
      fxSVG.appendChild(path);

      // --- slider-driven length (no time animation) ---
      const total = path.getTotalLength();
      path.style.strokeDasharray  = total;
      // visibleFactor 0 → nothing, 1 → full branch
      path.style.strokeDashoffset = total * (1 - visibleFactor);

    }
  }
}

// ===== State =====
let handUpSVG, handDownSVG, upRefs, downRefs;

// create once, invisible at start
// === FLOWER & FRUIT GENERATOR (persistent) ===
const flowerCircles = [];
const fruitCircles  = [];

// create once, invisible at start
function initCircles() {
  const flowerGroup = document.createElementNS(SVG_NS, "g");
  flowerGroup.id = "set-flower";
  const fruitGroup  = document.createElementNS(SVG_NS, "g");
  fruitGroup.id = "set-fruit";
  fxSVG.append(flowerGroup, fruitGroup);

  // helper to add a sprite image for a circle
  function attachSprite(circle, type) {
    const cx = parseFloat(circle.getAttribute("cx"));
    const cy = parseFloat(circle.getAttribute("cy"));
    const r  = parseFloat(circle.getAttribute("r")) || 8;
    const size = r * 2.4; // slightly larger than circle

    const img = document.createElementNS(SVG_NS, "image");
    img.setAttribute("x", (cx - size / 2).toFixed(1));
    img.setAttribute("y", (cy - size / 2).toFixed(1));
    img.setAttribute("width",  size.toFixed(1));
    img.setAttribute("height", size.toFixed(1));
    img.setAttribute("preserveAspectRatio", "xMidYMid meet");
    img.setAttribute("opacity", "0");
    img.style.pointerEvents = "none";
    img.dataset.type = type; // "flower" or "fruit"
    fxSVG.appendChild(img);

    // link sprite to circle
    circle.__sprite = img;
  }

  // FLOWERS (top)
  // FLOWERS (top)
  for (const pos of flowerPositions) {
    const c = document.createElementNS(SVG_NS, "circle");
    c.setAttribute("cx", pos.x);
    c.setAttribute("cy", pos.y);
    c.setAttribute("r", FLOWER_SIZE);
    c.setAttribute("fill", "#fff");
    c.style.transformOrigin = `${pos.x}px ${pos.y}px`;
    c.style.transform = "scale(0)";

    // 👇 random base tilt: -45..+45 degrees
    c.__baseRot = (Math.random() * 90) - 45;

    flowerGroup.appendChild(c);
    flowerCircles.push(c);

    attachSprite(c, "flower");
  }

  // FRUITS / ROOTS (bottom)
  // FRUITS / ROOTS (bottom)
  for (const pos of fruitPositions) {
    const c = document.createElementNS(SVG_NS, "circle");
    c.setAttribute("cx", pos.x);
    c.setAttribute("cy", pos.y);
    c.setAttribute("r", FRUIT_SIZE);
    c.setAttribute("fill", "#fff");
    c.style.transformOrigin = `${pos.x}px ${pos.y}px`;
    c.style.transform = "scale(0)";

    // 👇 random base tilt for roots: -45..+45 degrees
    c.__baseRot = (Math.random() * 90) - 45;

    fruitGroup.appendChild(c);
    fruitCircles.push(c);

    attachSprite(c, "fruit");
}

}

function ensureSpriteForCircle(circle, kind) {
  // kind is "flower" or "fruit"
  const spritePath = (kind === "flower") ? currentFlowerSprite : currentFruitSprite;

  // If this mode is "circle only", remove sprite if exists and bail
  if (!spritePath) {
    if (circle.__sprite) {
      circle.__sprite.remove();
      circle.__sprite = null;
    }
    // pure-circle mode: make sure dot is visible again
    circle.setAttribute("fill", "#fff");
    circle.removeAttribute("stroke");
    return;
  }

    // base geometry
  const cx = parseFloat(circle.getAttribute("cx"));
  const cy = parseFloat(circle.getAttribute("cy"));
  const r  = parseFloat(circle.getAttribute("r"));

  const scale = (kind === "flower") ? FLOWER_SPRITE_SCALE : FRUIT_SPRITE_SCALE;
  const size = r * 2 * scale;
  const x = cx - size / 2;
  const y = cy - size / 2;

  // create sprite <image> if needed
  if (!circle.__sprite) {
    const g = circle.parentNode; // flowerGroup or fruitGroup

    const img = document.createElementNS(SVG_NS, "image");
    img.setAttribute("preserveAspectRatio", "xMidYMid meet");
    img.style.pointerEvents = "none";
    g.appendChild(img);

    circle.__sprite = img;
  }

  const img = circle.__sprite;
  img.setAttribute("x", x);
  img.setAttribute("y", y);
  img.setAttribute("width",  size);
  img.setAttribute("height", size);
  img.setAttribute("href", spritePath);
  img.setAttributeNS(XLINK_NS, "href", spritePath);

  // ✅ apply base rotation + whatever transform slider 2 gave the circle
  const origin   = circle.style.transformOrigin || `${cx}px ${cy}px`;
  const baseRot  = circle.__baseRot || 0;                 // works for flowers *and* fruits
  const tfCircle = circle.style.transform || "scale(0)";
  const tfSprite = `rotate(${baseRot}deg) ${tfCircle}`;

  img.style.transformOrigin = origin;
  img.style.transform       = tfSprite;
  img.style.opacity         = "1";

  // hide the base circle so only the sprite is visible
  circle.setAttribute("fill", "none");
  circle.setAttribute("stroke", "none");
}




function updateFlowerFruitAnimation(v) {
  const t = Math.abs(v) / 100; // 0..1
  const count = Math.round(t * 10);

    if (v < 0) {
    // 🌸 show flowers (top)
    for (let i = 0; i < flowerCircles.length; i++) {
      const el = flowerCircles[i];
      const visible = i < count;
      const scale = visible ? 1 : 0;
      const rot = visible ? ` rotate(${v * 1.8}deg)` : "";
      const tf = `scale(${scale})${rot}`;

      el.style.transform = tf;
      el.style.transition = "transform 0.25s ease-out";

      if (el.__sprite) {
        const base = el.__baseRot || 0;
        const tfSprite = `rotate(${base}deg) ${tf}`;

        el.__sprite.style.transformOrigin = el.style.transformOrigin;
        el.__sprite.style.transform = tfSprite;
        el.__sprite.style.transition = "transform 0.25s ease-out";
      }
    }

    // hide fruits
    for (const el of fruitCircles) {
      el.style.transform = "scale(0)";
      if (el.__sprite) el.__sprite.style.transform = "scale(0)";
    }

    } else if (v > 0) {
    // 🍎 show fruits (bottom)
    for (let i = 0; i < fruitCircles.length; i++) {
      const el = fruitCircles[i];
      const visible = i < count;
      const scale = visible ? 1 : 0;
      const rot = visible ? ` rotate(${-v * 1.8}deg)` : "";
      const tf = `scale(${scale})${rot}`;

      el.style.transform = tf;
      el.style.transition = "transform 0.25s ease-out";

      if (el.__sprite) {
        const base = el.__baseRot || 0;
        const tfSprite = `rotate(${base}deg) ${tf}`;

        el.__sprite.style.transformOrigin = el.style.transformOrigin;
        el.__sprite.style.transform = tfSprite;
        el.__sprite.style.transition = "transform 0.25s ease-out";
      }
    }


    // hide flowers
    for (const el of flowerCircles) {
      el.style.transform = "scale(0)";
      if (el.__sprite) el.__sprite.style.transform = "scale(0)";
    }

  } else {
    // reset
    for (const el of [...flowerCircles, ...fruitCircles]) {
      el.style.transform = "scale(0)";
      if (el.__sprite) el.__sprite.style.transform = "scale(0)";
    }
  }
}



function updateShapeLibrary(v) {
  const level = Math.round(+v);  // ensure integer -6..6

  // --- helper: hide all sprites & restore solid circles ---
  function resetAllSprites() {
    [...flowerCircles, ...fruitCircles].forEach(circle => {
      if (circle.__sprite) {
        circle.__sprite.setAttribute("opacity", "0");
      }
      circle.setAttribute("fill", "#fff");
    });
  }

  // --- helper: apply one sprite URL to a circle set ---
  function applySingleSpriteSet(circles, url) {
    circles.forEach(circle => {
      const sprite = circle.__sprite;
      if (!sprite) return;

      // if circle is invisible (scale(0)), keep sprite hidden
      const isVisible = !circle.style.transform.includes("scale(0)");
      if (!isVisible) {
        sprite.setAttribute("opacity", "0");
        circle.setAttribute("fill", "#fff");
        return;
      }

      sprite.setAttributeNS(XLINK_NS, "href", url);
      sprite.setAttribute("opacity", "1");
      // hide circle fill so sprite is clean
      circle.setAttribute("fill", "none");
    });
  }

  // --- centre band: -1, 0, +1 → just plain circles ---
  if (level >= -1 && level <= 1) {
    resetAllSprites();
    return;
  }

  // --- LEFT side: flowers only (-6..-2) ---
  if (level < -1) {
    resetAllSprites(); // start from clean state

    // map -6..-2 → 0..4
    const idx = level + 6; // -6→0, -5→1, -4→2, -3→3, -2→4
    const clampedIdx = Math.max(0, Math.min(flowerSpriteUrls.length - 1, idx));
    const url = flowerSpriteUrls[clampedIdx];

    applySingleSpriteSet(flowerCircles, url);
    // fruits remain plain circles
    return;
  }

  // --- RIGHT side: roots only (+2..+6) ---
  if (level > 1) {
    resetAllSprites();

    // map 2..6 → 0..4
    const idx = level - 2; // 2→0, 3→1, 4→2, 5→3, 6→4
    const clampedIdx = Math.max(0, Math.min(rootSpriteUrls.length - 1, idx));
    const url = rootSpriteUrls[clampedIdx];

    applySingleSpriteSet(fruitCircles, url);
    // flowers remain plain circles
    return;
  }
}



// ===== Boot =====
window.addEventListener("DOMContentLoaded", async () => {
  handUpSVG   = await inlineSVG(byId("handUpWrap"),   "./hands/hand_up.svg");
  handDownSVG = await inlineSVG(byId("handDownWrap"), "./hands/hand_down.svg");

  upRefs   = getRefs(handUpSVG);
  downRefs = getRefs(handDownSVG);

  // Make #fx-svg's coordinate system match the stage pixels
  const r = stage.getBoundingClientRect();
  fxSVG.setAttribute("viewBox", `0 0 ${Math.round(r.width)} ${Math.round(r.height)}`);
  fxSVG.setAttribute("width",  Math.round(r.width));
  fxSVG.setAttribute("height", Math.round(r.height));
  fxSVG.setAttribute("preserveAspectRatio", "none");


  initCircles();

  // CONTROL–FREE WILL slider
  c_fw.addEventListener("input", () => {
    const v = +c_fw.value;              // -100..100
    const t = easeIn(Math.abs(v) / 100); // eased 0..1
    // Instead of fxSVG.innerHTML = "";
// remove only generated branch paths
fxSVG.querySelectorAll("path").forEach(el => el.remove());


    if (v < 0 && upRefs?.contour) {
      // LEFT → branches UP from many points along upper hand contour
      const emitCount = Math.round(lerp(UP_EMITTER_MIN, UP_EMITTER_MAX, t));
      const emitters  = contourEmitters(upRefs.contour, emitCount);

      growFromTipsDirectional(handUpSVG, emitters, t, "up", {
        branchesPerTip: Math.round(lerp(BR_MIN,  BR_MAX,  t)),
        segs:           Math.round(lerp(SEG_MIN, SEG_MAX, t)),
        stepBase:       lerp(STEP_MIN, STEP_MAX, t),
        wobbleScale:    0.5 + 0.4 * t,
        visibleFactor:  t
      });

    } else if (v > 0 && downRefs?.tips?.length) {
      // RIGHT → roots DOWN from fingertip tips (as before)
      const strength = Math.abs(v) / 100;
      growFromTipsDirectional(handDownSVG, downRefs.tips, strength, "down", {
        visibleFactor: strength * 50,
        branchesPerTip: Math.round(lerp(1, 1, strength)),
        segs:           Math.round(lerp(1, 30, strength)),
        stepBase:       lerp(4, 4, strength),
        // durationMs:     Math.round(lerp(700, 1200, strength))
      });
    }
    // v === 0 → nothing
  });
  // CONTROL — HOME LAND / PLANET
hl_p.addEventListener("input", () => {
  const v = +hl_p.value;
  updateFlowerFruitAnimation(v);
});

col_div.addEventListener("input", () => {
  const v = +col_div.value;   // -6..6

  // default: circles only
  currentFlowerSprite = null;
  currentFruitSprite  = null;

  if (v <= -2) {
    // map -6..-2 → 0..4
    const idx = Math.max(0, Math.min(flowerSpriteUrls.length - 1, Math.abs(v) - 2));
    currentFlowerSprite = flowerSpriteUrls[idx];
  } else if (v >= 2) {
    // map 2..6 → 0..4
    const idx = Math.max(0, Math.min(rootSpriteUrls.length - 1, v - 2));
    currentFruitSprite = rootSpriteUrls[idx];
  }
  // -1,0,1 => stay circles

  // ✅ IMPORTANT: update *all* circles, not just ones currently visible
  flowerCircles.forEach(c => ensureSpriteForCircle(c, "flower"));
  fruitCircles.forEach(c  => ensureSpriteForCircle(c, "fruit"));

  // slider 2 will continue to control scale/rotation,
  // and because sprites now exist for all circles, new ones will NOT fall back to plain circles
});



// ===== SLIDER 3 — "Self-sufficiency ↔ Interaction" =====
// === Organic contour animation (reversible + visible stroke) ===

let contourAnimFrame;
let contourStrength = 0;      // actual animated value
let targetStrength = 0;       // desired strength from slider
let activeDir = null;
let activeContour = null;
let t = 0;

const NOISE_POINTS = 1000;
const NOISE_AMPL_MAX = 4;
const NOISE_SPEED = 0.0001;
const NOISE_FREQUENCY = 0.3;

function sampleContourPoints(pathEl, count = 80) {
  const len = pathEl.getTotalLength();
  const pts = [];
  for (let i = 0; i <= count; i++) {
    const p = pathEl.getPointAtLength((i / count) * len);
    pts.push({ x: p.x, y: p.y });
  }
  return pts;
}

function buildNoisyPath(pts, amplitude, time, freq) {
  const d = [];
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const nx = p.x + Math.sin(i * freq + time * 0.002) * amplitude;
    const ny = p.y + Math.cos(i * freq * 1.3 - time * 0.002) * amplitude;
    d.push(`${i === 0 ? "M" : "L"} ${nx.toFixed(1)} ${ny.toFixed(1)}`);
  }
  return d.join(" ");
}

// --- persistent loop (runs once) ---
function animateOrganicContourLoop() {
  if (!activeContour) return;
  contourStrength += (targetStrength - contourStrength) * 0.15;

  const amp = NOISE_AMPL_MAX * contourStrength;
  const pulse = 1 + 0.3 * Math.sin(t * 0.5);
  const noisyD = buildNoisyPath(activeContour.__origPts, amp, t, NOISE_FREQUENCY);
  activeContour.setAttribute("d", noisyD);

  // make stroke visibly depend on strength
  const width = 1 + 6 * contourStrength * pulse;  // 1 → 4px range
  activeContour.style.strokeWidth = `${width.toFixed(2)}px`;
  activeContour.style.stroke = "#fff";
  activeContour.style.opacity = 0.95;
  activeContour.removeAttribute("vector-effect");

  t += NOISE_SPEED * 1000;
  contourAnimFrame = requestAnimationFrame(animateOrganicContourLoop);
}

// --- handle slider input ---
ss_i.addEventListener("input", () => {
  const v = +ss_i.value; // -100..100
  targetStrength = Math.abs(v) / 100;

  const newDir = v < 0 ? "up" : "down";

  // Reset if near zero
// Smooth reset when slider crosses the center
if (Math.abs(v) < 2) {
  targetStrength = 0;

  // Fully reset both contours (up + down)
  [upRefs?.contour, downRefs?.contour].forEach(contour => {
    if (contour && contour.__origD) {
      contour.setAttribute("d", contour.__origD);
      contour.style.strokeWidth = "1px";
    }
  });

  // stop animation completely
  cancelAnimationFrame(contourAnimFrame);
  activeContour = null;
  activeDir = null;
  return;
}

  // Switch direction if needed
  if (newDir !== activeDir) {
    activeDir = newDir;
    const refs = newDir === "up" ? upRefs : downRefs;
    const contour = refs.contour;
    if (!contour) return;
    if (!contour.__origPts) {
      contour.__origPts = sampleContourPoints(contour, NOISE_POINTS);
      contour.__origD = contour.getAttribute("d");
    }
    activeContour = contour;
    cancelAnimationFrame(contourAnimFrame);
    t = 0;
    animateOrganicContourLoop();
  }
});


// --- listen to slider changes ---
ss_i.addEventListener("input", () => {
  const v = +ss_i.value; // -100..100
  const strength = Math.abs(v) / 100;

  // Direction choice
  const newDir = v < 0 ? "up" : "down";

  // Stop if slider is near 0 → smooth back to original
  if (Math.abs(v) < 2) {
    cancelAnimationFrame(contourAnimFrame);
    contourStrength = 0;

    const refs = activeDir ? (activeDir === "up" ? upRefs : downRefs) : null;
    if (refs?.contour?.__origD) {
      refs.contour.setAttribute("d", refs.contour.__origD);
      refs.contour.setAttribute("stroke-width", "1");
    }
    activeDir = null;
    return;
  }

  if (newDir !== activeDir) {
    activeDir = newDir;
  }

  // Animate and update live as user slides
  animateOrganicContour(
    newDir === "up" ? handUpSVG : handDownSVG,
    strength,
    newDir
  );
});


});
