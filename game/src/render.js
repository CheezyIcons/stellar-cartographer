// Stellar Cartographer — drawing only: the world's state and the current screen in,
// pixels out. The 1280x720 playfield is scaled to fit the window and centred, the
// margin filled with the backdrop colour. Every planet is a distinct flat-vector world
// (ringed gas giant, cratered moon, ice world, lava world, green world, desert, ocean)
// so the chart reads as places in one frame; the ship is one recognisable silhouette.

import { FIELD, FONT, PALETTE } from './config.js';
import { t } from './strings.js';

export const SCREEN_TITLE = 'title';
export const SCREEN_PLAY = 'play';
export const SCREEN_PAUSED = 'paused';
export const SCREEN_OVER = 'over';
export const SCREEN_BYE = 'bye';

const LOG = { x: 1010, y: 64, w: 254, entryH: 58 };
const MINIMAP = { x: 24, y: 612, w: 180, h: 90 };

const PLANET_COLORS = {
  moon: { base: '#b8bcc4', dark: '#7d838e', light: '#e8ebf0' },
  desert: { base: '#d9a75e', dark: '#a67c3a', light: '#f0cf96' },
  green: { base: '#4fae5f', dark: '#2c7a3d', light: '#8fd694' },
  ice: { base: '#a8d8ea', dark: '#6fa8c4', light: '#eaf7ff' },
  ringed: { base: '#e08a4d', dark: '#b25f2c', light: '#f7c489' },
  lava: { base: '#8c2f22', dark: '#5c1a12', light: '#ff7a3c' },
  ocean: { base: '#2f6fb3', dark: '#1d4a7d', light: '#7ab8e8' },
  comet: { base: '#cfe3f0', dark: '#8fb3cc', light: '#ffffff' },
  violet: { base: '#8a5fc0', dark: '#5a3a8c', light: '#c09df0' },
};

/** Deterministic pseudo-random from a seed in [0,1): crater/crack placement per planet. */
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

export function createRenderer(canvas) {
  const context = canvas.getContext('2d');
  const view = { scale: 1, x: 0, y: 0 };
  // Landscape presentation on a portrait phone: the 1280x720 field is drawn turned
  // 90° (see resize/drawFrame/toField). iOS Safari never supports
  // screen.orientation.lock, so this renderer-level rotation is the only way.
  let rotated = false;
  const fonts = new Map();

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

  function text(value, x, y, size, color, align, weight) {
    const key = `${weight || ''}${size}`;
    if (!fonts.has(key)) fonts.set(key, `${weight ? `${weight} ` : ''}${size}px ${FONT}`);
    context.font = fonts.get(key);
    context.fillStyle = color;
    context.textAlign = align || 'left';
    context.fillText(value, x, y);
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
    context.arc(x, y, r, 0, Math.PI * 2);
    context.fill();
  }

  // ---------- space backdrop ----------

  function drawSpace(state) {
    const grad = context.createLinearGradient(0, 0, 0, FIELD.height);
    grad.addColorStop(0, PALETTE.spaceTop);
    grad.addColorStop(1, PALETTE.spaceBottom);
    context.fillStyle = grad;
    context.fillRect(0, 0, FIELD.width, FIELD.height);

    for (const neb of state.nebulae) {
      const g = context.createRadialGradient(neb.x, neb.y, 0, neb.x, neb.y, neb.r);
      g.addColorStop(0, neb.color);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      context.globalAlpha = 0.14;
      context.fillStyle = g;
      context.fillRect(neb.x - neb.r, neb.y - neb.r, neb.r * 2, neb.r * 2);
    }
    context.globalAlpha = 1;

    const cx = FIELD.width / 2;
    const cy = FIELD.height / 2;
    for (const star of state.stars) {
      const parallax = star.layer === 0 ? 0.02 : star.layer === 1 ? 0.05 : 0.1;
      const x = star.x - (state.ship.x - cx) * parallax;
      const y = star.y - (state.ship.y - cy) * parallax;
      const alpha = 0.55 + 0.45 * Math.sin(state.elapsed * 2 + star.tw);
      context.globalAlpha = Math.max(0.25, Math.min(1, alpha));
      context.fillStyle = '#ffffff';
      context.fillRect(x, y, star.size, star.size);
    }
    context.globalAlpha = 1;
  }

  function drawStorms(state) {
    for (const storm of state.storms) {
      const g = context.createRadialGradient(storm.x, storm.y, 0, storm.x, storm.y, storm.r);
      g.addColorStop(0, 'rgba(150, 80, 200, 0.28)');
      g.addColorStop(1, 'rgba(150, 80, 200, 0)');
      context.fillStyle = g;
      context.fillRect(storm.x - storm.r, storm.y - storm.r, storm.r * 2, storm.r * 2);
      context.strokeStyle = 'rgba(190, 130, 230, 0.7)';
      context.lineWidth = 2;
      context.setLineDash([10, 8]);
      context.lineDashOffset = -state.elapsed * 18;
      context.beginPath();
      context.arc(storm.x, storm.y, storm.r * 0.82, 0, Math.PI * 2);
      context.stroke();
      context.setLineDash([]);
    }
  }

  function drawStations(state) {
    for (const station of state.stations) {
      if (station.refuelling) {
        context.strokeStyle = 'rgba(88, 224, 160, 0.8)';
        context.lineWidth = 3;
        context.beginPath();
        context.arc(station.x, station.y, 30 + Math.sin(state.elapsed * 6) * 3, 0, Math.PI * 2);
        context.stroke();
      }
      context.fillStyle = '#2a3446';
      context.strokeStyle = PALETTE.cyan;
      context.lineWidth = 2;
      context.beginPath();
      for (let i = 0; i < 6; i += 1) {
        const a = (i / 6) * Math.PI * 2 - Math.PI / 2;
        const px = station.x + Math.cos(a) * 20;
        const py = station.y + Math.sin(a) * 20;
        if (i === 0) context.moveTo(px, py);
        else context.lineTo(px, py);
      }
      context.closePath();
      context.fill();
      context.stroke();
      const blink = 0.5 + 0.5 * Math.sin(state.elapsed * 4);
      context.globalAlpha = 0.4 + 0.6 * blink;
      context.fillStyle = '#58e0a0';
      circle(station.x, station.y, 5);
      context.globalAlpha = 1;
      context.textBaseline = 'top';
      text('TRẠM', station.x, station.y + 26, 12, PALETTE.muted, 'center');
    }
  }

  function drawAsteroids(state) {
    for (const rock of state.asteroids) {
      context.fillStyle = '#5a6068';
      context.strokeStyle = '#3a3f47';
      context.lineWidth = 1.5;
      context.beginPath();
      for (let i = 0; i < rock.verts.length; i += 1) {
        const a = rock.rot + (i / rock.verts.length) * Math.PI * 2;
        const r = rock.r * rock.verts[i];
        const px = rock.x + Math.cos(a) * r;
        const py = rock.y + Math.sin(a) * r;
        if (i === 0) context.moveTo(px, py);
        else context.lineTo(px, py);
      }
      context.closePath();
      context.fill();
      context.stroke();
    }
  }

  // ---------- planets ----------

  function drawPlanet(state, planet, lang) {
    const c = PLANET_COLORS[planet.type];
    const r = planet.r;
    const rnd = seeded(planet.surface, 10);

    // Rings, back half: the far side of the ring passes behind the body,
    // so it is drawn first and the body covers it where they overlap.
    if (planet.type === 'ringed') {
      context.save();
      context.translate(planet.x, planet.y);
      context.rotate(-0.35);
      context.strokeStyle = 'rgba(247, 196, 137, 0.9)';
      context.lineWidth = 5;
      context.beginPath();
      context.ellipse(0, 0, r * 1.7, r * 0.42, 0, Math.PI, Math.PI * 2);
      context.stroke();
      context.strokeStyle = 'rgba(247, 196, 137, 0.45)';
      context.lineWidth = 3;
      context.beginPath();
      context.ellipse(0, 0, r * 1.9, r * 0.52, 0, Math.PI, Math.PI * 2);
      context.stroke();
      context.restore();
    }

    // Body.
    const g = context.createRadialGradient(planet.x - r * 0.3, planet.y - r * 0.35, r * 0.1, planet.x, planet.y, r);
    g.addColorStop(0, c.light);
    g.addColorStop(0.55, c.base);
    g.addColorStop(1, c.dark);
    context.fillStyle = g;
    circle(planet.x, planet.y, r);

    context.save();
    context.beginPath();
    context.arc(planet.x, planet.y, r, 0, Math.PI * 2);
    context.clip();
    if (planet.type === 'moon') {
      context.fillStyle = c.dark;
      for (let i = 0; i < 4; i += 1) {
        circle(planet.x + (rnd[i * 2] - 0.5) * r * 1.2, planet.y + (rnd[i * 2 + 1] - 0.5) * r * 1.2, r * (0.14 + rnd[(i + 4) % 10] * 0.1));
      }
    } else if (planet.type === 'ringed') {
      context.fillStyle = c.dark;
      for (let i = 0; i < 3; i += 1) {
        context.fillRect(planet.x - r, planet.y - r * 0.45 + i * r * 0.42, r * 2, r * 0.12);
      }
    } else if (planet.type === 'lava') {
      context.strokeStyle = c.light;
      context.lineWidth = 2.5;
      for (let i = 0; i < 3; i += 1) {
        context.beginPath();
        let px = planet.x - r * 0.7 + rnd[i * 3] * r * 0.4;
        let py = planet.y - r * 0.7 + i * r * 0.5;
        context.moveTo(px, py);
        for (let s = 0; s < 3; s += 1) {
          px += r * 0.35;
          py += (rnd[(i * 3 + s) % 10] - 0.5) * r * 0.4;
          context.lineTo(px, py);
        }
        context.stroke();
      }
    } else if (planet.type === 'green') {
      context.fillStyle = c.dark;
      for (let i = 0; i < 3; i += 1) {
        circle(planet.x + (rnd[i * 2] - 0.5) * r * 1.1, planet.y + (rnd[i * 2 + 1] - 0.5) * r, r * 0.3);
      }
      context.fillStyle = c.light;
      circle(planet.x - r * 0.2, planet.y - r * 0.75, r * 0.28);
    } else if (planet.type === 'ice') {
      context.fillStyle = '#ffffff';
      context.fillRect(planet.x - r, planet.y - r, r * 2, r * 0.22);
      context.fillRect(planet.x - r, planet.y + r * 0.78, r * 2, r * 0.22);
      context.strokeStyle = c.dark;
      context.lineWidth = 1.5;
      context.beginPath();
      context.moveTo(planet.x - r * 0.6, planet.y + r * 0.1);
      context.lineTo(planet.x + r * 0.4, planet.y - r * 0.2);
      context.stroke();
    } else if (planet.type === 'ocean') {
      context.strokeStyle = c.light;
      context.lineWidth = 3;
      for (let i = 0; i < 2; i += 1) {
        context.beginPath();
        context.arc(planet.x, planet.y + (i - 0.5) * r * 0.5, r * (0.55 + i * 0.2), Math.PI * (0.15 + i * 0.1), Math.PI * (0.85 - i * 0.1));
        context.stroke();
      }
      context.fillStyle = 'rgba(255,255,255,0.85)';
      circle(planet.x + r * 0.3, planet.y - r * 0.45, r * 0.12);
      circle(planet.x - r * 0.35, planet.y + r * 0.3, r * 0.09);
    } else if (planet.type === 'desert') {
      context.strokeStyle = c.dark;
      context.lineWidth = 3;
      for (let i = 0; i < 3; i += 1) {
        context.beginPath();
        context.arc(planet.x, planet.y + r * 0.5 - i * r * 0.35, r * 0.7, Math.PI * 1.15, Math.PI * 1.85);
        context.stroke();
      }
    } else if (planet.type === 'violet') {
      context.fillStyle = c.dark;
      for (let i = 0; i < 3; i += 1) {
        circle(planet.x + (rnd[i * 2] - 0.5) * r * 1.1, planet.y + (rnd[i * 2 + 1] - 0.5) * r, r * 0.26);
      }
      context.fillStyle = c.light;
      circle(planet.x + r * 0.3, planet.y - r * 0.4, r * 0.14);
      circle(planet.x - r * 0.25, planet.y + r * 0.35, r * 0.1);
    } else if (planet.type === 'comet') {
      context.fillStyle = c.dark;
      circle(planet.x - r * 0.2, planet.y + r * 0.15, r * 0.2);
      circle(planet.x + r * 0.3, planet.y - r * 0.25, r * 0.14);
    }
    context.restore();

    // A comet drags a dusty tail behind it (up-left, fixed for the chart).
    if (planet.type === 'comet') {
      context.strokeStyle = 'rgba(207, 227, 240, 0.55)';
      context.lineWidth = 3;
      context.beginPath();
      context.moveTo(planet.x - r * 0.5, planet.y - r * 0.4);
      context.lineTo(planet.x - r * 2.6, planet.y - r * 1.8);
      context.stroke();
      context.strokeStyle = 'rgba(207, 227, 240, 0.3)';
      context.lineWidth = 5;
      context.beginPath();
      context.moveTo(planet.x - r * 0.3, planet.y - r * 0.6);
      context.lineTo(planet.x - r * 2.2, planet.y - r * 2.2);
      context.stroke();
    }

    // Rings, front half: the near side of the ring passes in front of the body.
    if (planet.type === 'ringed') {
      context.save();
      context.translate(planet.x, planet.y);
      context.rotate(-0.35);
      context.strokeStyle = 'rgba(247, 196, 137, 0.9)';
      context.lineWidth = 5;
      context.beginPath();
      context.ellipse(0, 0, r * 1.7, r * 0.42, 0, 0, Math.PI);
      context.stroke();
      context.strokeStyle = 'rgba(247, 196, 137, 0.45)';
      context.lineWidth = 3;
      context.beginPath();
      context.ellipse(0, 0, r * 1.9, r * 0.52, 0, 0, Math.PI);
      context.stroke();
      context.restore();
    }

    // Scanned marker: gold ring + check.
    if (planet.scanned) {
      context.strokeStyle = PALETTE.gold;
      context.lineWidth = 2.5;
      context.beginPath();
      context.arc(planet.x, planet.y, r + 6, 0, Math.PI * 2);
      context.stroke();
      context.textBaseline = 'middle';
      text('✓', planet.x, planet.y - r - 16, 20, PALETTE.gold, 'center', 'bold');
    }

    // Name label under the planet.
    context.textBaseline = 'top';
    text(planet.name[lang], planet.x, planet.y + r + 8, 13, PALETTE.muted, 'center');

    // Scan progress ring.
    if (planet.scanProgress > 0 && !planet.scanned) {
      context.strokeStyle = 'rgba(79, 195, 247, 0.35)';
      context.lineWidth = 4;
      context.beginPath();
      context.arc(planet.x, planet.y, r + 14, 0, Math.PI * 2);
      context.stroke();
      context.strokeStyle = PALETTE.cyan;
      context.lineWidth = 4;
      context.beginPath();
      context.arc(planet.x, planet.y, r + 14, -Math.PI / 2, -Math.PI / 2 + planet.scanProgress * Math.PI * 2);
      context.stroke();
      const pulse = 1 + 0.06 * Math.sin(state.elapsed * 8);
      context.strokeStyle = 'rgba(79, 195, 247, 0.5)';
      context.lineWidth = 2;
      context.beginPath();
      context.arc(planet.x, planet.y, (r + 22) * pulse, 0, Math.PI * 2);
      context.stroke();
      context.textBaseline = 'bottom';
      text(`${t('scanning', lang)} ${Math.round(planet.scanProgress * 100)}%`, planet.x, planet.y - r - 24, 14, PALETTE.cyan, 'center', 'bold');
    }

    // Discovery burst: an expanding gold ring while burst > 0.
    if (planet.burst > 0) {
      const k = 1 - planet.burst / 1.2;
      context.strokeStyle = `rgba(242, 201, 76, ${1 - k})`;
      context.lineWidth = 4;
      context.beginPath();
      context.arc(planet.x, planet.y, r + 10 + k * 46, 0, Math.PI * 2);
      context.stroke();
      context.textBaseline = 'bottom';
      text(t('discovered', lang), planet.x, planet.y - r - 40, 20, PALETTE.gold, 'center', 'bold');
    }
  }

  // ---------- HUD, log, minimap, buttons ----------

  function drawHud(state, lang) {
    const ship = state.ship;
    // Fuel bar, top-left.
    context.textBaseline = 'top';
    text(t('fuel', lang), 24, 14, 13, PALETTE.muted, 'left', 'bold');
    const fuelW = 240;
    const fuelH = 16;
    const fuelY = 32;
    context.fillStyle = 'rgba(255,255,255,0.14)';
    roundRect(24, fuelY, fuelW, fuelH, 8);
    context.fill();
    const fuelFrac = Math.max(0, ship.fuel / 100);
    context.fillStyle = fuelFrac < 0.25 ? PALETTE.fuelLow : PALETTE.fuel;
    if (fuelFrac > 0) {
      roundRect(24, fuelY, Math.max(10, fuelW * fuelFrac), fuelH, 8);
      context.fill();
    }
    text(String(Math.round(ship.fuel)), 24 + fuelW + 10, fuelY - 2, 16, fuelFrac < 0.25 ? PALETTE.fuelLow : PALETTE.text, 'left', 'bold');

    // Timer, top-centre.
    const mins = Math.floor(state.timeLeft / 60);
    const secs = Math.floor(state.timeLeft % 60);
    const timeText = `${mins}:${String(secs).padStart(2, '0')}`;
    text(t('time', lang), FIELD.width / 2, 14, 13, PALETTE.muted, 'center', 'bold');
    text(timeText, FIELD.width / 2, 28, 30, state.timeLeft <= 30 ? PALETTE.fuelLow : PALETTE.text, 'center', 'bold');

    // Score + discoveries, top-right (left of the two buttons).
    text(t('score', lang), 1180, 14, 13, PALETTE.muted, 'right', 'bold');
    text(String(state.score), 1180, 28, 30, PALETTE.gold, 'right', 'bold');
    text(`✦ ${state.discoveries}/${state.planets.length}`, 1180, 62, 14, PALETTE.text, 'right');

    // Storm / refuel warnings under the timer.
    if (state.inStorm) {
      const blink = 0.55 + 0.45 * Math.sin(state.elapsed * 6);
      context.globalAlpha = blink;
      text(t('storm', lang), FIELD.width / 2, 66, 16, PALETTE.danger, 'center', 'bold');
      context.globalAlpha = 1;
    } else if (state.refuelling) {
      text(t('refuel', lang), FIELD.width / 2, 66, 16, '#58e0a0', 'center', 'bold');
    }
    // Storm danger vignette.
    if (state.inStorm) {
      context.strokeStyle = 'rgba(255, 90, 78, 0.55)';
      context.lineWidth = 5;
      context.strokeRect(3, 3, FIELD.width - 6, FIELD.height - 6);
    }
  }

  function drawLog(state, lang) {
    const h = 34 + Math.max(1, state.log.length) * LOG.entryH + 12;
    context.fillStyle = PALETTE.panel;
    context.strokeStyle = PALETTE.panelBorder;
    context.lineWidth = 1.5;
    roundRect(LOG.x, LOG.y, LOG.w, h, 10);
    context.fill();
    context.stroke();
    context.textBaseline = 'top';
    text(`✦ ${t('logTitle', lang)}`, LOG.x + 14, LOG.y + 10, 14, PALETTE.logTitle, 'left', 'bold');
    if (state.log.length === 0) {
      wrapText(t('logEmpty', lang), LOG.x + 14, LOG.y + 40, LOG.w - 28, 13, PALETTE.muted);
      return;
    }
    const shown = state.log.slice(0, 5);
    for (let i = 0; i < shown.length; i += 1) {
      const entry = shown[i];
      const y = LOG.y + 38 + i * LOG.entryH;
      context.fillStyle = entry.kind === 'data' ? PALETTE.cyan : PALETTE.fuel;
      circle(LOG.x + 20, y + 7, 4);
      // Name on its own line, truncated with … so it can never run past the panel.
      const nameMax = LOG.w - 48;
      text(truncate(entry.name[lang], nameMax, 13, 'bold'), LOG.x + 32, y, 13, PALETTE.text, 'left', 'bold');
      text(`+${entry.amount} ${entry.kind === 'data' ? t('dataGain', lang) : t('fuelGain', lang)}`, LOG.x + 32, y + 16, 12, entry.kind === 'data' ? PALETTE.cyan : PALETTE.fuel, 'left', 'bold');
      wrapText(entry.text[lang], LOG.x + 32, y + 30, LOG.w - 46, 12, PALETTE.muted);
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

  /** One short line, wrapped to at most two lines at the given width. */
  function wrapText(value, x, y, maxWidth, size, color) {
    const words = value.split(' ');
    let line = '';
    let lines = 0;
    context.font = `${size}px ${FONT}`;
    for (const word of words) {
      const test = line === '' ? word : `${line} ${word}`;
      if (context.measureText(test).width > maxWidth && line !== '') {
        text(line, x, y + lines * (size + 2), size, color, 'left');
        lines += 1;
        line = word;
        if (lines >= 2) return;
      } else {
        line = test;
      }
    }
    if (line !== '' && lines < 2) text(line, x, y + lines * (size + 2), size, color, 'left');
  }

  function drawMinimap(state) {
    const sx = MINIMAP.w / FIELD.width;
    const sy = MINIMAP.h / FIELD.height;
    context.fillStyle = PALETTE.panel;
    context.strokeStyle = PALETTE.panelBorder;
    context.lineWidth = 1.5;
    roundRect(MINIMAP.x, MINIMAP.y, MINIMAP.w, MINIMAP.h, 8);
    context.fill();
    context.stroke();
    for (const storm of state.storms) {
      context.fillStyle = 'rgba(150, 80, 200, 0.25)';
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
    context.save();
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

  function drawPanelScreen(title, lines, prompt) {
    context.fillStyle = 'rgba(4, 6, 16, 0.55)';
    context.fillRect(0, 0, FIELD.width, FIELD.height);
    const w = 640;
    const h = 150 + lines.length * 34 + 70;
    const x = (FIELD.width - w) / 2;
    const y = (FIELD.height - h) / 2;
    context.fillStyle = PALETTE.panel;
    context.strokeStyle = PALETTE.panelBorder;
    context.lineWidth = 1.5;
    roundRect(x, y, w, h, 12);
    context.fill();
    context.stroke();
    context.textBaseline = 'alphabetic';
    text(title, FIELD.width / 2, y + 72, 44, PALETTE.text, 'center', 'bold');
    for (let i = 0; i < lines.length; i += 1) {
      text(lines[i], FIELD.width / 2, y + 122 + i * 34, 20, PALETTE.muted, 'center');
    }
    text(prompt, FIELD.width / 2, y + h - 36, 20, PALETTE.gold, 'center');
  }

  function drawTitle(state, best, lang) {
    context.fillStyle = 'rgba(4, 6, 16, 0.45)';
    context.fillRect(0, 0, FIELD.width, FIELD.height);
    const w = 820;
    const h = 470;
    const x = (FIELD.width - w) / 2;
    const y = (FIELD.height - h) / 2;
    context.fillStyle = PALETTE.panel;
    context.strokeStyle = PALETTE.panelBorder;
    context.lineWidth = 1.5;
    roundRect(x, y, w, h, 14);
    context.fill();
    context.stroke();
    context.textBaseline = 'alphabetic';
    text('✦ ' + t('title', lang), FIELD.width / 2, y + 74, 46, PALETTE.gold, 'center', 'bold');
    text(t('subtitle', lang), FIELD.width / 2, y + 112, 19, PALETTE.muted, 'center');
    text(t('howTitle', lang), FIELD.width / 2, y + 158, 20, PALETTE.logTitle, 'center', 'bold');
    const lines = [t('how1', lang), t('how2', lang), t('how3', lang), t('how4', lang)];
    for (let i = 0; i < lines.length; i += 1) {
      text(lines[i], FIELD.width / 2, y + 192 + i * 30, 17, PALETTE.text, 'center');
    }
    if (best > 0) text(`${t('best', lang)}: ${best}`, FIELD.width / 2, y + 336, 18, PALETTE.muted, 'center');
    const blink = 0.6 + 0.4 * Math.sin(state.elapsed * 4);
    context.globalAlpha = blink;
    text(t('startPrompt', lang), FIELD.width / 2, y + h - 40, 22, PALETTE.gold, 'center', 'bold');
    context.globalAlpha = 1;
  }

  function drawOver(state, best, lang) {
    const reason = state.overReason === 'fuel' ? t('outOfFuel', lang) : t('timeUp', lang);
    const lines = [
      `${reason} · ${t('overPlanets', lang)}: ${state.discoveries}/${state.planets.length}`,
      `${t('overFuel', lang)}: ${Math.round(state.ship.fuel)} · ${t('overScore', lang)}: ${state.score}`,
      `${t('best', lang)}: ${Math.max(best, state.score)}`,
    ];
    for (const entry of state.log.slice(0, 4)) {
      lines.push(`✦ ${entry.name[lang]} +${entry.amount}`);
    }
    drawPanelScreen(t('overTitle', lang), lines, t('againPrompt', lang));
  }


  function drawShip(state) {
    const ship = state.ship;
    if (ship.invulnerable > 0 && Math.floor(ship.invulnerable * 10) % 2 === 0) return;
    context.save();
    context.translate(ship.x, ship.y);
    context.rotate(ship.angle);
    if (ship.thrusting) {
      const flick = 18 + Math.sin(state.elapsed * 40) * 6;
      const grad = context.createLinearGradient(-17, 0, -17 - flick - 14, 0);
      grad.addColorStop(0, '#ffd27a');
      grad.addColorStop(1, 'rgba(255, 120, 40, 0)');
      context.fillStyle = grad;
      context.beginPath();
      context.moveTo(-16, -7);
      context.lineTo(-17 - flick - 13, 0);
      context.lineTo(-16, 7);
      context.closePath();
      context.fill();
    }
    // Sleek arrow hull with swept wings.
    context.fillStyle = PALETTE.ship;
    context.beginPath();
    context.moveTo(25, 0);
    context.lineTo(-13, -14);
    context.lineTo(-6, -5);
    context.lineTo(-16, -16);
    context.lineTo(-20, -4);
    context.lineTo(-20, 4);
    context.lineTo(-16, 16);
    context.lineTo(-6, 5);
    context.lineTo(-13, 14);
    context.closePath();
    context.fill();
    context.fillStyle = PALETTE.shipAccent;
    context.beginPath();
    context.arc(8, 0, 5.5, 0, Math.PI * 2);
    context.fill();
    context.restore();

    // Thrust + burst particles.
    for (const p of state.particles) {
      if (!p.active) continue;
      context.globalAlpha = Math.max(0, p.life / p.max);
      context.fillStyle = p.color;
      circle(p.x, p.y, p.size);
    }
    context.globalAlpha = 1;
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
      resize();
    },
    isRotated() {
      return rotated;
    },
  };

  function drawFrame(state, screen, best, lang, ui) {
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.fillStyle = PALETTE.backdrop;
    context.fillRect(0, 0, canvas.width, canvas.height);
    if (rotated) {
      // Field (0,0) lands top-right of the strip, (1280,720) bottom-left.
      context.setTransform(0, view.scale, -view.scale, 0, view.x + FIELD.height * view.scale, view.y);
    } else {
      context.setTransform(view.scale, 0, 0, view.scale, view.x, view.y);
    }
    drawSpace(state);
    drawStorms(state);
    drawStations(state);
    drawAsteroids(state);
    for (const planet of state.planets) drawPlanet(state, planet, lang);
    drawShip(state);
    if (screen === SCREEN_TITLE) {
      drawTitle(state, best, lang);
      return;
    }
    drawHud(state, lang);
    drawLog(state, lang);
    drawMinimap(state);
    if (ui.navTarget) {
      context.strokeStyle = 'rgba(79, 195, 247, 0.9)';
      context.lineWidth = 2;
      context.setLineDash([6, 5]);
      context.beginPath();
      context.moveTo(state.ship.x, state.ship.y);
      context.lineTo(ui.navTarget.x, ui.navTarget.y);
      context.stroke();
      context.setLineDash([]);
      context.fillStyle = PALETTE.cyan;
      context.beginPath();
      context.arc(ui.navTarget.x, ui.navTarget.y, 6, 0, Math.PI * 2);
      context.fill();
      context.strokeStyle = PALETTE.cyan;
      context.beginPath();
      context.arc(ui.navTarget.x, ui.navTarget.y, 11, 0, Math.PI * 2);
      context.stroke();
    }
    if (screen === SCREEN_PAUSED) drawPanelScreen(t('paused', lang), [t('pausedLine', lang)], t('resumePrompt', lang));
    else if (screen === SCREEN_OVER) drawOver(state, best, lang);
    else if (screen === SCREEN_BYE) drawPanelScreen(t('byeTitle', lang), [t('byeLine', lang)], t('backPrompt', lang));
  }

}
