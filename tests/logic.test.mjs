// Stellar Cartographer — headless logic tests (node:test, no browser). The world is
// pure logic: every rule (fuel, scan, timer, stations, storms, asteroids, log) is
// exercised by driving step() directly. Run: node --test tests/logic.test.mjs
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, EVENT_HIT, EVENT_OVER, EVENT_REFUEL, EVENT_SCAN } from '../game/src/world.js';
import { EXPEDITION_SECONDS, FIELD, FUEL, SCAN } from '../game/src/config.js';
import { pointInRect, titleButtonLayout } from '../game/src/render.js';

const IDLE = { ax: 0, ay: 0, scan: false };
const FULL = { ax: 1, ay: 0, scan: false };

function stepSeconds(world, seconds, control = IDLE, harmless = false) {
  let events = 0;
  const steps = Math.round(seconds * 60);
  for (let i = 0; i < steps; i += 1) events |= world.step(1 / 60, control, harmless);
  return events;
}

function moveShipTo(world, x, y) {
  world.state.ship.x = x;
  world.state.ship.y = y;
  world.state.ship.vx = 0;
  world.state.ship.vy = 0;
}

function scanPlanet(world, planet) {
  // Hold position next to the planet (as a player thrusts to stay in range): an
  // asteroid hit can knock the ship out of scan range, so re-anchor when it drifts off.
  let events = 0;
  const steps = Math.round((SCAN.seconds + 1.5) * 60);
  for (let i = 0; i < steps; i += 1) {
    const d = Math.hypot(world.state.ship.x - planet.x, world.state.ship.y - planet.y);
    if (d > planet.r + 60) moveShipTo(world, planet.x, planet.y + planet.r + 30);
    events |= world.step(1 / 60, { ax: 0, ay: 0, scan: true }, false);
    if (planet.scanned) break;
  }
  return events;
}

describe('chart generation', () => {
  it('builds 9 planets, 2 stations, 10 asteroids, 5 nebulae', () => {
    const world = createWorld(7);
    assert.equal(world.state.planets.length, 9);
    assert.equal(world.state.stations.length, 2);
    assert.equal(world.state.asteroids.length, 10);
    assert.equal(world.state.nebulae.length, 5);
    assert.ok(world.state.stars.length > 100);
  });

  it('is deterministic: the same seed gives the same chart', () => {
    const a = createWorld(7);
    const b = createWorld(7);
    for (let i = 0; i < 7; i += 1) {
      assert.equal(a.state.planets[i].x, b.state.planets[i].x);
      assert.equal(a.state.planets[i].y, b.state.planets[i].y);
    }
    assert.equal(a.state.asteroids[3].x, b.state.asteroids[3].x);
  });

  it('a different seed gives a different chart', () => {
    const a = createWorld(7);
    const b = createWorld(8);
    const moved = a.state.planets.some((p, i) => p.x !== b.state.planets[i].x || p.y !== b.state.planets[i].y);
    assert.ok(moved);
  });

  it('planets carry a reward and bilingual names', () => {
    const world = createWorld(7);
    for (const planet of world.state.planets) {
      assert.ok(planet.reward.data || planet.reward.fuel);
      assert.ok(planet.name.vi.length > 2 && planet.name.en.length > 2);
      assert.ok(planet.find.vi.length > 5 && planet.find.en.length > 5);
    }
  });
});

describe('fuel', () => {
  it('full thrust burns about 6 fuel per second', () => {
    const world = createWorld(7);
    stepSeconds(world, 1, FULL);
    assert.ok(Math.abs(world.state.ship.fuel - (FUEL.start - 6)) < 0.6);
  });

  it('no thrust burns no fuel', () => {
    const world = createWorld(7);
    stepSeconds(world, 2, IDLE);
    assert.equal(world.state.ship.fuel, FUEL.start);
  });

  it('a station refuels the ship', () => {
    const world = createWorld(7);
    world.state.ship.fuel = 50;
    const station = world.state.stations[0];
    moveShipTo(world, station.x, station.y);
    const events = stepSeconds(world, 1, IDLE);
    assert.ok(events & EVENT_REFUEL);
    assert.ok(world.state.ship.fuel > 65);
  });

  it('fuel never exceeds the max at a station', () => {
    const world = createWorld(7);
    world.state.ship.fuel = 99;
    const station = world.state.stations[0];
    moveShipTo(world, station.x, station.y);
    stepSeconds(world, 2, IDLE);
    assert.equal(world.state.ship.fuel, FUEL.max);
  });

  it('a storm drains fuel while the ship is inside it', () => {
    const world = createWorld(7);
    world.state.ship.fuel = 50;
    const storm = world.state.storms[0];
    moveShipTo(world, storm.x, storm.y);
    stepSeconds(world, 1, IDLE);
    assert.ok(world.state.inStorm);
    assert.ok(Math.abs(world.state.ship.fuel - 46) < 0.6);
  });

  it('running out of fuel ends the expedition', () => {
    const world = createWorld(7);
    world.state.ship.fuel = 1;
    const events = stepSeconds(world, 1, FULL);
    assert.ok(events & EVENT_OVER);
    assert.equal(world.state.overReason, 'fuel');
  });
});

describe('scanning and the log', () => {
  it('holding the scan near a planet completes it and logs the discovery', () => {
    const world = createWorld(7);
    const planet = world.state.planets[0];
    const events = scanPlanet(world, planet);
    assert.ok(events & EVENT_SCAN);
    assert.equal(planet.scanned, true);
    assert.equal(world.state.discoveries, 1);
    assert.equal(world.state.log.length, 1);
    assert.equal(world.state.log[0].key, planet.key);
  });

  it('a data planet adds its data value to the score', () => {
    const world = createWorld(7);
    const planet = world.state.planets.find((p) => p.reward.data);
    scanPlanet(world, planet);
    assert.equal(world.state.score, planet.reward.data);
  });

  it('a fuel planet refuels instead of scoring', () => {
    const world = createWorld(7);
    const planet = world.state.planets.find((p) => p.reward.fuel);
    world.state.ship.fuel = 40;
    scanPlanet(world, planet);
    assert.equal(world.state.score, 0);
    assert.ok(world.state.ship.fuel > 40);
  });

  it('scan progress decays when the scan is released', () => {
    const world = createWorld(7);
    const planet = world.state.planets[0];
    moveShipTo(world, planet.x, planet.y + planet.r + 30);
    stepSeconds(world, 1, { ax: 0, ay: 0, scan: true });
    assert.ok(planet.scanProgress > 0.2);
    stepSeconds(world, 3, IDLE);
    assert.equal(planet.scanProgress, 0);
  });

  it('a scanned planet cannot be scanned again', () => {
    const world = createWorld(7);
    const planet = world.state.planets[0];
    scanPlanet(world, planet);
    const before = world.state.score;
    const events = scanPlanet(world, planet);
    assert.equal(events & EVENT_SCAN, 0);
    assert.equal(world.state.score, before);
  });

  it('the log keeps all 9 discoveries after scanning every planet', () => {
    const world = createWorld(7);
    for (const planet of world.state.planets) scanPlanet(world, planet);
    assert.equal(world.state.discoveries, 9);
    assert.equal(world.state.log.length, 9);
  });
});

describe('timer, hazards, movement', () => {
  it('the 150-second clock ends the expedition', () => {
    const world = createWorld(7);
    const events = stepSeconds(world, EXPEDITION_SECONDS + 1, IDLE);
    assert.ok(events & EVENT_OVER);
    assert.equal(world.state.overReason, 'time');
    assert.ok(world.state.timeLeft === 0);
  });

  it('an asteroid hit costs fuel and grants brief invulnerability', () => {
    const world = createWorld(7);
    const rock = world.state.asteroids[0];
    moveShipTo(world, rock.x, rock.y);
    const events = world.step(1 / 60, IDLE, false);
    assert.ok(events & EVENT_HIT);
    assert.ok(Math.abs(world.state.ship.fuel - (FUEL.start - FUEL.asteroidHit)) < 0.01);
    assert.ok(world.state.ship.invulnerable > 0);
  });

  it('no second hit lands while invulnerable', () => {
    const world = createWorld(7);
    const rock = world.state.asteroids[0];
    moveShipTo(world, rock.x, rock.y);
    world.step(1 / 60, IDLE, false);
    const fuelAfterFirst = world.state.ship.fuel;
    moveShipTo(world, rock.x, rock.y);
    const events = world.step(1 / 60, IDLE, false);
    assert.equal(events & EVENT_HIT, 0);
    assert.equal(world.state.ship.fuel, fuelAfterFirst);
  });

  it('thrust moves the ship and drift keeps it moving after release', () => {
    const world = createWorld(7);
    stepSeconds(world, 0.5, FULL);
    const vx = world.state.ship.vx;
    assert.ok(vx > 50);
    assert.ok(world.state.ship.x > 640);
    stepSeconds(world, 1, IDLE);
    assert.ok(world.state.ship.vx > 0);
    assert.ok(world.state.ship.vx < vx);
  });

  it('the ship stays inside the field', () => {
    const world = createWorld(7);
    world.state.ship.x = 10;
    world.state.ship.vx = -400;
    stepSeconds(world, 2, IDLE);
    assert.ok(world.state.ship.x >= 17);
    assert.ok(world.state.ship.x <= 1280 - 17);
    assert.ok(world.state.ship.y >= 17 && world.state.ship.y <= 720 - 17);
  });

  it('harmless mode burns no fuel and never ends', () => {
    const world = createWorld(7);
    stepSeconds(world, 200, IDLE, true);
    assert.equal(world.state.ship.fuel, FUEL.start);
    assert.equal(world.state.over, false);
    assert.equal(world.state.score, 0);
  });

  it('reset restores fuel, time, score and the log', () => {
    const world = createWorld(7);
    scanPlanet(world, world.state.planets[0]);
    stepSeconds(world, 10, FULL);
    world.reset();
    assert.equal(world.state.ship.fuel, FUEL.start);
    assert.equal(world.state.elapsed, 0);
    assert.equal(world.state.score, 0);
    assert.equal(world.state.log.length, 0);
    assert.equal(world.state.discoveries, 0);
    assert.equal(world.state.over, false);
  });
});

describe('early submit (Nâu: end early once 9/9, time left becomes bonus)', () => {
  function scanAll(world) {
    // Scan the planet farthest from every station last: the early-submit rule ends
    // the run the moment the ninth scan completes inside a station's radius, and
    // Hành Tinh Tím's scan spot sits inside station beta's radius (found by the
    // first version of these tests — the run ended mid-scan with reason 'done').
    const planets = world.state.planets;
    const last = planets.reduce((a, b) => {
      const da = Math.min(...world.state.stations.map((s) => Math.hypot(a.x - s.x, a.y - s.y)));
      const db = Math.min(...world.state.stations.map((s) => Math.hypot(b.x - s.x, b.y - s.y)));
      return db > da ? b : a;
    });
    for (const planet of planets) if (planet !== last) scanPlanet(world, planet);
    scanPlanet(world, last);
  }

  it('flying to a station after 9/9 ends the run with a time bonus', () => {
    const world = createWorld(7);
    scanAll(world);
    assert.equal(world.state.discoveries, 9);
    assert.equal(world.state.over, false);
    const scoreBefore = world.state.score;
    const station = world.state.stations[0];
    moveShipTo(world, station.x, station.y);
    const events = world.step(1 / 60, IDLE, false);
    assert.ok(events & EVENT_OVER);
    assert.equal(world.state.overReason, 'done');
    assert.ok(world.state.timeBonus > 0);
    assert.ok(world.state.timeBonus <= EXPEDITION_SECONDS);
    assert.equal(world.state.score, scoreBefore + world.state.timeBonus);
  });

  it('9/9 away from a station keeps the run going', () => {
    const world = createWorld(7);
    scanAll(world);
    assert.equal(world.state.discoveries, 9);
    // Park mid-chart, far from both stations and both storms.
    moveShipTo(world, 640, 360);
    const events = stepSeconds(world, 2, IDLE);
    assert.equal(events & EVENT_OVER, 0);
    assert.equal(world.state.over, false);
    assert.equal(world.state.timeBonus, 0);
  });

  it('reset clears the time bonus', () => {
    const world = createWorld(7);
    scanAll(world);
    const station = world.state.stations[0];
    moveShipTo(world, station.x, station.y);
    world.step(1 / 60, IDLE, false);
    assert.equal(world.state.overReason, 'done');
    world.reset();
    assert.equal(world.state.timeBonus, 0);
    assert.equal(world.state.discoveries, 0);
    assert.equal(world.state.over, false);
  });
});

describe('title how-to button (Nâu: full rules behind a "Cách chơi" button)', () => {
  // Stub measure: 10px per character, so the layout math is checked, not the font.
  const measure = (text) => text.length * 10;

  it('lays the start and how-to buttons side by side in one centred row', () => {
    for (const lang of ['vi', 'en']) {
      const { start, howto } = titleButtonLayout(lang, measure);
      assert.equal(start.h, 42);
      assert.equal(howto.h, 42);
      assert.equal(start.y, howto.y);
      assert.equal(howto.x, start.x + start.w + 16);
      const groupCentre = (start.x + howto.x + howto.w) / 2;
      assert.equal(groupCentre, FIELD.width / 2);
      // Both inside the title panel (x 210..1070, panel bottom 590).
      assert.ok(start.x >= 210 && howto.x + howto.w <= 1070);
      assert.ok(start.y + 42 <= 590);
    }
  });

  it('pointInRect answers inside, outside and null rects', () => {
    const rect = { x: 100, y: 200, w: 50, h: 40 };
    assert.ok(pointInRect(125, 220, rect));
    assert.ok(pointInRect(100, 200, rect)); // edges count
    assert.ok(pointInRect(150, 240, rect));
    assert.equal(pointInRect(99, 220, rect), false);
    assert.equal(pointInRect(151, 220, rect), false);
    assert.equal(pointInRect(125, 199, rect), false);
    assert.equal(pointInRect(125, 241, rect), false);
    assert.equal(pointInRect(125, 220, null), false);
  });
});
