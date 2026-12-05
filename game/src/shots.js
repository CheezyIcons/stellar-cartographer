// The screenshot scenes behind ?shot=start|play|scan|end. Each one plays the real rules
// forward from a fresh world for a fixed time, steered by a simple autopilot (fly to the
// nearest unscanned planet, scan it, move on; detour to a station when fuel runs low),
// so the frame is what a real game looks like and the same seed always gives the same
// frame. The play scene is the cover: mid-expedition, several discoveries logged; the scan
// scene is the scan itself, ring part-filled, a few discoveries already in the log.

import { FIELD, STEP } from './config.js';
import { EVENT_OVER, EVENT_SCAN } from './world.js';
import { SCREEN_OVER, SCREEN_PLAY, SCREEN_TITLE } from './render.js';

const START_SECONDS = 5;
const PLAY_SECONDS = 60;
/** The cover stops just after this many discoveries. */
const PLAY_AFTER = 5;
const END_LIMIT_SECONDS = 160;
const SCAN_LIMIT_SECONDS = 60;
/** The scan scene stops after this many discoveries, with the next scan this far along. */
const SCAN_AFTER = 3;
const SCAN_STOP_AT = 0.62;

/** Steer toward `target` at a cruising speed, or hold still and scan when in range. */
function autopilotControl(state) {
  const ship = state.ship;
  let target = null;
  let isPlanet = false;
  if (ship.fuel < 30) {
    let best = Infinity;
    for (const station of state.stations) {
      const d = Math.hypot(station.x - ship.x, station.y - ship.y);
      if (d < best) {
        best = d;
        target = station;
      }
    }
  }
  if (target === null) {
    let best = Infinity;
    for (const planet of state.planets) {
      if (planet.scanned) continue;
      const d = Math.hypot(planet.x - ship.x, planet.y - ship.y);
      if (d < best) {
        best = d;
        target = planet;
        isPlanet = true;
      }
    }
  }
  // All nine scanned: head for the nearest station to submit the chart early
  // (the early-submit rule ends the run on arrival, with the time left as bonus).
  if (target === null && state.planets.every((p) => p.scanned)) {
    let best = Infinity;
    for (const station of state.stations) {
      const d = Math.hypot(station.x - ship.x, station.y - ship.y);
      if (d < best) {
        best = d;
        target = station;
      }
    }
  }
  if (target === null) return { ax: 0, ay: 0, scan: false };
  const dx = target.x - ship.x;
  const dy = target.y - ship.y;
  const d = Math.hypot(dx, dy) || 1;
  if (isPlanet && d < target.r + 80) {
    // In scan range: hold the scan and park at a fixed stand-off beside the planet (clear of
    // its rings and of the discovery burst) instead of drifting across its face.
    // The parking spot is level with the planet's upper flank, on the side the ship came
    // from (or the inner side near the chart's edge), so the hull never covers the name
    // under the planet or the call-out above it.
    const hold = target.r + 62;
    let side = ship.x >= target.x ? 1 : -1;
    if (target.x > FIELD.width * 0.62) side = -1;
    else if (target.x < FIELD.width * 0.2) side = 1;
    const ex = target.x + side * hold * 0.924 - ship.x;
    const ey = target.y - hold * 0.383 - ship.y;
    const wantX = 9 * ex - 6 * ship.vx;
    const wantY = 9 * ey - 6 * ship.vy;
    const want = Math.hypot(wantX, wantY);
    if (want < 12) return { ax: 0, ay: 0, scan: true };
    const k = Math.min(1, want / 340) / want;
    return { ax: wantX * k, ay: wantY * k, scan: true };
  }
  if (!isPlanet && d < 100) return { ax: 0, ay: 0, scan: false };
  // Chase the target at cruising speed: thrust is the gap between desired and real velocity.
  // Ease off on the way in to a planet, so the ship parks beside it, clear of its rings.
  const cruise = isPlanet ? Math.min(220, 24 * Math.sqrt(Math.max(1, d - (target.r + 60)))) : 220;
  const dvx = (dx / d) * cruise - ship.vx;
  const dvy = (dy / d) * cruise - ship.vy;
  const m = Math.hypot(dvx, dvy);
  if (m < 20) return { ax: 0, ay: 0, scan: false };
  return { ax: (dvx / m) * 0.9, ay: (dvy / m) * 0.9, scan: false };
}

/**
 * Set `world` to the named scene (start, play, scan or end; any other name is start)
 * and return the screen to draw over it and the best score to show.
 */
export function stageShot(name, world) {
  world.reset();
  if (name !== 'play' && name !== 'scan' && name !== 'end') {
    for (let index = 0; index < START_SECONDS / STEP; index += 1) {
      world.step(STEP, { ax: 0, ay: 0, scan: false }, true);
    }
    return { screen: SCREEN_TITLE, best: 0 };
  }
  if (name === 'scan') {
    // Mid-expedition, mid-scan: fly the route until SCAN_AFTER discoveries are logged,
    // then stop while the next planet's scan ring is partly filled.
    let found = 0;
    for (let index = 0; index < SCAN_LIMIT_SECONDS / STEP; index += 1) {
      const events = world.step(STEP, autopilotControl(world.state), false);
      if (events & EVENT_SCAN) found += 1;
      if (events & EVENT_OVER) break;
      const scanning = world.state.scanPlanet;
      if (found >= SCAN_AFTER && scanning !== null && scanning.scanProgress >= SCAN_STOP_AT) break;
    }
    return { screen: SCREEN_PLAY, best: world.state.score };
  }
  if (name === 'play') {
    // The cover: stop a moment into the burst of the PLAY_AFTER-th discovery, so the frame
    // shows the ship beside a just-charted planet, fuel part-spent and the log filling up.
    let found = 0;
    for (let index = 0; index < PLAY_SECONDS / STEP; index += 1) {
      const events = world.step(STEP, autopilotControl(world.state), false);
      if (events & EVENT_OVER) break;
      if (events & EVENT_SCAN) {
        found += 1;
        if (found >= PLAY_AFTER) {
          for (let extra = 0; extra < 34; extra += 1) {
            world.step(STEP, { ax: 0, ay: 0, scan: false }, false);
          }
          break;
        }
      }
    }
    return { screen: world.state.over ? SCREEN_OVER : SCREEN_PLAY, best: world.state.score };
  }
  for (let index = 0; index < END_LIMIT_SECONDS / STEP; index += 1) {
    if (world.step(STEP, autopilotControl(world.state), false) & EVENT_OVER) break;
  }
  const over = world.state.over;
  return { screen: over ? SCREEN_OVER : SCREEN_PLAY, best: world.state.score };
}
