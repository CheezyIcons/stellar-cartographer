// Stellar Cartographer — the game's rules and state, with no drawing and no browser in
// it: the survey ship, the seeded star chart (planets, stations, asteroids, storms),
// thrust and drift, fuel and the 150-second clock, scanning and the discovery log.
// step() advances one fixed step and returns what happened as bit flags, so the caller
// can react without the world knowing about screens or sound. Nothing here allocates
// after createWorld returns, except the small particle pool (fixed size, reused).

import { ASTEROIDS, EXPEDITION_SECONDS, FIELD, FUEL, PLANETS, SCAN, SHIP, STATIONS, STORMS } from './config.js';
import { createRandom } from './random.js';

export const EVENT_SCAN = 1;
export const EVENT_HIT = 2;
export const EVENT_OVER = 4;
export const EVENT_REFUEL = 8;

const PARTICLES = 90;
/** The log keeps every discovery of the run (one per planet), so the panel and the summary can list them all. */
const LOG_MAX = PLANETS.length;

function dist2(ax, ay, bx, by) {
  const dx = ax - bx;
  const dy = ay - by;
  return dx * dx + dy * dy;
}

export function createWorld(seed) {
  // A second seeded stream for visual particles only: Math.random() would make the
  // same seed + same steps render differently, and the screenshot scenes must repeat.
  const fxRandom = createRandom((seed ^ 0x9e3779b9) >>> 0);
  const state = {
    seed,
    ship: { x: SHIP.x, y: SHIP.y, vx: 0, vy: 0, angle: -Math.PI / 2, fuel: FUEL.start, invulnerable: 0, thrusting: false },
    planets: [],
    stations: [],
    asteroids: [],
    storms: [],
    stars: [],
    nebulae: [],
    log: [],
    particles: [],
    score: 0,
    discoveries: 0,
    timeBonus: 0,
    elapsed: 0,
    timeLeft: EXPEDITION_SECONDS,
    scanPlanet: null,
    over: false,
    overReason: null,
    inStorm: false,
    refuelling: false,
  };

  for (let index = 0; index < PARTICLES; index += 1) {
    state.particles.push({ active: false, x: 0, y: 0, vx: 0, vy: 0, life: 0, max: 1, size: 2, color: '#fff' });
  }

  function freeParticle() {
    for (let index = 0; index < PARTICLES; index += 1) {
      if (!state.particles[index].active) return state.particles[index];
    }
    return state.particles[0];
  }

  function spawnParticle(x, y, vx, vy, life, size, color) {
    const p = freeParticle();
    p.active = true;
    p.x = x;
    p.y = y;
    p.vx = vx;
    p.vy = vy;
    p.life = life;
    p.max = life;
    p.size = size;
    p.color = color;
  }

  /** Build the chart from the seed: planets with a small jitter, stations, the asteroid belt, stars and nebulae. */
  function buildChart() {
    const random = createRandom(seed);
    state.planets = PLANETS.map((def) => ({
      ...def,
      x: def.x + random.range(-26, 26),
      y: def.y + random.range(-26, 26),
      scanned: false,
      scanProgress: 0,
      burst: 0,
      surface: random.next(),
    }));
    state.stations = STATIONS.map((def) => ({ ...def, refuelling: false }));
    state.storms = STORMS.map((def) => ({ ...def }));
    state.asteroids = [];
    for (let index = 0; index < ASTEROIDS.count; index += 1) {
      const angle = random.range(0, Math.PI * 2);
      const verts = [];
      const n = 7;
      for (let v = 0; v < n; v += 1) verts.push(random.range(0.7, 1.25));
      state.asteroids.push({
        x: random.range(120, FIELD.width - 120),
        y: random.range(240, 520),
        vx: Math.cos(angle) * random.range(ASTEROIDS.minSpeed, ASTEROIDS.maxSpeed),
        vy: Math.sin(angle) * random.range(ASTEROIDS.minSpeed, ASTEROIDS.maxSpeed) * 0.6,
        r: random.range(ASTEROIDS.minR, ASTEROIDS.maxR),
        rot: random.range(0, Math.PI * 2),
        rotSpeed: random.range(-0.6, 0.6),
        verts,
      });
    }
    state.stars = [];
    for (let layer = 0; layer < 3; layer += 1) {
      const count = layer === 0 ? 70 : layer === 1 ? 50 : 34;
      for (let index = 0; index < count; index += 1) {
        state.stars.push({
          x: random.range(0, FIELD.width),
          y: random.range(0, FIELD.height),
          layer,
          size: layer === 0 ? 1 : layer === 1 ? 1.6 : 2.4,
          tw: random.range(0, Math.PI * 2),
        });
      }
    }
    const nebulaColors = ['#6b4fd8', '#1f7a8c', '#a34d7a', '#2f5fb3', '#7a4fb3'];
    state.nebulae = [];
    for (let index = 0; index < 5; index += 1) {
      state.nebulae.push({
        x: random.range(100, FIELD.width - 100),
        y: random.range(80, FIELD.height - 80),
        r: random.range(130, 230),
        color: nebulaColors[index % nebulaColors.length],
      });
    }
  }

  function reset() {
    buildChart();
    const ship = state.ship;
    ship.x = SHIP.x;
    ship.y = SHIP.y;
    ship.vx = 0;
    ship.vy = 0;
    ship.angle = -Math.PI / 2;
    ship.fuel = FUEL.start;
    ship.invulnerable = 0;
    ship.thrusting = false;
    state.log = [];
    for (const p of state.particles) p.active = false;
    state.score = 0;
    state.discoveries = 0;
    state.timeBonus = 0;
    state.elapsed = 0;
    state.timeLeft = EXPEDITION_SECONDS;
    state.scanPlanet = null;
    state.over = false;
    state.overReason = null;
    state.inStorm = false;
    state.refuelling = false;
  }

  function logDiscovery(planet) {
    const reward = planet.reward;
    const entry = {
      key: planet.key,
      name: planet.name,
      text: planet.find,
      kind: reward.data ? 'data' : 'fuel',
      amount: reward.data ?? reward.fuel,
    };
    state.log.unshift(entry);
    if (state.log.length > LOG_MAX) state.log.length = LOG_MAX;
  }

  function completeScan(planet) {
    planet.scanned = true;
    planet.scanProgress = 0;
    planet.burst = 1.2;
    state.scanPlanet = null;
    state.discoveries += 1;
    const reward = planet.reward;
    if (reward.data) state.score += reward.data;
    else state.ship.fuel = Math.min(FUEL.max, state.ship.fuel + reward.fuel);
    logDiscovery(planet);
    // A golden burst where the discovery landed.
    for (let index = 0; index < 14; index += 1) {
      const angle = (index / 14) * Math.PI * 2;
      spawnParticle(planet.x, planet.y, Math.cos(angle) * 90, Math.sin(angle) * 90, 0.9, 3, '#f2c94c');
    }
    return EVENT_SCAN;
  }

  function endExpedition(reason) {
    if (state.over) return 0;
    state.over = true;
    state.overReason = reason;
    return EVENT_OVER;
  }

  /**
   * One fixed step. `control` is { ax, ay } thrust axes (-1..1) plus `scan` (holding the
   * scan) — the caller translates keys and pointer into these. With `harmless` set (the
   * title screen's backdrop) the ship drifts in a slow loop, asteroids drift, and nothing
   * burns fuel, scores or ends.
   */
  function step(dt, control, harmless) {
    let events = 0;
    const ship = state.ship;

    // Asteroids always drift, even behind the title screen.
    for (const rock of state.asteroids) {
      rock.x += rock.vx * dt;
      rock.y += rock.vy * dt;
      rock.rot += rock.rotSpeed * dt;
      if (rock.x < -30) rock.x = FIELD.width + 30;
      else if (rock.x > FIELD.width + 30) rock.x = -30;
      if (rock.y < -30) rock.y = FIELD.height + 30;
      else if (rock.y > FIELD.height + 30) rock.y = -30;
    }
    for (const p of state.particles) {
      if (!p.active) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
    }
    for (const planet of state.planets) {
      if (planet.burst > 0) planet.burst = Math.max(0, planet.burst - dt);
    }

    if (harmless) {
      // A slow ceremonial loop behind the title: the ship circles its start point.
      const t = state.elapsed + dt;
      state.elapsed = t;
      const cx = SHIP.x;
      const cy = SHIP.y - 130;
      ship.x = cx + Math.cos(t * 0.12) * 150;
      ship.y = cy + Math.sin(t * 0.12) * 90;
      ship.angle = Math.atan2(Math.cos(t * 0.12) * 90 * 0.12, -Math.sin(t * 0.12) * 150 * 0.12);
      ship.thrusting = true;
      if (ship.thrusting && t % 0.05 < dt) {
        const back = ship.angle + Math.PI;
        spawnParticle(
          ship.x + Math.cos(back) * 16, ship.y + Math.sin(back) * 16,
          Math.cos(back) * 60, Math.sin(back) * 60, 0.5, 2.5, '#ff9d4d',
        );
      }
      return 0;
    }

    if (state.over) return 0;

    state.elapsed += dt;
    state.timeLeft = Math.max(0, EXPEDITION_SECONDS - state.elapsed);
    if (state.timeLeft <= 0) return endExpedition('time');

    // --- Thrust, drift, fuel ---
    const mag = Math.hypot(control.ax, control.ay);
    ship.thrusting = false;
    if (mag > 0.01 && ship.fuel > 0) {
      const nx = control.ax / Math.max(1, mag);
      const ny = control.ay / Math.max(1, mag);
      const strength = Math.min(1, mag);
      ship.vx += nx * SHIP.thrust * strength * dt;
      ship.vy += ny * SHIP.thrust * strength * dt;
      ship.fuel = Math.max(0, ship.fuel - SHIP.burnRate * strength * dt);
      ship.thrusting = true;
      const back = Math.atan2(ship.vy, ship.vx) + Math.PI;
      spawnParticle(
        ship.x + Math.cos(back) * 16, ship.y + Math.sin(back) * 16,
        Math.cos(back) * 70 + (fxRandom.next() - 0.5) * 20, Math.sin(back) * 70 + (fxRandom.next() - 0.5) * 20,
        0.45, 2.5, '#ff9d4d',
      );
    }
    const speed = Math.hypot(ship.vx, ship.vy);
    if (speed > SHIP.maxSpeed) {
      ship.vx = (ship.vx / speed) * SHIP.maxSpeed;
      ship.vy = (ship.vy / speed) * SHIP.maxSpeed;
    }
    const drag = Math.max(0, 1 - SHIP.drag * dt);
    ship.vx *= drag;
    ship.vy *= drag;
    ship.x += ship.vx * dt;
    ship.y += ship.vy * dt;
    if (ship.x < SHIP.radius) { ship.x = SHIP.radius; ship.vx = Math.abs(ship.vx) * 0.4; }
    else if (ship.x > FIELD.width - SHIP.radius) { ship.x = FIELD.width - SHIP.radius; ship.vx = -Math.abs(ship.vx) * 0.4; }
    if (ship.y < SHIP.radius) { ship.y = SHIP.radius; ship.vy = Math.abs(ship.vy) * 0.4; }
    else if (ship.y > FIELD.height - SHIP.radius) { ship.y = FIELD.height - SHIP.radius; ship.vy = -Math.abs(ship.vy) * 0.4; }
    if (speed > 24) ship.angle = Math.atan2(ship.vy, ship.vx);
    if (ship.invulnerable > 0) ship.invulnerable = Math.max(0, ship.invulnerable - dt);

    // --- Fuel stations ---
    state.refuelling = false;
    for (const station of state.stations) {
      station.refuelling = false;
      if (dist2(ship.x, ship.y, station.x, station.y) < FUEL.stationRadius * FUEL.stationRadius) {
        ship.fuel = Math.min(FUEL.max, ship.fuel + FUEL.stationRate * dt);
        station.refuelling = true;
        state.refuelling = true;
        events |= EVENT_REFUEL;
      }
    }

    // --- Storms drain fuel ---
    state.inStorm = false;
    for (const storm of state.storms) {
      if (dist2(ship.x, ship.y, storm.x, storm.y) < storm.r * storm.r) {
        state.inStorm = true;
        ship.fuel = Math.max(0, ship.fuel - FUEL.stormDrain * dt);
      }
    }

    // --- Asteroid collisions ---
    for (const rock of state.asteroids) {
      const rr = rock.r + SHIP.radius;
      if (dist2(ship.x, ship.y, rock.x, rock.y) < rr * rr && ship.invulnerable === 0) {
        ship.fuel = Math.max(0, ship.fuel - FUEL.asteroidHit);
        ship.invulnerable = SHIP.invulnerable;
        const d = Math.max(1, Math.hypot(ship.x - rock.x, ship.y - rock.y));
        ship.vx += ((ship.x - rock.x) / d) * 160;
        ship.vy += ((ship.y - rock.y) / d) * 160;
        events |= EVENT_HIT;
        for (let index = 0; index < 8; index += 1) {
          spawnParticle(ship.x, ship.y, (fxRandom.next() - 0.5) * 160, (fxRandom.next() - 0.5) * 160, 0.6, 2.5, '#ff6b5e');
        }
        break;
      }
    }

    // --- Scanning ---
    let nearest = null;
    let nearestD = Infinity;
    for (const planet of state.planets) {
      if (planet.scanned) continue;
      const range = planet.r + SCAN.rangeBonus;
      const d = dist2(ship.x, ship.y, planet.x, planet.y);
      if (d < range * range && d < nearestD) {
        nearest = planet;
        nearestD = d;
      }
    }
    if (nearest !== null && control.scan && ship.fuel > 0) {
      if (state.scanPlanet !== nearest) {
        if (state.scanPlanet !== null) state.scanPlanet.scanProgress = 0;
        state.scanPlanet = nearest;
      }
      nearest.scanProgress += dt / SCAN.seconds;
      if (nearest.scanProgress >= 1) events |= completeScan(nearest);
    } else if (state.scanPlanet !== null) {
      state.scanPlanet.scanProgress = Math.max(0, state.scanPlanet.scanProgress - dt * 0.6);
      if (state.scanPlanet.scanProgress === 0) state.scanPlanet = null;
    }

    // --- Early submit: once all nine are scanned, flying back to a station ends
    // the run, and every second left becomes bonus points — so the player never
    // sits and waits out the clock with nothing to do (Nâu: Stellar finishes 9/9
    // with ~100 seconds left).
    if (state.discoveries === state.planets.length && !state.over) {
      for (const station of state.stations) {
        if (dist2(ship.x, ship.y, station.x, station.y) < FUEL.stationRadius * FUEL.stationRadius) {
          state.timeBonus = Math.floor(state.timeLeft);
          state.score += state.timeBonus;
          events |= endExpedition('done');
          break;
        }
      }
    }

    if (ship.fuel <= 0) events |= endExpedition('fuel');
    return events;
  }

  reset();
  return { state, reset, step };
}
