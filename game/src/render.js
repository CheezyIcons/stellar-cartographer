// Stellar Cartographer — drawing only: the world's state and the current screen in,
// pixels out. The 1280x720 playfield is scaled to fit the window and centred; the space
// backdrop (layered nebulae, dust band, stars, vignette) is painted once into a buffer and
// reused every frame, and runs on past the playfield so the window has no flat margins.
// Every planet is a lit sphere built once as a sprite (scrolling surface texture + a
// light/shadow overlay + an atmosphere glow), so the chart reads as real places in one
// frame; the ship is one recognisable silhouette with an engine flame and a glow.

import { FIELD, FONT, PALETTE } from './config.js';
import { t } from './strings.js';

export const SCREEN_TITLE = 'title';
export const SCREEN_PLAY = 'play';
export const SCREEN_PAUSED = 'paused';
export const SCREEN_OVER = 'over';
export const SCREEN_BYE = 'bye';

// The log panel sits top-right and must end above Hành Tinh Tím (and its scan labels).
// Nâu's floor is 14px for every label, so the panel is taller than the old 13px one:
// only the newest discovery gets the full card (name + reward + one find line, 54px),
// the other eight are one compact row each at a 21px line height. Nine entries then
// take 38 + 54 + 8 + 8*21 = 268px, so the panel ends at y=330 — clear of Hành Tinh
// Tím's "KHÁM PHÁ!" call-out (top ~343) even when it is the ninth and last discovery.
// The log starts at y=62, 4px under the score panel, so score + log read as one
// top-right HUD cluster.
const LOG = { x: 1010, y: 62, w: 254, entryH: 54, detailed: 1, rowH: 21 };
const MINIMAP = { x: 24, y: 612, w: 180, h: 90 };
/** The title screen's "Cách chơi" pill, in field coordinates; set by drawTitle each
 * frame it runs, cleared otherwise, so a stale rect never answers clicks. */
let titleHowToRect = null;
const TAU = Math.PI * 2;
/** Sprites are painted at this many pixels per field unit, so they stay crisp when scaled up. */
const SS = 2;
/** The ship is drawn this much larger than its collision circle: 2.1x linear makes the
 * hull ~1% of the screen (Nâu: the 1.3x ship was ~0.4% and sank into the background),
 * so the ship is the brightest, biggest thing a player looks for. Collision stays 17. */
const SHIP_SCALE = 2.1;

const PLANET_COLORS = {
  moon: { base: '#b8bcc4', dark: '#7d838e', light: '#e8ebf0', air: '#cfd8ee' },
  desert: { base: '#d9a75e', dark: '#a67c3a', light: '#f0cf96', air: '#ffd9a0' },
  green: { base: '#46a85c', dark: '#2a743a', light: '#9be08f', air: '#8dffb0' },
  ice: { base: '#a8d8ea', dark: '#6fa8c4', light: '#eaf7ff', air: '#bfeaff' },
  ringed: { base: '#e08a4d', dark: '#b25f2c', light: '#f7c489', air: '#ffc68a' },
  lava: { base: '#6e2218', dark: '#3a0f0a', light: '#ff7a3c', air: '#ff6a2a' },
  ocean: { base: '#2f6fb3', dark: '#1d4a7d', light: '#7ab8e8', air: '#6fc0ff' },
  comet: { base: '#cfe3f0', dark: '#8fb3cc', light: '#ffffff', air: '#d8f0ff' },
  violet: { base: '#8a5fc0', dark: '#5a3a8c', light: '#c09df0', air: '#c79bff' },
};

/** Deterministic pseudo-random from a seed in [0,1): the same seed always paints the same sky and surfaces. */
function seeded(seed, n) {
  let a = Math.floor(seed * 4294967296) | 0;
  const out = [];
  for (let i = 0; i < n; i += 1) {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    out.push(((t ^ (t >>> 14)) >>> 0) / 4294967296);
  }
  return out;
}

function rgba(hex, alpha) {
  const n = Number.parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.ceil(w));
  c.height = Math.max(1, Math.ceil(h));
  return c;
}

// ---------- sprites, painted once ----------

/** A planet's three layers: a horizontally tiling surface strip, the light/shadow overlay, the glow. */
function buildPlanetSprite(planet) {
  const r = planet.r;
  const c = PLANET_COLORS[planet.type];
  const P = Math.round(r) * 4;
  const H = r * 2;
  const tex = makeCanvas(P * SS, H * SS);
  const g = tex.getContext('2d');
  g.scale(SS, SS);
  const rnd = seeded(planet.surface, 220);
  let ri = 0;
  const R = () => rnd[(ri++) % rnd.length];

  const base = g.createLinearGradient(0, 0, 0, H);
  base.addColorStop(0, c.light);
  base.addColorStop(0.35, c.base);
  base.addColorStop(1, c.dark);
  g.fillStyle = base;
  g.fillRect(0, 0, P, H);

  const dot = (x, y, rad) => {
    for (const dx of [-P, 0, P]) {
      g.beginPath();
      g.arc(x + dx, y, rad, 0, TAU);
      g.fill();
    }
  };
  /** A wavy horizontal band that tiles: whole numbers of cycles across the strip. */
  const band = (y0, thick, amp, cycles, phase, color, alpha) => {
    g.globalAlpha = alpha;
    g.fillStyle = color;
    g.beginPath();
    for (let x = 0; x <= P; x += 4) {
      const y = y0 + Math.sin((x / P) * TAU * cycles + phase) * amp;
      if (x === 0) g.moveTo(x, y);
      else g.lineTo(x, y);
    }
    for (let x = P; x >= 0; x -= 4) {
      g.lineTo(x, y0 + thick + Math.sin((x / P) * TAU * cycles + phase + 0.8) * amp);
    }
    g.closePath();
    g.fill();
    g.globalAlpha = 1;
  };
  /** A wavy line that tiles, stroked with each of `styles` ([width, colour]) in turn. */
  const vein = (y0, a1, c1, p1, a2, c2, p2, styles, dash) => {
    g.lineCap = 'round';
    g.lineJoin = 'round';
    g.setLineDash(dash || []);
    for (const [width, color] of styles) {
      g.lineWidth = width;
      g.strokeStyle = color;
      g.beginPath();
      for (let x = -4; x <= P + 4; x += 3) {
        const k = (x / P) * TAU;
        const y = y0 + Math.sin(k * c1 + p1) * a1 + Math.sin(k * c2 + p2) * a2;
        if (x === -4) g.moveTo(x, y);
        else g.lineTo(x, y);
      }
      g.stroke();
    }
    g.setLineDash([]);
  };

  if (planet.type === 'moon') {
    g.fillStyle = rgba(c.dark, 0.38);
    for (let i = 0; i < 6; i += 1) dot(R() * P, R() * H, r * (0.25 + R() * 0.3));
    for (let i = 0; i < 16; i += 1) {
      const x = R() * P;
      const y = H * (0.08 + R() * 0.84);
      const rad = r * (0.06 + R() * 0.13);
      g.fillStyle = rgba('#5d636e', 0.85);
      dot(x, y, rad);
      g.fillStyle = rgba('#eef1f6', 0.35);
      dot(x + rad * 0.28, y + rad * 0.28, rad * 0.78);
      g.fillStyle = rgba('#8d939e', 1);
      dot(x + rad * 0.08, y + rad * 0.08, rad * 0.7);
    }
  } else if (planet.type === 'desert') {
    const tones = ['#f3d7a0', '#b98a45', '#e9c184', '#a87a38', '#f0cf96', '#c2934e', '#e2b672'];
    for (let i = 0; i < 9; i += 1) {
      band(H * (0.04 + i * 0.105), H * (0.04 + R() * 0.05), r * (0.05 + R() * 0.07), 2 + (i % 3), R() * TAU, tones[i % tones.length], 0.45);
    }
    g.fillStyle = rgba('#8a602a', 0.35);
    for (let i = 0; i < 5; i += 1) dot(R() * P, H * (0.2 + R() * 0.6), r * (0.08 + R() * 0.1));
  } else if (planet.type === 'green') {
    g.fillStyle = '#2f8f8a';
    g.globalAlpha = 0.55;
    g.fillRect(0, 0, P, H);
    g.globalAlpha = 1;
    for (let i = 0; i < 7; i += 1) {
      const x = R() * P;
      const y = H * (0.15 + R() * 0.7);
      g.fillStyle = '#2f8a44';
      for (let k = 0; k < 5; k += 1) dot(x + (R() - 0.5) * r * 0.7, y + (R() - 0.5) * r * 0.5, r * (0.16 + R() * 0.2));
      g.fillStyle = '#5fc46a';
      for (let k = 0; k < 3; k += 1) dot(x + (R() - 0.5) * r * 0.5, y + (R() - 0.5) * r * 0.35, r * (0.08 + R() * 0.1));
      g.fillStyle = rgba('#d8ffb0', 0.9);
      for (let k = 0; k < 3; k += 1) dot(x + (R() - 0.5) * r * 0.6, y + (R() - 0.5) * r * 0.4, r * 0.03);
    }
    for (let i = 0; i < 5; i += 1) {
      vein(H * (0.14 + i * 0.18), r * 0.05, 2, R() * TAU, r * 0.03, 5, R() * TAU, [[r * 0.07, 'rgba(255,255,255,0.5)']], [r * (0.5 + R() * 0.5), r * (0.5 + R() * 0.6)]);
    }
  } else if (planet.type === 'ice') {
    band(-H * 0.05, H * 0.2, r * 0.05, 3, R() * TAU, '#ffffff', 0.95);
    band(H * 0.84, H * 0.25, r * 0.05, 4, R() * TAU, '#ffffff', 0.95);
    band(H * 0.42, H * 0.1, r * 0.06, 2, R() * TAU, '#d6f0fb', 0.6);
    for (let i = 0; i < 7; i += 1) {
      vein(H * (0.2 + R() * 0.6), r * 0.12, 1 + (i % 3), R() * TAU, r * 0.05, 6, R() * TAU, [[1.6, rgba('#4f8fb0', 0.75)], [0.7, 'rgba(255,255,255,0.7)']], [r * (0.4 + R() * 0.8), r * (0.3 + R() * 0.9)]);
    }
  } else if (planet.type === 'ringed') {
    const tones = ['#f9d3a0', '#e39a5c', '#c8703a', '#f1b678', '#b9602c', '#eaa665', '#d48447', '#f6c890', '#c27238', '#e9a86a'];
    let y = 0;
    for (let i = 0; y < H; i += 1) {
      const thick = H * (0.05 + R() * 0.07);
      band(y, thick, r * 0.025, 3 + (i % 3), R() * TAU, tones[i % tones.length], 0.7);
      y += thick * 0.92;
    }
    g.fillStyle = '#a8481f';
    g.beginPath();
    g.ellipse(P * 0.3, H * 0.62, r * 0.26, r * 0.13, 0, 0, TAU);
    g.fill();
    g.strokeStyle = rgba('#ffd9a8', 0.8);
    g.lineWidth = 1.4;
    g.stroke();
  } else if (planet.type === 'lava') {
    g.fillStyle = rgba('#2a0a07', 0.6);
    for (let i = 0; i < 14; i += 1) dot(R() * P, R() * H, r * (0.14 + R() * 0.22));
    const hot = [[r * 0.2, 'rgba(255, 80, 20, 0.28)'], [r * 0.09, '#ff6a26'], [r * 0.04, '#ffd27a']];
    for (let i = 0; i < 6; i += 1) {
      vein(H * (0.12 + i * 0.155), r * (0.1 + R() * 0.1), 1 + (i % 3), R() * TAU, r * 0.07, 4 + (i % 2), R() * TAU, hot, [r * (0.7 + R() * 0.9), r * (0.12 + R() * 0.3)]);
    }
    for (let i = 0; i < 9; i += 1) {
      const x = R() * P;
      const y = H * (0.15 + R() * 0.7);
      g.fillStyle = 'rgba(255, 110, 30, 0.35)';
      dot(x, y, r * 0.12);
      g.fillStyle = '#ffb347';
      dot(x, y, r * 0.055);
    }
  } else if (planet.type === 'ocean') {
    const tones = ['#4f95d8', '#245a9a', '#63a9e6', '#2a66ad'];
    for (let i = 0; i < 7; i += 1) {
      band(H * (0.06 + i * 0.135), H * (0.05 + R() * 0.05), r * 0.07, 2 + (i % 2), R() * TAU, tones[i % tones.length], 0.42);
    }
    g.fillStyle = rgba('#7ee0c8', 0.8);
    for (let i = 0; i < 6; i += 1) dot(R() * P, H * (0.25 + R() * 0.5), r * (0.03 + R() * 0.05));
    for (let i = 0; i < 6; i += 1) {
      vein(H * (0.14 + i * 0.15), r * 0.1, 2, R() * TAU, r * 0.05, 5, R() * TAU, [[r * 0.13, 'rgba(255,255,255,0.22)'], [r * 0.06, 'rgba(255,255,255,0.8)']], [r * (0.5 + R() * 0.7), r * (0.4 + R() * 0.7)]);
    }
  } else if (planet.type === 'violet') {
    g.fillStyle = rgba(c.dark, 0.55);
    for (let i = 0; i < 10; i += 1) dot(R() * P, R() * H, r * (0.16 + R() * 0.2));
    for (let i = 0; i < 4; i += 1) {
      vein(H * (0.2 + i * 0.2), r * 0.12, 2 + (i % 2), R() * TAU, r * 0.05, 5, R() * TAU, [[r * 0.1, 'rgba(255, 150, 240, 0.25)'], [r * 0.035, 'rgba(255, 200, 250, 0.85)']], [r * (0.5 + R() * 0.6), r * (0.4 + R() * 0.6)]);
    }
    for (let i = 0; i < 16; i += 1) {
      const x = R() * P;
      const y = H * (0.1 + R() * 0.8);
      const s = r * (0.05 + R() * 0.07);
      for (const dx of [-P, 0, P]) {
        g.fillStyle = 'rgba(230, 205, 255, 0.28)';
        g.beginPath();
        g.arc(x + dx, y, s * 1.9, 0, TAU);
        g.fill();
        g.fillStyle = '#f1e2ff';
        g.beginPath();
        g.moveTo(x + dx, y - s * 1.3);
        g.lineTo(x + dx + s * 0.7, y);
        g.lineTo(x + dx, y + s * 1.3);
        g.lineTo(x + dx - s * 0.7, y);
        g.closePath();
        g.fill();
      }
    }
  } else if (planet.type === 'comet') {
    g.fillStyle = rgba(c.dark, 0.7);
    for (let i = 0; i < 9; i += 1) dot(R() * P, R() * H, r * (0.1 + R() * 0.14));
    g.fillStyle = 'rgba(255,255,255,0.5)';
    for (let i = 0; i < 8; i += 1) dot(R() * P, R() * H, r * (0.05 + R() * 0.07));
  }

  // Light from the upper left, Nâu's sphere formula: one radial gradient whose centre
  // sits 0.55r toward the light and whose radius is 1.75r — warm bright at 0, the base
  // colour showing through at 0.38, a cool dark core at 0.72, deep shadow at 1. A
  // second gradient paints only the thin bright rim on the lit side (transparent at
  // 0.9r, rim colour at 1.14r). No flat black outline: light and shadow separate the
  // sphere from the sky.
  const pad = 3;
  const S = r * 2 + pad * 2;
  const shade = makeCanvas(S * SS, S * SS);
  const s = shade.getContext('2d');
  s.scale(SS, SS);
  const cx = S / 2;
  const cy = S / 2;
  s.save();
  s.beginPath();
  s.arc(cx, cy, r, 0, TAU);
  s.clip();
  let gr = s.createRadialGradient(cx - r * 0.55, cy - r * 0.55, 0, cx - r * 0.55, cy - r * 0.55, r * 1.75);
  gr.addColorStop(0, 'rgba(255, 238, 200, 0.55)');
  gr.addColorStop(0.38, 'rgba(255, 255, 255, 0)');
  gr.addColorStop(0.72, 'rgba(8, 12, 30, 0.5)');
  gr.addColorStop(1, 'rgba(2, 3, 12, 0.88)');
  s.fillStyle = gr;
  s.fillRect(0, 0, S, S);
  gr = s.createRadialGradient(cx - r * 0.16, cy - r * 0.16, r * 0.9, cx - r * 0.16, cy - r * 0.16, r * 1.14);
  gr.addColorStop(0, rgba(c.air, 0));
  gr.addColorStop(1, rgba(c.air, 0.7));
  s.fillStyle = gr;
  s.fillRect(0, 0, S, S);
  s.restore();

  // Atmosphere, painted before the body: 0.9r at alpha 0.3 fading to nothing at 1.35r.
  const G = r * 2.7;
  const glow = makeCanvas(G * SS, G * SS);
  const q = glow.getContext('2d');
  q.scale(SS, SS);
  gr = q.createRadialGradient(G / 2, G / 2, r * 0.9, G / 2, G / 2, r * 1.35);
  gr.addColorStop(0, rgba(c.air, 0.3));
  gr.addColorStop(1, rgba(c.air, 0));
  q.fillStyle = gr;
  q.fillRect(0, 0, G, G);

  return { tex, shade, glow, P, H, S, G, speed: 2.2 + (planet.surface % 0.1) * 30 };
}

/** A storm cell: a violet core with spiral arms; drawn twice per frame, counter-rotating. */
function buildStormSprite(r) {
  const D = r * 2;
  const c = makeCanvas(D * SS, D * SS);
  const g = c.getContext('2d');
  g.scale(SS, SS);
  let gr = g.createRadialGradient(r, r, 0, r, r, r);
  gr.addColorStop(0, 'rgba(214, 150, 255, 0.32)');
  gr.addColorStop(0.3, 'rgba(150, 80, 215, 0.2)');
  gr.addColorStop(0.75, 'rgba(110, 60, 190, 0.1)');
  gr.addColorStop(1, 'rgba(110, 60, 190, 0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, D, D);
  g.lineCap = 'round';
  for (let arm = 0; arm < 5; arm += 1) {
    const a0 = (arm / 5) * TAU;
    for (let seg = 0; seg < 26; seg += 1) {
      const k0 = seg / 26;
      const k1 = (seg + 1.15) / 26;
      const r0 = r * (0.1 + k0 * 0.82);
      const r1 = r * (0.1 + k1 * 0.82);
      const t0 = a0 + k0 * 3.4;
      const t1 = a0 + k1 * 3.4;
      g.strokeStyle = `rgba(${200 + Math.round(40 * (1 - k0))}, ${150 + Math.round(60 * (1 - k0))}, 255, ${0.38 * (1 - k0) + 0.05})`;
      g.lineWidth = r * (0.085 * (1 - k0) + 0.015);
      g.beginPath();
      g.moveTo(r + Math.cos(t0) * r0, r + Math.sin(t0) * r0);
      g.lineTo(r + Math.cos(t1) * r1, r + Math.sin(t1) * r1);
      g.stroke();
    }
  }
  gr = g.createRadialGradient(r, r, 0, r, r, r * 0.2);
  gr.addColorStop(0, 'rgba(255, 240, 255, 0.75)');
  gr.addColorStop(1, 'rgba(255, 240, 255, 0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, D, D);
  return c;
}

/** Pure hit-test: is the field point inside the rect (edges count)? */
export function pointInRect(x, y, rect) {
  return rect !== null && rect !== undefined
    && x >= rect.x && x <= rect.x + rect.w
    && y >= rect.y && y <= rect.y + rect.h;
}

/**
 * Title-screen buttons as one centred row in field coordinates: the glowing start
 * button and the quieter "Cách chơi" pill beside it. `measure(text, sizePx)` returns
 * the text width at that bold size. Pure, so the logic test can drive it with a stub.
 */
export function titleButtonLayout(lang, measure) {
  const panelH = 460;
  const py = (FIELD.height - panelH) / 2 + panelH - 66;
  const startW = measure(t('startPrompt', lang), 21) + 64;
  const howW = measure(t('howTitle', lang), 18) + 48;
  const gap = 16;
  const groupX = FIELD.width / 2 - (startW + gap + howW) / 2;
  return {
    start: { x: groupX, y: py, w: startW, h: 42 },
    howto: { x: groupX + startW + gap, y: py, w: howW, h: 42 },
  };
}

export function createRenderer(canvas) {
  const context = canvas.getContext('2d');
  const view = { scale: 1, x: 0, y: 0 };
  // Landscape presentation on a portrait phone: the 1280x720 field is drawn turned
  // 90° (see resize/drawSpace/toField). iOS Safari never supports
  // screen.orientation.lock, so this renderer-level rotation is the only way.
  let rotated = false;
  const fonts = new Map();
  const planetSprites = new Map();
  const stormSprites = new Map();
  let backdrop = null;
  let backdropKey = '';
  // --- Per-frame allocation caches (VAS: don't allocate every frame). A cached
  // gradient paints byte-identical pixels to a freshly built one with the same stops
  // and coordinates, because gradients are just paint descriptions; only the object
  // (and the GC pressure) is saved. Every cache here is keyed by the numbers that
  // define the paint, and bounded so it cannot grow without limit.
  const gradCache = new Map();
  function cachedGrad(key, make) {
    let g = gradCache.get(key);
    if (!g) {
      if (gradCache.size > 64) gradCache.clear();
      g = make();
      gradCache.set(key, g);
    }
    return g;
  }
  /** The title art's sparkle field: deterministic (one seed), so one array serves every frame. */
  const titleSparks = seeded(0.4242, 150);
  /** Storm lightning sparks, cached per storm per tick (the tick changes 5x/s). */
  const stormSparks = new Map();
  /** The field vignette: constant for the whole field, built once. */
  let vignetteGrad = null;
  /** The discovery log's laid-out text, rebuilt only when the log or language changes. */
  let logLayout = { key: '', items: [], legendW: 0 };
  /** The score's measured width, rebuilt only when the score changes. */
  let scoreWidthCache = { value: -1, width: 0 };
  /** Asteroid shade gradients, cached by radius (the diagonal is world-aligned). */
  const asteroidGrads = new Map();

  function resize() {
    const ratio = window.devicePixelRatio || 1;
    const width = Math.round(window.innerWidth * ratio);
    const height = Math.round(window.innerHeight * ratio);
    canvas.width = width;
    canvas.height = height;
    if (rotated) {
      view.scale = Math.min(width / FIELD.height, height / FIELD.width);
      view.x = (width - FIELD.height * view.scale) / 2;
      view.y = (height - FIELD.width * view.scale) / 2;
    } else {
      view.scale = Math.min(width / FIELD.width, height / FIELD.height);
      view.x = (width - FIELD.width * view.scale) / 2;
      view.y = (height - FIELD.height * view.scale) / 2;
    }
  }

  function font(size, weight) {
    const key = `${weight || ''}${size}`;
    if (!fonts.has(key)) fonts.set(key, `${weight ? `${weight} ` : ''}${size}px ${FONT}`);
    return fonts.get(key);
  }

  function text(value, x, y, size, color, align, weight) {
    context.font = font(size, weight);
    context.fillStyle = color;
    context.textAlign = align || 'left';
    context.fillText(value, x, y);
  }

  /** Text with a dark outline, for labels that sit straight on the sky (Nâu: 4px). */
  function textOutlined(value, x, y, size, color, align, weight) {
    context.font = font(size, weight);
    context.textAlign = align || 'left';
    context.lineJoin = 'round';
    context.lineWidth = 4;
    context.strokeStyle = 'rgba(3, 5, 16, 0.85)';
    context.strokeText(value, x, y);
    context.fillStyle = color;
    context.fillText(value, x, y);
  }

  /** Text with a soft coloured halo (titles, the score, DISCOVERY!). */
  function textGlow(value, x, y, size, color, align, weight, glowColor, blur) {
    context.save();
    context.shadowColor = glowColor;
    context.shadowBlur = blur * view.scale;
    text(value, x, y, size, color, align, weight);
    context.restore();
  }

  function roundRect(x, y, w, h, r) {
    context.beginPath();
    context.moveTo(x + r, y);
    context.arcTo(x + w, y, x + w, y + h, r);
    context.arcTo(x + w, y + h, x, y + h, r);
    context.arcTo(x, y + h, x, y, r);
    context.arcTo(x, y, x + w, y, r);
    context.closePath();
  }

  function circle(x, y, r) {
    context.beginPath();
    context.arc(x, y, r, 0, TAU);
    context.fill();
  }

  /** A frosted-glass panel: dark gradient body, drop shadow, hairline border, a sheen along the top edge.
   * The body and sheen gradients depend only on the panel's rect, so they are cached
   * (every panel sits in the same place every frame); the drop shadow is per-paint. */
  function glass(x, y, w, h, r, solid) {
    context.save();
    context.shadowColor = 'rgba(0, 0, 0, 0.55)';
    context.shadowBlur = 16 * view.scale;
    context.shadowOffsetY = 4 * view.scale;
    const body = cachedGrad(`glass-body:${y},${h},${solid ? 1 : 0}`, () => {
      const g = context.createLinearGradient(0, y, 0, y + h);
      g.addColorStop(0, solid ? 'rgba(22, 34, 74, 0.97)' : 'rgba(22, 34, 74, 0.8)');
      g.addColorStop(1, solid ? 'rgba(7, 11, 28, 0.97)' : 'rgba(7, 11, 28, 0.88)');
      return g;
    });
    context.fillStyle = body;
    roundRect(x, y, w, h, r);
    context.fill();
    context.restore();
    context.strokeStyle = 'rgba(140, 205, 255, 0.4)';
    context.lineWidth = 1.2;
    roundRect(x + 0.5, y + 0.5, w - 1, h - 1, r);
    context.stroke();
    const sheen = cachedGrad(`glass-sheen:${x},${w}`, () => {
      const g = context.createLinearGradient(x, 0, x + w, 0);
      g.addColorStop(0, 'rgba(210, 238, 255, 0)');
      g.addColorStop(0.5, 'rgba(210, 238, 255, 0.85)');
      g.addColorStop(1, 'rgba(210, 238, 255, 0)');
      return g;
    });
    context.strokeStyle = sheen;
    context.lineWidth = 1.2;
    context.beginPath();
    context.moveTo(x + r, y + 0.6);
    context.lineTo(x + w - r, y + 0.6);
    context.stroke();
  }

  // ---------- space backdrop ----------

  /** Paint the whole window's sky once: gradient, nebula clouds, a dust band, stars, vignette. */
  function buildBackdrop(state) {
    const w = canvas.width;
    const h = canvas.height;
    const k = Math.min(1, Math.sqrt(2400000 / (w * h)));
    const bw = Math.max(2, Math.round(w * k));
    const bh = Math.max(2, Math.round(h * k));
    const c = makeCanvas(bw, bh);
    const g = c.getContext('2d');
    const base = g.createLinearGradient(0, 0, bw * 0.25, bh);
    base.addColorStop(0, '#0c1238');
    base.addColorStop(0.5, '#080b26');
    base.addColorStop(1, '#04040f');
    g.fillStyle = base;
    g.fillRect(0, 0, bw, bh);

    const s = view.scale * k;
    g.setTransform(s, 0, 0, s, view.x * k, view.y * k);
    const x0 = -view.x / view.scale;
    const y0 = -view.y / view.scale;
    const x1 = x0 + w / view.scale;
    const y1 = y0 + h / view.scale;
    const rnd = seeded(((state.seed % 9973) + 0.5) / 9974, 6000);
    let ri = 0;
    const R = () => rnd[(ri++) % rnd.length];
    const blob = (x, y, rad, color, alpha) => {
      const gr = g.createRadialGradient(x, y, 0, x, y, rad);
      gr.addColorStop(0, rgba(color, alpha));
      gr.addColorStop(0.5, rgba(color, alpha * 0.45));
      gr.addColorStop(1, rgba(color, 0));
      g.fillStyle = gr;
      g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
    };

    // Nebula clouds: clusters of soft violet / teal / rose / blue puffs around each centre.
    const tints = ['#7450e6', '#1c9fbc', '#d4508f', '#3a6fe6', '#a04fd6'];
    g.globalCompositeOperation = 'screen';
    state.nebulae.forEach((neb, i) => {
      for (let j = 0; j < 10; j += 1) {
        const tint = tints[(i + (j % 3 === 0 ? 2 : j % 3 === 1 ? 0 : 1)) % tints.length];
        blob(neb.x + (R() - 0.5) * neb.r * 1.7, neb.y + (R() - 0.5) * neb.r * 1.2, neb.r * (0.45 + R() * 0.75), tint, 0.05 + R() * 0.06);
      }
    });
    // A dust band running up across the chart, lower left to upper right.
    const bandY = (x) => y1 - 70 - ((x - x0) / (x1 - x0)) * (y1 - y0 - 200);
    for (let j = 0; j < 46; j += 1) {
      const x = x0 + R() * (x1 - x0);
      blob(x, bandY(x) + (R() - 0.5) * 150, 60 + R() * 120, j % 3 === 0 ? '#ffc4e6' : '#8ea6ff', 0.025 + R() * 0.03);
    }
    g.globalCompositeOperation = 'source-over';
    for (let j = 0; j < 9; j += 1) {
      const x = x0 + R() * (x1 - x0);
      blob(x, bandY(x) + (R() - 0.5) * 60, 40 + R() * 70, '#02030a', 0.3);
    }

    // Still stars in three sizes, denser along the band; a few bright ones get a flare.
    const starTints = ['#ffffff', '#ffffff', '#c4d4ff', '#ffe6c8', '#ffd0e2'];
    for (let j = 0; j < 620; j += 1) {
      const x = x0 + R() * (x1 - x0);
      const inBand = j % 5 < 2;
      const y = inBand ? bandY(x) + (R() + R() + R() - 1.5) * 130 : y0 + R() * (y1 - y0);
      const big = R();
      g.globalAlpha = 0.2 + R() * 0.6;
      g.fillStyle = starTints[Math.floor(R() * starTints.length)];
      g.beginPath();
      g.arc(x, y, big < 0.7 ? 0.55 : big < 0.94 ? 0.9 : 1.35, 0, TAU);
      g.fill();
    }
    g.globalAlpha = 1;
    for (let j = 0; j < 16; j += 1) {
      const x = x0 + R() * (x1 - x0);
      const y = y0 + R() * (y1 - y0);
      const tint = starTints[1 + Math.floor(R() * 4)];
      const len = 5 + R() * 8;
      blob(x, y, len * 1.1, tint, 0.5);
      g.strokeStyle = rgba(tint, 0.55);
      g.lineWidth = 0.8;
      g.beginPath();
      g.moveTo(x - len, y);
      g.lineTo(x + len, y);
      g.moveTo(x, y - len);
      g.lineTo(x, y + len);
      g.stroke();
      g.fillStyle = '#ffffff';
      g.beginPath();
      g.arc(x, y, 1.3, 0, TAU);
      g.fill();
    }

    // Dark vignette around the frame.
    g.setTransform(1, 0, 0, 1, 0, 0);
    const vg = g.createRadialGradient(bw / 2, bh / 2, Math.min(bw, bh) * 0.42, bw / 2, bh / 2, Math.hypot(bw, bh) * 0.56);
    vg.addColorStop(0, 'rgba(0, 0, 6, 0)');
    vg.addColorStop(1, 'rgba(0, 0, 6, 0.7)');
    g.fillStyle = vg;
    g.fillRect(0, 0, bw, bh);
    return c;
  }

  function drawSpace(state) {
    const key = `${canvas.width}x${canvas.height}:${state.seed}`;
    if (backdrop === null || backdropKey !== key) {
      backdrop = buildBackdrop(state);
      backdropKey = key;
    }
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.drawImage(backdrop, 0, 0, canvas.width, canvas.height);
    if (rotated) {
      // Field (0,0) lands top-right of the strip, (1280,720) bottom-left.
      context.setTransform(0, view.scale, -view.scale, 0, view.x + FIELD.height * view.scale, view.y);
    } else {
      context.setTransform(view.scale, 0, 0, view.scale, view.x, view.y);
    }

    // Twinkling stars on three parallax layers: far stars barely move and stay dim,
    // near stars shift most with the ship, shine brighter and twinkle faster. The
    // positions wrap around the field so the sky stays full wherever the ship flies.
    const cx = FIELD.width / 2;
    const cy = FIELD.height / 2;
    for (const star of state.stars) {
      const parallax = star.layer === 0 ? 0.03 : star.layer === 1 ? 0.09 : 0.2;
      const twSpeed = star.layer === 0 ? 1.2 : star.layer === 1 ? 2 : 3.2;
      const baseAlpha = star.layer === 0 ? 0.4 : star.layer === 1 ? 0.6 : 0.85;
      let x = star.x - (state.ship.x - cx) * parallax;
      let y = star.y - (state.ship.y - cy) * parallax;
      x = ((x % FIELD.width) + FIELD.width) % FIELD.width;
      y = ((y % FIELD.height) + FIELD.height) % FIELD.height;
      const twinkle = 0.7 + 0.3 * Math.sin(state.elapsed * twSpeed + star.tw);
      const alpha = Math.max(0.15, Math.min(1, baseAlpha * twinkle));
      const tint = star.tw < 2 ? '#cfe0ff' : star.tw < 4.6 ? '#ffffff' : '#ffe9cf';
      if (star.layer === 2) {
        context.globalAlpha = alpha * 0.22;
        context.fillStyle = tint;
        circle(x, y, star.size * 2.2);
        context.globalAlpha = alpha * 0.5;
        context.fillRect(x - star.size * 2.6, y - 0.35, star.size * 5.2, 0.7);
        context.fillRect(x - 0.35, y - star.size * 2.6, 0.7, star.size * 5.2);
        // Near stars get a tiny cross glint when they flare — the "close" cue.
        if (twinkle > 0.92) {
          context.globalAlpha = Math.min(0.8, (twinkle - 0.92) * 8);
          context.fillStyle = '#ffffff';
          context.fillRect(x - star.size, y + star.size / 2 - 0.5, star.size * 3, 1);
          context.fillRect(x + star.size / 2 - 0.5, y - star.size, 1, star.size * 3);
        }
      }
      context.globalAlpha = alpha;
      context.fillStyle = tint;
      circle(x, y, star.size * 0.62);
    }
    context.globalAlpha = 1;

    // Soft vignette: the chart's edges fall away, so the middle reads as near.
    // (The painted backdrop already carries a stronger vignette; this is the
    // trial's soft field-space one, for the same depth cue on the playfield.)
    // Constant for the whole field, so it is built once, not once a frame.
    if (vignetteGrad === null) {
      vignetteGrad = context.createRadialGradient(cx, cy, FIELD.height * 0.32, cx, cy, FIELD.width * 0.62);
      vignetteGrad.addColorStop(0, 'rgba(3, 5, 14, 0)');
      vignetteGrad.addColorStop(1, 'rgba(3, 5, 14, 0.22)');
    }
    context.fillStyle = vignetteGrad;
    context.fillRect(0, 0, FIELD.width, FIELD.height);
  }

  function drawStorms(state, lang) {
    for (const storm of state.storms) {
      if (!stormSprites.has(storm.r)) stormSprites.set(storm.r, buildStormSprite(storm.r));
      const sprite = stormSprites.get(storm.r);
      const d = storm.r * 2;
      const breathe = 1 + 0.03 * Math.sin(state.elapsed * 1.7 + storm.x);
      context.save();
      context.translate(storm.x, storm.y);
      context.save();
      context.rotate(-state.elapsed * 0.45);
      context.scale(breathe, breathe);
      context.drawImage(sprite, -storm.r, -storm.r, d, d);
      context.restore();
      context.globalAlpha = 0.55;
      context.rotate(state.elapsed * 0.22 + 1);
      context.scale(0.72, 0.72);
      context.drawImage(sprite, -storm.r, -storm.r, d, d);
      context.restore();
      // The hazard's edge: a thin dashed ring, slowly turning.
      context.strokeStyle = 'rgba(205, 150, 245, 0.6)';
      context.lineWidth = 1.5;
      context.setLineDash([9, 9]);
      context.lineDashOffset = -state.elapsed * 18;
      context.beginPath();
      context.arc(storm.x, storm.y, storm.r * 0.86, 0, TAU);
      context.stroke();
      context.setLineDash([]);
      // Sparks of lightning flicker inside the cell. The pattern is a pure function
      // of (tick, storm.x), so it is cached per storm and rebuilt only when the tick
      // moves (5x/s) instead of allocating a fresh array every frame.
      const tick = Math.floor(state.elapsed * 5);
      let sparkEntry = stormSparks.get(storm.x);
      if (!sparkEntry || sparkEntry.tick !== tick) {
        sparkEntry = { tick, sparks: seeded(((tick * 37 + Math.round(storm.x)) % 997) / 997 + 0.0005, 6) };
        stormSparks.set(storm.x, sparkEntry);
      }
      const sparks = sparkEntry.sparks;
      context.fillStyle = 'rgba(255, 240, 255, 0.9)';
      for (let i = 0; i < 2; i += 1) {
        const a = sparks[i * 3] * TAU;
        const rr = storm.r * (0.2 + sparks[i * 3 + 1] * 0.5);
        circle(storm.x + Math.cos(a) * rr, storm.y + Math.sin(a) * rr, 1 + sparks[i * 3 + 2] * 1.3);
      }
      // Name the hazard below the vortex, so the storm's core stays visible and the
      // brightest point sits exactly at the centre. The pill's top edge sits 8px
      // below the ring (labelCy = storm.y + storm.r + 30, pill 120x44); it is nudged
      // sideways if a planet's disk would cover it — planets paint after the
      // storms, so an overlapping pill would hide the label's tail behind the
      // planet (at seed 7, Hành Tinh Xanh's limb crosses storm 2's centred pill).
      // Planet name labels sit further down (planet.y + r + 14 or lower), so the
      // pill never reaches them. The pill is near-opaque (0.86) with a 1px danger
      // border, so the label stays readable over the swirl (Nâu: 4.3:1 before).
      const labelCy = storm.y + storm.r + 30;
      let labelCx = storm.x;
      for (let pass = 0; pass < 2; pass += 1) {
        let moved = false;
        for (const planet of state.planets) {
          const bandTop = labelCy - 22;
          const bandBottom = labelCy + 22;
          const dy = planet.y < bandTop ? bandTop - planet.y : planet.y > bandBottom ? planet.y - bandBottom : 0;
          const reach = Math.sqrt(Math.max(0, (planet.r + 6) * (planet.r + 6) - dy * dy));
          if (reach === 0) continue;
          if (planet.x > labelCx && labelCx + 60 > planet.x - reach) {
            labelCx = planet.x - reach - 60;
            moved = true;
          } else if (planet.x <= labelCx && labelCx - 60 < planet.x + reach) {
            labelCx = planet.x + reach + 60;
            moved = true;
          }
        }
        if (!moved) break;
      }
      context.textBaseline = 'middle';
      context.fillStyle = 'rgba(14, 6, 30, 0.86)';
      roundRect(labelCx - 60, labelCy - 22, 120, 44, 12);
      context.fill();
      context.strokeStyle = 'rgba(255, 90, 78, 0.9)';
      context.lineWidth = 1;
      context.stroke();
      text(t('stormLabel', lang), labelCx, labelCy - 10, 14, '#ecd2ff', 'center', 'bold');
      text(t('stormSub', lang), labelCx, labelCy + 9, 14, 'rgba(215, 180, 245, 0.92)', 'center');
    }
  }

  function drawStations(state, lang) {
    for (const station of state.stations) {
      const x = station.x;
      const y = station.y;
      // A breathing halo marks the refuel point even from across the chart.
      // Once all nine planets are scanned, the station is the way home: its halo
      // turns gold and pulses faster, so the player looks for it, not the chart.
      const allScanned = state.discoveries === state.planets.length;
      const breath = 0.5 + 0.5 * Math.sin(state.elapsed * (allScanned ? 5 : 2.2) + x);
      const halo = context.createRadialGradient(x, y, 8, x, y, 56);
      if (allScanned) {
        halo.addColorStop(0, `rgba(242, 201, 76, ${0.3 + breath * 0.2})`);
        halo.addColorStop(0.5, `rgba(255, 170, 80, ${0.12 + breath * 0.08})`);
        halo.addColorStop(1, 'rgba(255, 170, 80, 0)');
      } else {
        halo.addColorStop(0, `rgba(88, 224, 160, ${0.26 + breath * 0.16})`);
        halo.addColorStop(0.5, `rgba(79, 195, 247, ${0.1 + breath * 0.06})`);
        halo.addColorStop(1, 'rgba(79, 195, 247, 0)');
      }
      context.fillStyle = halo;
      context.fillRect(x - 56, y - 56, 112, 112);
      context.strokeStyle = allScanned
        ? `rgba(242, 201, 76, ${0.35 + breath * 0.4})`
        : `rgba(88, 224, 160, ${0.22 + breath * 0.3})`;
      context.lineWidth = 1.2;
      context.beginPath();
      context.arc(x, y, 29 + breath * 5, 0, TAU);
      context.stroke();
      if (station.refuelling) {
        context.strokeStyle = 'rgba(88, 224, 160, 0.9)';
        context.lineWidth = 3;
        context.beginPath();
        context.arc(x, y, 34 + Math.sin(state.elapsed * 6) * 3, 0, TAU);
        context.stroke();
      }
      // Solar wings.
      for (const side of [-1, 1]) {
        context.fillStyle = '#1f4f86';
        context.strokeStyle = '#7fc8ff';
        context.lineWidth = 1;
        context.fillRect(x + side * 22 - (side < 0 ? 16 : 0), y - 6, 16, 12);
        context.strokeRect(x + side * 22 - (side < 0 ? 16 : 0), y - 6, 16, 12);
        context.beginPath();
        context.moveTo(x + side * 30, y - 6);
        context.lineTo(x + side * 30, y + 6);
        context.stroke();
      }
      // The station never moves, so its body gradient is built once per station.
      const body = cachedGrad(`station-body:${x},${y}`, () => {
        const g = context.createLinearGradient(x - 20, y - 20, x + 20, y + 20);
        g.addColorStop(0, '#50648a');
        g.addColorStop(1, '#1a2234');
        return g;
      });
      context.fillStyle = body;
      context.strokeStyle = PALETTE.cyan;
      context.lineWidth = 2;
      context.beginPath();
      for (let i = 0; i < 6; i += 1) {
        const a = (i / 6) * TAU - Math.PI / 2;
        const px = x + Math.cos(a) * 20;
        const py = y + Math.sin(a) * 20;
        if (i === 0) context.moveTo(px, py);
        else context.lineTo(px, py);
      }
      context.closePath();
      context.fill();
      context.stroke();
      context.strokeStyle = 'rgba(150, 215, 255, 0.5)';
      context.lineWidth = 1;
      context.beginPath();
      context.arc(x, y, 11, 0, TAU);
      context.stroke();
      const blink = 0.5 + 0.5 * Math.sin(state.elapsed * 4);
      context.fillStyle = `rgba(88, 224, 160, ${0.3 + blink * 0.3})`;
      circle(x, y, 9);
      context.fillStyle = '#b6ffdc';
      circle(x, y, 4.2);
      context.textBaseline = 'top';
      textOutlined(t('stationShort', lang), x, y + 30, 14, '#b9f3d6', 'center', 'bold');
    }
  }

  function drawAsteroids(state) {
    for (const rock of state.asteroids) {
      const n = rock.verts.length;
      // The shade is a fixed world-space diagonal (light from the top-left), so in
      // rock-local coordinates it is always (-r,-r) -> (r,r): one gradient per radius,
      // shared by every rock that size. The path is drawn translated to the rock, so
      // the painted pixels are identical to the old world-space version.
      let shadeGrad = asteroidGrads.get(rock.r);
      if (!shadeGrad) {
        if (asteroidGrads.size > 40) asteroidGrads.clear();
        shadeGrad = context.createLinearGradient(-rock.r, -rock.r, rock.r, rock.r);
        shadeGrad.addColorStop(0, '#a7afbb');
        shadeGrad.addColorStop(0.5, '#646b76');
        shadeGrad.addColorStop(1, '#262a32');
        asteroidGrads.set(rock.r, shadeGrad);
      }
      context.save();
      context.translate(rock.x, rock.y);
      context.fillStyle = shadeGrad;
      context.strokeStyle = 'rgba(16, 18, 26, 0.9)';
      context.lineWidth = 1.5;
      context.lineJoin = 'round';
      context.beginPath();
      for (let i = 0; i < n; i += 1) {
        const a = rock.rot + (i / n) * TAU;
        const r = rock.r * rock.verts[i];
        const px = Math.cos(a) * r;
        const py = Math.sin(a) * r;
        if (i === 0) context.moveTo(px, py);
        else context.lineTo(px, py);
      }
      context.closePath();
      context.fill();
      context.stroke();
      // Facet ridges and a pit, turning with the rock.
      context.strokeStyle = 'rgba(12, 14, 20, 0.35)';
      context.lineWidth = 1;
      context.beginPath();
      for (const i of [0, 3, 5]) {
        const a = rock.rot + (i / n) * TAU;
        context.moveTo(Math.cos(a) * rock.r * 0.15, Math.sin(a) * rock.r * 0.15);
        context.lineTo(Math.cos(a) * rock.r * rock.verts[i] * 0.92, Math.sin(a) * rock.r * rock.verts[i] * 0.92);
      }
      context.stroke();
      context.fillStyle = 'rgba(14, 16, 22, 0.4)';
      circle(Math.cos(rock.rot + 1.1) * rock.r * 0.42, Math.sin(rock.rot + 1.1) * rock.r * 0.42, rock.r * 0.17);
      context.restore();
    }
  }

  // ---------- planets ----------

  function spriteFor(planet) {
    const key = `${planet.key}:${planet.r}:${planet.surface}`;
    if (!planetSprites.has(key)) {
      if (planetSprites.size > 40) planetSprites.clear();
      planetSprites.set(key, buildPlanetSprite(planet));
    }
    return planetSprites.get(key);
  }

  /** One half of the gas giant's ring system (back half first, front half over the body). */
  function drawRings(r, front) {
    const from = front ? 0 : Math.PI;
    const to = front ? Math.PI : TAU;
    const bands = [
      [1.36, 0.1, 'rgba(255, 226, 180, 0.5)'],
      [1.52, 0.13, 'rgba(247, 196, 137, 0.95)'],
      [1.68, 0.07, 'rgba(214, 150, 96, 0.8)'],
      [1.8, 0.1, 'rgba(255, 214, 160, 0.75)'],
      [1.95, 0.05, 'rgba(247, 196, 137, 0.4)'],
    ];
    for (const [k, width, color] of bands) {
      context.strokeStyle = color;
      context.lineWidth = r * width;
      context.beginPath();
      context.ellipse(0, 0, r * k, r * k * 0.27, 0, from, to);
      context.stroke();
    }
  }

  /** The lit sphere itself at (x, y), `scale` times its size (the title art reuses it). */
  function drawPlanetBody(planet, x, y, scale, elapsed) {
    const sp = spriteFor(planet);
    const r = planet.r * scale;
    const glowPulse = 0.85 + 0.15 * Math.sin(elapsed * 1.3 + planet.surface * 40);
    context.globalAlpha = glowPulse;
    context.drawImage(sp.glow, x - (sp.G * scale) / 2, y - (sp.G * scale) / 2, sp.G * scale, sp.G * scale);
    context.globalAlpha = 1;

    if (planet.type === 'comet') {
      // Two tails streaming up-left: a wide pale dust tail and a thin blue ion tail.
      const tails = [
        [-2.9, -2.0, 0.95, 'rgba(232, 244, 255, 0.5)'],
        [-2.3, -2.9, 0.4, 'rgba(120, 200, 255, 0.55)'],
      ];
      for (const [tx, ty, wide, color] of tails) {
        const ex = x + tx * r;
        const ey = y + ty * r;
        const grad = context.createLinearGradient(x, y, ex, ey);
        grad.addColorStop(0, color);
        grad.addColorStop(1, 'rgba(200, 230, 255, 0)');
        const len = Math.hypot(tx, ty);
        const nx = (-ty / len) * r * wide;
        const ny = (tx / len) * r * wide;
        context.fillStyle = grad;
        context.beginPath();
        context.moveTo(x + nx, y + ny);
        context.quadraticCurveTo(x + tx * r * 0.5 + nx * 0.7, y + ty * r * 0.5 + ny * 0.7, ex, ey);
        context.quadraticCurveTo(x + tx * r * 0.5 - nx * 0.7, y + ty * r * 0.5 - ny * 0.7, x - nx, y - ny);
        context.closePath();
        context.fill();
      }
    }

    if (planet.type === 'ringed') {
      context.save();
      context.translate(x, y);
      context.rotate(-0.35);
      drawRings(r, false);
      context.restore();
    }

    // Surface: the tiling strip slides slowly behind a round window, so the world turns.
    const P = sp.P * scale;
    const H = sp.H * scale;
    const off = (elapsed * sp.speed * scale) % P;
    context.save();
    context.beginPath();
    context.arc(x, y, r, 0, TAU);
    context.clip();
    context.drawImage(sp.tex, x - r - off, y - r, P, H);
    context.drawImage(sp.tex, x - r - off + P, y - r, P, H);
    if (planet.type === 'ringed') {
      // The rings' shadow falls across the upper cloud tops.
      context.translate(x, y);
      context.rotate(-0.35);
      context.strokeStyle = 'rgba(40, 14, 6, 0.38)';
      context.lineWidth = r * 0.16;
      context.beginPath();
      context.ellipse(0, -r * 0.1, r * 1.5, r * 0.36, 0, Math.PI, TAU);
      context.stroke();
    }
    context.restore();
    const S = sp.S * scale;
    context.drawImage(sp.shade, x - S / 2, y - S / 2, S, S);

    if (planet.type === 'ringed') {
      context.save();
      context.translate(x, y);
      context.rotate(-0.35);
      drawRings(r, true);
      context.restore();
    }
  }

  function drawPlanet(state, planet, lang) {
    const r = planet.r;
    const scanning = planet.scanProgress > 0 && !planet.scanned;
    drawPlanetBody(planet, planet.x, planet.y, 1, state.elapsed);

    // Scanned marker: a thin, faint ring (alpha ~0.35, no glow) and a small check
    // badge on its upper right. Gold is reserved for work still to do, so a finished
    // planet stays quiet — but the check's shape (not just its colour) still says
    // "scanned" when the colour is gone.
    if (planet.scanned) {
      context.strokeStyle = 'rgba(242, 201, 76, 0.35)';
      context.lineWidth = 1.2;
      context.beginPath();
      context.arc(planet.x, planet.y, r + 6, 0, TAU);
      context.stroke();
      const bx = planet.x + (r + 6) * 0.7071;
      const by = planet.y - (r + 6) * 0.7071;
      context.fillStyle = '#0b1026';
      circle(bx, by, 10.5);
      context.strokeStyle = 'rgba(242, 201, 76, 0.55)';
      context.lineWidth = 1.5;
      context.beginPath();
      context.arc(bx, by, 8.5, 0, TAU);
      context.stroke();
      context.strokeStyle = '#e9d9a6';
      context.lineWidth = 2.2;
      context.lineCap = 'round';
      context.lineJoin = 'round';
      context.beginPath();
      context.moveTo(bx - 4, by + 0.2);
      context.lineTo(bx - 1.2, by + 3);
      context.lineTo(bx + 4, by - 3);
      context.stroke();
    } else if (!scanning) {
      // Not scanned yet: a slow-breathing cyan ring, the "work still to do" signal.
      const breathe = 0.22 + 0.13 * Math.sin(state.elapsed * 1.4 + planet.x);
      context.strokeStyle = `rgba(79, 195, 247, ${breathe})`;
      context.lineWidth = 1.5;
      context.beginPath();
      context.arc(planet.x, planet.y, r + 6, 0, TAU);
      context.stroke();
    }

    // Name label under the planet. While a scan ring or a discovery burst is on screen the
    // label drops below the rings (on a dark pill) so neither ever crosses the name.
    const ringsOn = scanning || planet.burst > 0;
    const labelY = planet.y + r + (ringsOn ? (planet.burst > 0 ? 46 : 36) : 14);
    context.textBaseline = 'top';
    if (ringsOn) {
      const scanLabel = scanning ? `${t('scanning', lang)} ${Math.round(planet.scanProgress * 100)}%` : '';
      context.font = font(14, 'bold');
      const labelW = Math.max(context.measureText(planet.name[lang]).width, scanning ? context.measureText(scanLabel).width : 0) + 22;
      const labelH = scanning ? 46 : 24;
      context.fillStyle = 'rgba(6, 10, 24, 0.88)';
      roundRect(planet.x - labelW / 2, labelY - 4, labelW, labelH, 10);
      context.fill();
      if (scanning) {
        context.strokeStyle = 'rgba(79, 195, 247, 0.6)';
        context.lineWidth = 1;
        context.stroke();
        text(scanLabel, planet.x, labelY + 20, 14, '#9be4ff', 'center', 'bold');
      }
      text(planet.name[lang], planet.x, labelY, 14, PALETTE.text, 'center', 'bold');
    } else {
      textOutlined(planet.name[lang], planet.x, labelY, 14, planet.scanned ? '#e9d9a6' : '#c8d6f2', 'center');
    }

    // Scan: a beam from the ship, a filling ring with a bright head, turning tick marks.
    if (scanning) {
      const ship = state.ship;
      if (state.scanPlanet === planet) {
        const beam = context.createLinearGradient(ship.x, ship.y, planet.x, planet.y);
        beam.addColorStop(0, 'rgba(79, 195, 247, 0.75)');
        beam.addColorStop(1, 'rgba(79, 195, 247, 0.08)');
        context.strokeStyle = beam;
        context.lineCap = 'round';
        context.lineWidth = 7;
        context.globalAlpha = 0.35 + 0.15 * Math.sin(state.elapsed * 14);
        context.beginPath();
        context.moveTo(ship.x, ship.y);
        context.lineTo(planet.x, planet.y);
        context.stroke();
        context.globalAlpha = 1;
        context.lineWidth = 1.6;
        context.stroke();
      }
      const ringR = r + 15;
      context.strokeStyle = 'rgba(79, 195, 247, 0.25)';
      context.lineWidth = 5;
      context.beginPath();
      context.arc(planet.x, planet.y, ringR, 0, TAU);
      context.stroke();
      const end = -Math.PI / 2 + planet.scanProgress * TAU;
      context.save();
      context.shadowColor = 'rgba(79, 195, 247, 0.95)';
      context.shadowBlur = 12 * view.scale;
      context.strokeStyle = '#7fd8ff';
      context.lineWidth = 5;
      context.lineCap = 'round';
      context.beginPath();
      context.arc(planet.x, planet.y, ringR, -Math.PI / 2, end);
      context.stroke();
      context.fillStyle = '#ffffff';
      circle(planet.x + Math.cos(end) * ringR, planet.y + Math.sin(end) * ringR, 4);
      context.restore();
      context.strokeStyle = 'rgba(127, 216, 255, 0.6)';
      context.lineWidth = 1.5;
      for (let i = 0; i < 24; i += 1) {
        const a = (i / 24) * TAU + state.elapsed * 0.8;
        const inner = r + 23;
        const outer = r + (i % 6 === 0 ? 31 : 27);
        context.beginPath();
        context.moveTo(planet.x + Math.cos(a) * inner, planet.y + Math.sin(a) * inner);
        context.lineTo(planet.x + Math.cos(a) * outer, planet.y + Math.sin(a) * outer);
        context.stroke();
      }
    }

    // Discovery burst: a soft gold halo, a ring and rays that open out, then the call-out.
    if (planet.burst > 0) {
      const k = 1 - planet.burst / 1.2;
      const fade = 1 - k;
      const halo = context.createRadialGradient(planet.x, planet.y, r, planet.x, planet.y, r + 44);
      halo.addColorStop(0, `rgba(242, 201, 76, ${0.4 * fade})`);
      halo.addColorStop(1, 'rgba(242, 201, 76, 0)');
      context.fillStyle = halo;
      context.fillRect(planet.x - r - 44, planet.y - r - 44, (r + 44) * 2, (r + 44) * 2);
      context.strokeStyle = `rgba(255, 224, 130, ${fade})`;
      context.lineWidth = 3;
      context.beginPath();
      context.arc(planet.x, planet.y, r + 10 + k * 26, 0, TAU);
      context.stroke();
      context.strokeStyle = `rgba(255, 236, 170, ${0.85 * fade})`;
      context.lineWidth = 2;
      context.lineCap = 'round';
      for (let i = 0; i < 16; i += 1) {
        const a = (i / 16) * TAU + 0.2;
        const inner = r + 14 + k * 20;
        const outer = inner + (i % 2 === 0 ? 11 : 6);
        context.beginPath();
        context.moveTo(planet.x + Math.cos(a) * inner, planet.y + Math.sin(a) * inner);
        context.lineTo(planet.x + Math.cos(a) * outer, planet.y + Math.sin(a) * outer);
        context.stroke();
      }
      context.textBaseline = 'bottom';
      const reward = planet.reward.data
        ? `+${planet.reward.data} ${t('dataGain', lang)}`
        : `+${planet.reward.fuel} ${t('fuelGain', lang)}`;
      textGlow(t('discovered', lang), planet.x, planet.y - r - 62, 22, '#ffe08a', 'center', 'bold', 'rgba(242, 201, 76, 0.95)', 14);
      textOutlined(reward, planet.x, planet.y - r - 44, 14, planet.reward.data ? '#8fdcff' : '#8af0bd', 'center', 'bold');
    }
  }

  // ---------- HUD, log, minimap ----------

  function drawHud(state, lang) {
    const ship = state.ship;
    const fuelFrac = Math.max(0, Math.min(1, ship.fuel / 100));
    const low = fuelFrac < 0.25;

    // Fuel + time, top-left, one cluster: the bar always carries its number
    // ("29 / 100", 18px), and the clock sits on the row below it — no separate
    // top-centre timer, so the middle of the top edge stays clear for the game.
    glass(12, 6, 340, 76, 12);
    context.textBaseline = 'top';
    text(t('fuel', lang), 26, 12, 14, PALETTE.muted, 'left', 'bold');
    const fuelX = 26;
    const fuelY = 32;
    const fuelW = 190;
    const fuelH = 14;
    context.fillStyle = 'rgba(255, 255, 255, 0.1)';
    roundRect(fuelX, fuelY, fuelW, fuelH, 8);
    context.fill();
    if (fuelFrac > 0) {
      const fillW = Math.max(12, fuelW * fuelFrac);
      // The bar spans the same pixels every frame; only the green/red pair changes.
      const fill = cachedGrad(`fuel-fill:${low ? 'low' : 'ok'}`, () => {
        const g = context.createLinearGradient(fuelX, 0, fuelX + fuelW, 0);
        if (low) {
          g.addColorStop(0, '#ff4d4d');
          g.addColorStop(1, '#ffa05e');
        } else {
          g.addColorStop(0, '#1fbf86');
          g.addColorStop(0.6, '#58e0a0');
          g.addColorStop(1, '#c6ffe0');
        }
        return g;
      });
      context.save();
      context.shadowColor = low ? 'rgba(255, 90, 78, 0.9)' : 'rgba(88, 224, 160, 0.8)';
      context.shadowBlur = 10 * view.scale;
      context.fillStyle = fill;
      roundRect(fuelX, fuelY, fillW, fuelH, 8);
      context.fill();
      context.restore();
      context.save();
      roundRect(fuelX, fuelY, fillW, fuelH, 8);
      context.clip();
      context.fillStyle = 'rgba(255, 255, 255, 0.28)';
      context.fillRect(fuelX, fuelY + 2, fillW, 4);
      context.restore();
    }
    context.fillStyle = 'rgba(4, 8, 22, 0.6)';
    for (let i = 1; i < 10; i += 1) context.fillRect(fuelX + (fuelW * i) / 10 - 0.75, fuelY, 1.5, fuelH);
    context.strokeStyle = 'rgba(160, 215, 255, 0.35)';
    context.lineWidth = 1;
    roundRect(fuelX, fuelY, fuelW, fuelH, 8);
    context.stroke();
    text(`${Math.round(ship.fuel)} / 100`, fuelX + fuelW + 10, fuelY - 2, 18, low ? PALETTE.fuelLow : PALETTE.text, 'left', 'bold');

    // Time on the second row of the same panel.
    const mins = Math.floor(state.timeLeft / 60);
    const secs = Math.floor(state.timeLeft % 60);
    const timeText = `${mins}:${String(secs).padStart(2, '0')}`;
    text(t('time', lang), 26, 58, 14, PALETTE.muted, 'left', 'bold');
    if (state.timeLeft <= 30) textGlow(timeText, 132, 54, 24, PALETTE.fuelLow, 'left', 'bold', 'rgba(255, 90, 78, 0.8)', 10);
    else text(timeText, 132, 54, 24, PALETTE.text, 'left', 'bold');

    // Score + discoveries, top-right: same x and width as the log panel below it,
    // so score + log read as one cluster.
    glass(1010, 6, 254, 52, 12);
    text(t('score', lang), 1254, 12, 14, PALETTE.muted, 'right', 'bold');
    textGlow(String(state.score), 1254, 25, 30, PALETTE.gold, 'right', 'bold', 'rgba(242, 201, 76, 0.75)', 10);
    // The found count sits left of the score (it used to hide under the log panel's edge).
    // The score's width is measured only when the score changes, not every frame.
    if (scoreWidthCache.value !== state.score) {
      context.font = font(30, 'bold');
      scoreWidthCache = { value: state.score, width: context.measureText(String(state.score)).width };
    }
    text(`✦ ${state.discoveries}/${state.planets.length}`, 1254 - scoreWidthCache.width - 14, 36, 15, PALETTE.text, 'right', 'bold');

    // Once all nine are scanned, the run can end early: a gold banner invites the
    // player to fly back to a station, and every second left becomes bonus points
    // (world.js ends the run on arrival). The banner sits top-centre, in the space
    // the old timer glass used to occupy.
    if (state.discoveries === state.planets.length && !state.over) {
      const msg = t('submitHint', lang);
      context.font = font(15, 'bold');
      const bw = context.measureText(msg).width + 36;
      const bx = FIELD.width / 2 - bw / 2;
      context.fillStyle = 'rgba(70, 50, 8, 0.92)';
      roundRect(bx, 10, bw, 40, 20);
      context.fill();
      context.strokeStyle = 'rgba(242, 201, 76, 0.9)';
      context.lineWidth = 1.5;
      context.stroke();
      text(msg, FIELD.width / 2, 22, 15, '#ffe9a8', 'center', 'bold');
    }

    // Storm / refuel notices: a pill at the bottom centre, clear of every planet and badge.
    if (state.inStorm || state.refuelling) {
      const storm = state.inStorm;
      const label = storm ? t('storm', lang) : t('refuel', lang);
      context.font = font(15, 'bold');
      const w = context.measureText(label).width + 44;
      const x = FIELD.width / 2 - w / 2;
      const y = 668;
      const pulse = storm ? 0.75 + 0.25 * Math.sin(state.elapsed * 6) : 1;
      context.fillStyle = storm ? 'rgba(92, 14, 20, 0.9)' : 'rgba(10, 60, 44, 0.9)';
      roundRect(x, y, w, 30, 15);
      context.fill();
      context.strokeStyle = storm ? `rgba(255, 122, 110, ${pulse})` : 'rgba(88, 224, 160, 0.9)';
      context.lineWidth = 1.6;
      context.stroke();
      context.fillStyle = storm ? `rgba(255, 122, 110, ${pulse})` : '#58e0a0';
      circle(x + 17, y + 15, 4.5);
      context.textBaseline = 'middle';
      text(label, x + 30, y + 16, 15, storm ? '#ffe1dc' : '#d3ffe9', 'left', 'bold');
    }
    // Storm danger: a red glow creeping in from the frame's edges.
    if (state.inStorm) {
      const a = 0.3 + 0.12 * Math.sin(state.elapsed * 6);
      const fw = canvas.width;
      const fh = canvas.height;
      const band = 56 * view.scale;
      context.save();
      context.setTransform(1, 0, 0, 1, 0, 0);
      const edges = [
        [0, 0, 0, band, 0, 0, fw, band],
        [0, fh, 0, fh - band, 0, fh - band, fw, band],
        [0, 0, band, 0, 0, 0, band, fh],
        [fw, 0, fw - band, 0, fw - band, 0, band, fh],
      ];
      for (const [gx0, gy0, gx1, gy1, rx, ry, rw, rh] of edges) {
        const edge = context.createLinearGradient(gx0, gy0, gx1, gy1);
        edge.addColorStop(0, `rgba(255, 70, 60, ${a})`);
        edge.addColorStop(1, 'rgba(255, 70, 60, 0)');
        context.fillStyle = edge;
        context.fillRect(rx, ry, rw, rh);
      }
      context.restore();
    }
  }

  function drawLog(state, lang) {
    const count = state.log.length;
    const detailed = Math.min(count, LOG.detailed);
    const older = count - detailed;
    // 14px everywhere (Nâu's floor): title 38 + one full card (54) + divider 8 +
    // compact rows at a 21px line height. Nine entries take 268px, so the panel
    // ends at y=330 — clear of Hành Tinh Tím's call-out. The legend is gone: each
    // compact row carries its unit ("+30 dữ liệu"), so the colours need no key.
    const h = count === 0
      ? 38 + 36
      : 38 + detailed * LOG.entryH + (older > 0 ? 8 + older * LOG.rowH : 0);
    glass(LOG.x, LOG.y, LOG.w, h, 12);
    context.textBaseline = 'top';
    text(`✦ ${t('logTitle', lang)}`, LOG.x + 14, LOG.y + 10, 14, PALETTE.logTitle, 'left', 'bold');
    // The hairline rule under the title sits in the same place every frame.
    const rule = cachedGrad('log-rule', () => {
      const g = context.createLinearGradient(LOG.x + 14, 0, LOG.x + LOG.w - 14, 0);
      g.addColorStop(0, 'rgba(143, 216, 255, 0.6)');
      g.addColorStop(1, 'rgba(143, 216, 255, 0)');
      return g;
    });
    context.fillStyle = rule;
    context.fillRect(LOG.x + 14, LOG.y + 30, LOG.w - 28, 1);
    if (count === 0) {
      wrapText(t('logEmpty', lang), LOG.x + 14, LOG.y + 40, LOG.w - 28, 14, PALETTE.muted);
      return;
    }
    // The entries' text is laid out once per log content: truncate() and wrapLines()
    // call measureText per word/character, and the entries never change once logged.
    // The key lists every entry, so two different discovery orders can never share
    // a layout; a new discovery or a language switch rebuilds it.
    const layoutKey = `${lang}:${state.log.map((e) => e.key).join(',')}`;
    if (logLayout.key !== layoutKey) {
      const items = state.log.map((entry) => ({
        kind: entry.kind,
        amount: entry.amount,
        nameDetailed: truncate(entry.name[lang], LOG.w - 48, 14, 'bold'),
        nameCompact: truncate(entry.name[lang], LOG.w - 140, 14, '600'),
        reward: `+${entry.amount} ${entry.kind === 'data' ? t('dataGain', lang) : t('fuelGain', lang)}`,
        // One line at 14px, truncated with … so a long find reads as an excerpt,
        // never as a sentence cut off mid-word (wrapLines()[0] had no ellipsis).
        line: truncate(entry.text[lang], LOG.w - 46, 14, '600'),
      }));
      logLayout = { key: layoutKey, items, legendW: 0 };
    }
    const items = logLayout.items;
    // Newest discovery: the full card (name, reward with its unit, what was found).
    for (let i = 0; i < detailed; i += 1) {
      const item = items[i];
      const y = LOG.y + 38 + i * LOG.entryH;
      context.fillStyle = item.kind === 'data' ? PALETTE.cyan : PALETTE.fuel;
      circle(LOG.x + 20, y + 7, 4);
      // Name on its own line, truncated with … so it can never run past the panel.
      text(item.nameDetailed, LOG.x + 32, y, 14, PALETTE.text, 'left', 'bold');
      text(item.reward, LOG.x + 32, y + 18, 14, item.kind === 'data' ? PALETTE.cyan : PALETTE.fuel, 'left', 'bold');
      text(item.line, LOG.x + 32, y + 36, 14, PALETTE.muted, 'left', '600');
    }
    // Every earlier discovery stays in the log as one compact row: name left, reward
    // with its unit right, at a 21px line height, 14px semi-bold.
    let y = LOG.y + 38 + detailed * LOG.entryH;
    if (older > 0) {
      context.strokeStyle = 'rgba(120, 200, 255, 0.22)';
      context.lineWidth = 1;
      context.beginPath();
      context.moveTo(LOG.x + 14, y + 1);
      context.lineTo(LOG.x + LOG.w - 14, y + 1);
      context.stroke();
      y += 8;
      for (let i = detailed; i < count; i += 1) {
        const item = items[i];
        const color = item.kind === 'data' ? PALETTE.cyan : PALETTE.fuel;
        context.fillStyle = color;
        circle(LOG.x + 20, y + 7, 3);
        text(item.nameCompact, LOG.x + 32, y, 14, PALETTE.text, 'left', '600');
        text(item.reward, LOG.x + LOG.w - 14, y, 14, color, 'right', 'bold');
        y += LOG.rowH;
      }
    }
  }

  /** Shorten `value` with … until it fits `maxWidth` at the given size. */
  function truncate(value, maxWidth, size, weight) {
    context.font = `${weight ? `${weight} ` : ''}${size}px ${FONT}`;
    if (context.measureText(value).width <= maxWidth) return value;
    let cut = value.length;
    while (cut > 0 && context.measureText(`${value.slice(0, cut)}…`).width > maxWidth) cut -= 1;
    return `${value.slice(0, cut)}…`;
  }

  /** Split `value` into at most two lines that fit `maxWidth` (measuring only). */
  function wrapLines(value, maxWidth, size) {
    const words = value.split(' ');
    const out = [];
    let line = '';
    context.font = `${size}px ${FONT}`;
    for (const word of words) {
      const test = line === '' ? word : `${line} ${word}`;
      if (context.measureText(test).width > maxWidth && line !== '') {
        out.push(line);
        line = word;
        if (out.length >= 2) return out;
      } else {
        line = test;
      }
    }
    if (line !== '' && out.length < 2) out.push(line);
    return out;
  }

  /** One short line, wrapped to at most two lines at the given width. */
  function wrapText(value, x, y, maxWidth, size, color) {
    const lines = wrapLines(value, maxWidth, size);
    for (let i = 0; i < lines.length; i += 1) {
      text(lines[i], x, y + i * (size + 2), size, color, 'left');
    }
  }

  function drawMinimap(state) {
    const sx = MINIMAP.w / FIELD.width;
    const sy = MINIMAP.h / FIELD.height;
    glass(MINIMAP.x, MINIMAP.y, MINIMAP.w, MINIMAP.h, 10);
    context.save();
    roundRect(MINIMAP.x + 1, MINIMAP.y + 1, MINIMAP.w - 2, MINIMAP.h - 2, 9);
    context.clip();
    context.strokeStyle = 'rgba(120, 200, 255, 0.1)';
    context.lineWidth = 1;
    context.beginPath();
    for (let i = 1; i < 6; i += 1) {
      context.moveTo(MINIMAP.x + (MINIMAP.w * i) / 6, MINIMAP.y);
      context.lineTo(MINIMAP.x + (MINIMAP.w * i) / 6, MINIMAP.y + MINIMAP.h);
    }
    for (let i = 1; i < 3; i += 1) {
      context.moveTo(MINIMAP.x, MINIMAP.y + (MINIMAP.h * i) / 3);
      context.lineTo(MINIMAP.x + MINIMAP.w, MINIMAP.y + (MINIMAP.h * i) / 3);
    }
    context.stroke();
    for (const storm of state.storms) {
      context.fillStyle = 'rgba(170, 100, 230, 0.35)';
      circle(MINIMAP.x + storm.x * sx, MINIMAP.y + storm.y * sy, Math.max(3, storm.r * sx));
    }
    for (const station of state.stations) {
      context.fillStyle = '#58e0a0';
      context.fillRect(MINIMAP.x + station.x * sx - 3, MINIMAP.y + station.y * sy - 3, 6, 6);
    }
    for (const planet of state.planets) {
      context.fillStyle = planet.scanned ? PALETTE.gold : PLANET_COLORS[planet.type].base;
      circle(MINIMAP.x + planet.x * sx, MINIMAP.y + planet.y * sy, planet.scanned ? 4 : 3);
    }
    const ship = state.ship;
    context.translate(MINIMAP.x + ship.x * sx, MINIMAP.y + ship.y * sy);
    context.rotate(ship.angle);
    context.fillStyle = '#ffffff';
    context.beginPath();
    context.moveTo(6, 0);
    context.lineTo(-4, -4);
    context.lineTo(-4, 4);
    context.closePath();
    context.fill();
    context.restore();
  }

  // ---------- screens ----------

  /** The dark wash behind a full-screen panel. */
  function dim(alpha) {
    context.fillStyle = `rgba(3, 5, 16, ${alpha})`;
    context.fillRect(-400, -400, FIELD.width + 800, FIELD.height + 800);
  }

  function goldFill(y0, y1) {
    // The gold title gradient depends only on its two y stops; the title and summary
    // screens reuse the same few, so it is cached instead of rebuilt every frame.
    return cachedGrad(`gold:${y0},${y1}`, () => {
      const gold = context.createLinearGradient(0, y0, 0, y1);
      gold.addColorStop(0, '#fff3c4');
      gold.addColorStop(0.55, '#f2c94c');
      gold.addColorStop(1, '#e39a2e');
      return gold;
    });
  }

  function drawPanelScreen(title, lines, prompt) {
    dim(0.55);
    const w = 640;
    const h = 150 + lines.length * 34 + 70;
    const x = (FIELD.width - w) / 2;
    const y = (FIELD.height - h) / 2;
    glass(x, y, w, h, 16, true);
    context.textBaseline = 'alphabetic';
    textGlow(title, FIELD.width / 2, y + 72, 44, PALETTE.text, 'center', 'bold', 'rgba(120, 200, 255, 0.7)', 16);
    for (let i = 0; i < lines.length; i += 1) {
      text(lines[i], FIELD.width / 2, y + 122 + i * 34, 20, PALETTE.muted, 'center');
    }
    text(prompt, FIELD.width / 2, y + h - 36, 20, PALETTE.gold, 'center', 'bold');
  }

  /** The ship's hull at the origin, pointing along +x (the caller translates, rotates, scales). */
  function drawHull(thrusting, elapsed) {
    // Engine flame: a wide orange plume with a white-hot core, flickering.
    const flick = thrusting ? 20 + Math.sin(elapsed * 40) * 5 + Math.sin(elapsed * 23) * 3 : 5 + Math.sin(elapsed * 9) * 1.5;
    const plume = context.createLinearGradient(-16, 0, -18 - flick - 14, 0);
    plume.addColorStop(0, thrusting ? 'rgba(255, 214, 130, 0.95)' : 'rgba(140, 215, 255, 0.8)');
    plume.addColorStop(0.5, thrusting ? 'rgba(255, 130, 50, 0.6)' : 'rgba(90, 170, 255, 0.3)');
    plume.addColorStop(1, 'rgba(255, 90, 30, 0)');
    context.fillStyle = plume;
    context.beginPath();
    context.moveTo(-15, -8);
    context.quadraticCurveTo(-18 - flick * 0.6, -6, -18 - flick - 14, 0);
    context.quadraticCurveTo(-18 - flick * 0.6, 6, -15, 8);
    context.closePath();
    context.fill();
    if (thrusting) {
      context.fillStyle = 'rgba(255, 255, 240, 0.95)';
      context.beginPath();
      context.moveTo(-16, -3.5);
      context.lineTo(-18 - flick * 0.55, 0);
      context.lineTo(-16, 3.5);
      context.closePath();
      context.fill();
    }
    // Swept wings behind the fuselage. All three hull gradients live in the ship's
    // own coordinates (the caller already translated/rotated/scaled), so they are
    // constant and cached; only the engine plume varies (its length flickers).
    const wing = cachedGrad('hull-wing', () => {
      const g = context.createLinearGradient(0, -18, 0, 18);
      g.addColorStop(0, '#8fa6d6');
      g.addColorStop(0.5, '#dfe9ff');
      g.addColorStop(1, '#6f86b8');
      return g;
    });
    context.fillStyle = wing;
    // The outline is the hull's own deep blue, not black: light and shadow separate
    // the ship from the sky, and a uniform black edge is what makes the flat look.
    context.strokeStyle = 'rgba(60, 80, 130, 0.7)';
    context.lineWidth = 1.2;
    context.lineJoin = 'round';
    context.beginPath();
    context.moveTo(6, 0);
    context.lineTo(-12, -17);
    context.lineTo(-19, -17);
    context.lineTo(-14, -4);
    context.lineTo(-14, 4);
    context.lineTo(-19, 17);
    context.lineTo(-12, 17);
    context.closePath();
    context.fill();
    context.stroke();
    context.fillStyle = PALETTE.shipAccent;
    context.fillRect(-18.5, -17.6, 7, 2.6);
    context.fillRect(-18.5, 15, 7, 2.6);
    // Fuselage.
    const hull = cachedGrad('hull-body', () => {
      const g = context.createLinearGradient(0, -8, 0, 8);
      g.addColorStop(0, '#ffffff');
      g.addColorStop(0.55, '#d3def8');
      g.addColorStop(1, '#8c9fcc');
      return g;
    });
    context.fillStyle = hull;
    context.beginPath();
    context.moveTo(26, 0);
    context.quadraticCurveTo(12, -8.5, -14, -6.5);
    context.lineTo(-18, -3.5);
    context.lineTo(-18, 3.5);
    context.lineTo(-14, 6.5);
    context.quadraticCurveTo(12, 8.5, 26, 0);
    context.closePath();
    context.fill();
    context.stroke();
    // Cockpit glass with a glint.
    const glassFill = cachedGrad('hull-cockpit', () => {
      const g = context.createLinearGradient(2, -4, 14, 4);
      g.addColorStop(0, '#bff0ff');
      g.addColorStop(1, '#2f8fd6');
      return g;
    });
    context.fillStyle = glassFill;
    context.beginPath();
    context.ellipse(8, 0, 7, 3.6, 0, 0, TAU);
    context.fill();
    context.fillStyle = 'rgba(255, 255, 255, 0.85)';
    context.beginPath();
    context.ellipse(10.5, -1.2, 2.4, 0.9, 0, 0, TAU);
    context.fill();
    context.fillStyle = PALETTE.shipAccent;
    context.fillRect(-12, -1.3, 9, 2.6);
  }

  function drawTitle(state, best, lang) {
    dim(0.5);
    const w = 860;
    const h = 460;
    const x = (FIELD.width - w) / 2;
    const y = (FIELD.height - h) / 2;
    glass(x, y, w, h, 18, true);

    // Title art along the top of the panel: a big world rising at the left, the survey
    // ship flying a dotted course toward a far moon. The scene fills the frame now —
    // the art strip is 200px, the ringed giant is cropped hard against its bottom
    // edge, and the name below it is the biggest thing on the screen.
    const artH = 200;
    context.save();
    roundRect(x + 1.5, y + 1.5, w - 3, h - 3, 17);
    context.clip();
    context.beginPath();
    context.rect(x, y, w, artH);
    context.clip();
    // The title art never moves (the panel is centred, fixed size), so its sky,
    // nebula puffs and sparkle field are built once, not once a frame. The sparkle
    // field used to allocate a fresh 150-number array on every frame.
    const sky = cachedGrad('title-sky', () => {
      const g = context.createLinearGradient(x, y, x + w, y + artH);
      g.addColorStop(0, '#1a1556');
      g.addColorStop(0.5, '#0d1a4a');
      g.addColorStop(1, '#2a124a');
      return g;
    });
    context.fillStyle = sky;
    context.fillRect(x, y, w, artH);
    const puffs = [[x + 260, y + 30, 170, 'rgba(120, 90, 240, 0.4)'], [x + 640, y + 120, 200, 'rgba(210, 80, 150, 0.28)'], [x + 470, y + 60, 150, 'rgba(40, 170, 200, 0.22)']];
    for (let pi = 0; pi < puffs.length; pi += 1) {
      const [px, py, pr, color] = puffs[pi];
      const puff = cachedGrad(`title-puff:${pi}`, () => {
        const g = context.createRadialGradient(px, py, 0, px, py, pr);
        g.addColorStop(0, color);
        g.addColorStop(1, 'rgba(0, 0, 0, 0)');
        return g;
      });
      context.fillStyle = puff;
      context.fillRect(px - pr, py - pr, pr * 2, pr * 2);
    }
    const sparks = titleSparks;
    for (let i = 0; i < 50; i += 1) {
      context.globalAlpha = 0.35 + 0.65 * Math.abs(Math.sin(state.elapsed * 1.5 + sparks[i * 3 + 2] * 9));
      context.fillStyle = '#ffffff';
      circle(x + sparks[i * 3] * w, y + sparks[i * 3 + 1] * artH, 0.6 + sparks[i * 3 + 2] * 1.1);
    }
    context.globalAlpha = 1;
    const giant = state.planets.find((p) => p.type === 'ringed') || state.planets[0];
    const moon = state.planets.find((p) => p.type === 'ocean') || state.planets[0];
    drawPlanetBody(giant, x + 150, y + 150, 130 / giant.r, state.elapsed);
    drawPlanetBody(moon, x + w - 130, y + 100, 40 / moon.r, state.elapsed);
    // The plotted course.
    const sxp = x + w - 300;
    const syp = y + 130;
    context.strokeStyle = 'rgba(143, 216, 255, 0.7)';
    context.lineWidth = 1.6;
    context.setLineDash([5, 7]);
    context.lineDashOffset = -state.elapsed * 14;
    context.beginPath();
    context.moveTo(x + 250, y + 170);
    context.quadraticCurveTo(x + 420, y + 185, sxp - 30, syp + 8);
    context.moveTo(sxp + 40, syp - 12);
    context.quadraticCurveTo(x + w - 190, y + 90, x + w - 134, y + 100);
    context.stroke();
    context.setLineDash([]);
    context.translate(sxp, syp + Math.sin(state.elapsed * 1.6) * 2.5);
    context.rotate(-0.3);
    context.scale(2.1, 2.1);
    const shipGlow = cachedGrad('title-shipglow', () => {
      const g = context.createRadialGradient(0, 0, 4, 0, 0, 34);
      g.addColorStop(0, 'rgba(255, 170, 80, 0.35)');
      g.addColorStop(1, 'rgba(255, 170, 80, 0)');
      return g;
    });
    context.fillStyle = shipGlow;
    context.fillRect(-34, -34, 68, 68);
    drawHull(true, state.elapsed);
    context.restore();
    const edge = cachedGrad('title-edge', () => {
      const g = context.createLinearGradient(x, 0, x + w, 0);
      g.addColorStop(0, 'rgba(140, 205, 255, 0)');
      g.addColorStop(0.5, 'rgba(140, 205, 255, 0.7)');
      g.addColorStop(1, 'rgba(140, 205, 255, 0)');
      return g;
    });
    context.fillStyle = edge;
    context.fillRect(x, y + artH - 0.6, w, 1.2);

    context.textBaseline = 'alphabetic';
    // The name is 60px — 8.3% of the 720px field, so it reads as a game name,
    // not a board label. Gold appears in exactly three places on this screen:
    // the name, the start button, the ship's flame.
    textGlow(`✦ ${t('title', lang)} ✦`, FIELD.width / 2, y + 268, 60, goldFill(y + 210, y + 272), 'center', 'bold', 'rgba(242, 201, 76, 0.75)', 22);
    text(t('subtitle', lang), FIELD.width / 2, y + 300, 19, '#b9c8ea', 'center');
    // One line of instructions; the full rules live behind the "Cách chơi" button
    // (DOM overlay, main.js). The old four lines made the screen read like a
    // text board before the player had seen the game.
    context.font = font(17);
    const howW = context.measureText(t('howShort', lang)).width;
    context.fillStyle = PALETTE.cyan;
    circle(FIELD.width / 2 - howW / 2 - 14, y + 330, 3.5);
    text(t('howShort', lang), FIELD.width / 2, y + 336, 17, PALETTE.text, 'center');
    if (best > 0) text(`${t('best', lang)}: ${best}`, FIELD.width / 2, y + 366, 16, PALETTE.muted, 'center');
    // Two buttons in one centred row: the glowing gold start button (the main
    // action) and a quieter "Cách chơi" pill beside it. The how-to pill is cyan,
    // not gold — gold stays in exactly three places on this screen (name, start
    // button, ship flame). Its rect is stored for the click hit-test in main.js.
    const buttons = titleButtonLayout(lang, (txt, size) => {
      context.font = font(size, 'bold');
      return context.measureText(txt).width;
    });
    titleHowToRect = buttons.howto;
    const blink = 0.65 + 0.35 * Math.sin(state.elapsed * 4);
    context.save();
    context.shadowColor = `rgba(242, 201, 76, ${0.7 * blink})`;
    context.shadowBlur = 18 * view.scale;
    context.fillStyle = 'rgba(70, 50, 8, 0.9)';
    roundRect(buttons.start.x, buttons.start.y, buttons.start.w, 42, 21);
    context.fill();
    context.restore();
    context.strokeStyle = `rgba(242, 201, 76, ${0.5 + 0.5 * blink})`;
    context.lineWidth = 1.6;
    roundRect(buttons.start.x, buttons.start.y, buttons.start.w, 42, 21);
    context.stroke();
    text(t('startPrompt', lang), buttons.start.x + buttons.start.w / 2, buttons.start.y + 28, 21, '#ffe9a8', 'center', 'bold');
    context.fillStyle = 'rgba(10, 18, 38, 0.9)';
    roundRect(buttons.howto.x, buttons.howto.y, buttons.howto.w, 42, 21);
    context.fill();
    context.strokeStyle = 'rgba(120, 200, 255, 0.55)';
    context.lineWidth = 1.5;
    roundRect(buttons.howto.x, buttons.howto.y, buttons.howto.w, 42, 21);
    context.stroke();
    text(t('howTitle', lang), buttons.howto.x + buttons.howto.w / 2, buttons.howto.y + 27, 18, '#cfe6ff', 'center', 'bold');
  }

  function drawOver(state, best, lang) {
    const reason = state.overReason === 'fuel' ? t('outOfFuel', lang)
      : state.overReason === 'done' ? `${t('submitted', lang)} · +${state.timeBonus || 0} ${t('timeBonus', lang)}`
      : t('timeUp', lang);
    // The summary lists every discovery of the run, oldest first, each with its unit.
    const entries = state.log.slice().reverse();
    const rows = Math.max(1, Math.ceil(entries.length / 2));
    const w = 720;
    const h = 258 + rows * 26 + (entries.length > 0 ? 34 : 0);
    const x = (FIELD.width - w) / 2;
    const y = (FIELD.height - h) / 2;
    dim(0.55);
    glass(x, y, w, h, 16, true);
    context.textBaseline = 'alphabetic';
    textGlow(t('overTitle', lang), FIELD.width / 2, y + 62, 38, goldFill(y + 28, y + 66), 'center', 'bold', 'rgba(242, 201, 76, 0.7)', 18);
    text(`${reason} · ${t('overPlanets', lang)}: ${state.discoveries}/${state.planets.length}`, FIELD.width / 2, y + 100, 19, PALETTE.muted, 'center');
    text(`${t('overScore', lang)}: ${state.score} · ${t('overFuel', lang)}: ${Math.round(state.ship.fuel)} · ${t('best', lang)}: ${Math.max(best, state.score)}`, FIELD.width / 2, y + 130, 19, PALETTE.text, 'center');
    text(`✦ ${t('logTitle', lang)}`, FIELD.width / 2, y + 172, 16, PALETTE.logTitle, 'center', 'bold');
    const colW = (w - 80) / 2;
    let sumData = 0;
    let sumFuel = 0;
    if (entries.length === 0) {
      text(t('overNone', lang), FIELD.width / 2, y + 204, 16, PALETTE.muted, 'center');
    }
    for (let i = 0; i < entries.length; i += 1) {
      const entry = entries[i];
      const isData = entry.kind === 'data';
      if (isData) sumData += entry.amount;
      else sumFuel += entry.amount;
      const color = isData ? PALETTE.cyan : PALETTE.fuel;
      const cx = x + 34 + Math.floor(i / rows) * (colW + 12);
      const cy = y + 204 + (i % rows) * 26;
      if ((i % rows) % 2 === 0) {
        context.fillStyle = 'rgba(120, 180, 255, 0.07)';
        roundRect(cx - 4, cy - 18, colW + 12, 25, 6);
        context.fill();
      }
      text(`${i + 1}.`, cx + 18, cy, 14, PALETTE.muted, 'right');
      text(truncate(entry.name[lang], colW - 130, 15), cx + 26, cy, 15, PALETTE.text, 'left');
      text(`+${entry.amount} ${isData ? t('dataGain', lang) : t('fuelGain', lang)}`, cx + colW, cy, 14, color, 'right', 'bold');
    }
    if (entries.length > 0) {
      const ty = y + 204 + rows * 26 + 8;
      context.font = `bold 15px ${FONT}`;
      const left = `${t('overTotal', lang)}: ${sumData} ${t('legendData', lang)}`;
      const right = `  ·  +${sumFuel} ${t('overFromPlanets', lang)}`;
      const leftW = context.measureText(left).width;
      const rightW = context.measureText(right).width;
      const start = FIELD.width / 2 - (leftW + rightW) / 2;
      text(left, start, ty, 15, PALETTE.gold, 'left', 'bold');
      text(right, start + leftW, ty, 15, PALETTE.fuel, 'left', 'bold');
    }
    text(t('againPrompt', lang), FIELD.width / 2, y + h - 28, 20, '#ffe08a', 'center', 'bold');
  }

  function drawShip(state) {
    const ship = state.ship;
    // Thrust + burst particles: glowing motes, drawn additively under the hull.
    context.save();
    context.globalCompositeOperation = 'lighter';
    for (const p of state.particles) {
      if (!p.active) continue;
      const k = Math.max(0, p.life / p.max);
      context.fillStyle = p.color;
      context.globalAlpha = k * 0.22;
      circle(p.x, p.y, p.size * (2.6 + (1 - k) * 1.4));
      context.globalAlpha = k;
      circle(p.x, p.y, p.size * (0.55 + k * 0.6));
    }
    context.restore();
    context.globalAlpha = 1;
    if (ship.invulnerable > 0 && Math.floor(ship.invulnerable * 10) % 2 === 0) return;
    // Fake-3D lift: a soft shadow below the hull so the ship floats over the chart.
    const sh = context.createRadialGradient(ship.x + 8, ship.y + 14, 0, ship.x + 8, ship.y + 14, 40);
    sh.addColorStop(0, 'rgba(0, 0, 0, 0.30)');
    sh.addColorStop(1, 'rgba(0, 0, 0, 0)');
    context.fillStyle = sh;
    context.beginPath();
    context.ellipse(ship.x + 8, ship.y + 14, 40, 22, 0, 0, Math.PI * 2);
    context.fill();
    // A warm amber halo so the ship is the brightest thing in the scene (Nâu: the
    // ship must be the first thing the eye finds, against the cold dark sky). The
    // halo is the only warm glow near the ship: no gold ring or check sits next to
    // it, so the eye goes to the ship first, not to finished work.
    const halo = context.createRadialGradient(ship.x, ship.y, 8, ship.x, ship.y, 70);
    halo.addColorStop(0, 'rgba(255, 170, 80, 0.3)');
    halo.addColorStop(1, 'rgba(255, 170, 80, 0)');
    context.fillStyle = halo;
    context.fillRect(ship.x - 70, ship.y - 70, 140, 140);
    context.save();
    context.translate(ship.x, ship.y);
    context.rotate(ship.angle);
    context.scale(SHIP_SCALE, SHIP_SCALE);
    drawHull(ship.thrusting, state.elapsed);
    context.restore();
  }

  resize();
  window.addEventListener('resize', resize);
  return {
    draw(state, screen, best, lang, ui) {
      return drawFrame(state, screen, best, lang, ui);
    },
    view() {
      return view;
    },
    toField(clientX, clientY) {
      const rect = canvas.getBoundingClientRect();
      const deviceX = (clientX - rect.left) * (canvas.width / rect.width);
      const deviceY = (clientY - rect.top) * (canvas.height / rect.height);
      if (rotated) {
        // Inverse of the rotated draw transform: (x, y) -> (view.x + H*s - y*s, view.y + x*s).
        return {
          x: (deviceY - view.y) / view.scale,
          y: (view.x + FIELD.height * view.scale - deviceX) / view.scale,
        };
      }
      return {
        x: (deviceX - view.x) / view.scale,
        y: (deviceY - view.y) / view.scale,
      };
    },
    setRotated(value) {
      rotated = Boolean(value);
      // The painted backdrop is built for the current view geometry; drop it so
      // the next frame repaints it for the rotated strip.
      backdrop = null;
      resize();
    },
    isRotated() {
      return rotated;
    },
    /** The title screen's "Cách chơi" pill in field coordinates (null off-title). */
    howToRect() {
      return titleHowToRect;
    },
  };

  function drawFrame(state, screen, best, lang, ui) {
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.globalAlpha = 1;
    context.globalCompositeOperation = 'source-over';
    // Only drawTitle sets the how-to rect; clear it so a stale rect from the
    // title screen never answers clicks on another screen.
    titleHowToRect = null;
    drawSpace(state);
    drawStorms(state, lang);
    drawStations(state, lang);
    drawAsteroids(state);
    for (const planet of state.planets) drawPlanet(state, planet, lang);
    if (ui.navTarget && screen !== SCREEN_TITLE) {
      // The plotted course: a dashed line to a pulsing marker.
      const pulse = 0.5 + 0.5 * Math.sin(state.elapsed * 6);
      context.strokeStyle = 'rgba(127, 216, 255, 0.85)';
      context.lineWidth = 2;
      context.setLineDash([6, 6]);
      context.lineDashOffset = -state.elapsed * 30;
      context.beginPath();
      context.moveTo(state.ship.x, state.ship.y);
      context.lineTo(ui.navTarget.x, ui.navTarget.y);
      context.stroke();
      context.setLineDash([]);
      context.fillStyle = 'rgba(127, 216, 255, 0.25)';
      circle(ui.navTarget.x, ui.navTarget.y, 12 + pulse * 5);
      context.fillStyle = '#bfeeff';
      circle(ui.navTarget.x, ui.navTarget.y, 5);
      context.strokeStyle = PALETTE.cyan;
      context.lineWidth = 1.6;
      context.beginPath();
      context.arc(ui.navTarget.x, ui.navTarget.y, 11, 0, TAU);
      context.stroke();
    }
    drawShip(state);
    if (screen === SCREEN_TITLE) {
      drawTitle(state, best, lang);
      return;
    }
    drawHud(state, lang);
    drawLog(state, lang);
    drawMinimap(state);
    if (screen === SCREEN_PAUSED) drawPanelScreen(t('paused', lang), [t('pausedLine', lang)], t('resumePrompt', lang));
    else if (screen === SCREEN_OVER) drawOver(state, best, lang);
    else if (screen === SCREEN_BYE) drawPanelScreen(t('byeTitle', lang), [t('byeLine', lang)], t('backPrompt', lang));
  }

}
