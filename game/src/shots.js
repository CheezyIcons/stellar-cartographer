// The screenshot scenes behind ?shot=start|play|scan|end. Each one plays the real rules
// forward from a fresh world for a fixed time, steered by a simple autopilot (fly to the
// nearest unscanned planet, scan it, move on; detour to a station when fuel runs low),
// so the frame is what a real game looks like and the same seed always gives the same
// frame. The play scene is the cover: mid-expedition, several discoveries logged.

import { STEP } from './config.js';
import { EVENT_OVER, EVENT_SCAN } from './world.js';
import { SCREEN_OVER, SCREEN_PLAY, SCREEN_TITLE } from './render.js';

const START_SECONDS = 5;
const PLAY_SECONDS = 45;
const END_LIMIT_SECONDS = 160;
const SCAN_LIMIT_SECONDS = 40;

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
  if (target === null) return { ax: 0, ay: 0, scan: false };
  const dx = target.x - ship.x;
  const dy = target.y - ship.y;
  const d = Math.hypot(dx, dy) || 1;
  if (isPlanet && d < target.r + 80) {
    // In scan range: hold the scan, with a gentle nudge inward to stay put.
    const nudge = d > target.r + 40 ? 0.45 : 0;
    return { ax: (dx / d) * nudge, ay: (dy / d) * nudge, scan: true };
  }
  if (!isPlanet && d < 100) return { ax: 0, ay: 0, scan: false };
  // Chase the target at cruising speed: thrust is the gap between desired and real velocity.
  const cruise = 220;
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
    // Fly to the nearest planet, finish one scan, then freeze a moment into the burst.
    for (let index = 0; index < SCAN_LIMIT_SECONDS / STEP; index += 1) {
      const events = world.step(STEP, autopilotControl(world.state), false);
      if (events & EVENT_SCAN) {
        for (let extra = 0; extra < 21; extra += 1) {
          world.step(STEP, { ax: 0, ay: 0, scan: false }, false);
        }
        break;
      }
      if (events & EVENT_OVER) break;
    }
    return { screen: SCREEN_PLAY, best: world.state.score };
  }
  const limit = name === 'end' ? END_LIMIT_SECONDS : PLAY_SECONDS;
  for (let index = 0; index < limit / STEP; index += 1) {
    if (world.step(STEP, autopilotControl(world.state), false) & EVENT_OVER) break;
  }
  const over = world.state.over;
  return { screen: over ? SCREEN_OVER : SCREEN_PLAY, best: world.state.score };
}
