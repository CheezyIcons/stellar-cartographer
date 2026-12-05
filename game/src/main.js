// Stellar Cartographer — boot and the one loop: input is read every frame, the world
// advances in fixed 1/60 s steps (several in a slow frame, none in a fast one), and the
// renderer paints what is there. The game moves between four screens (title, play, paused,
// expedition over) plus a farewell screen behind the exit button on the title. Every
// screen has DOM overlay buttons (top-right, fixed 44px targets): exit, rotate, music,
// language — the old canvas-drawn buttons shrank to ~9px on phones, so they were removed.
//
// ?seed=N fixes the chart. ?shot=start|play|scan|end (with &seed=N) stages that scene
// instead of running the loop, paints it twice and sets window.__shotReady for a
// screenshot. ?lang=vi|en picks the starting language.
import { BEST_KEY, FIELD, STEP } from './config.js';
import { createRandom } from './random.js';
import { createWorld, EVENT_HIT, EVENT_OVER, EVENT_REFUEL, EVENT_SCAN } from './world.js';
import { ACTION_CONFIRM, ACTION_LANG, ACTION_MUTE, ACTION_PAUSE, ACTION_QUIT, createInput } from './input.js';
import { SCREEN_BYE, SCREEN_OVER, SCREEN_PAUSED, SCREEN_PLAY, SCREEN_TITLE, createRenderer, pointInRect } from './render.js';
import { stageShot } from './shots.js';
import { createAudio } from './audio.js';
import { t } from './strings.js';

/** The longest frame the loop catches up on; a longer stall (a hidden tab) is dropped, not replayed. */
const MAX_FRAME = 0.25;
/** How close the ship must get to a click-set destination before the autopilot lets go. */
const NAV_ARRIVE = 26;

const params = new URLSearchParams(window.location.search);
const shot = params.get('shot');
const seedParam = Number.parseInt(params.get('seed') ?? '', 10);
const seed = Number.isInteger(seedParam) ? seedParam : 7;
const langParam = params.get('lang');
let lang = langParam === 'en' ? 'en' : 'vi';

const canvas = document.getElementById('game');
const status = document.getElementById('status');
const world = createWorld(seed);
const renderer = createRenderer(canvas);
const audio = createAudio();

function readBest() {
  try {
    return Number.parseInt(window.localStorage.getItem(BEST_KEY) ?? '0', 10) || 0;
  } catch {
    return 0;
  }
}

function saveBest(value) {
  try {
    window.localStorage.setItem(BEST_KEY, String(value));
  } catch {
    // Storage can be off (private windows): the best score then lasts this visit only.
  }
}

function runShot(name) {
  const scene = stageShot(name, world);
  let painted = 0;
  function paint() {
    renderer.draw(world.state, scene.screen, scene.best, lang, { navTarget: null, showBye: false });
    painted += 1;
    if (painted < 2) requestAnimationFrame(paint);
    else window.__shotReady = true;
  }
  requestAnimationFrame(paint);
}

function runGame() {
  const input = createInput(canvas);
  let screen = SCREEN_TITLE;
  let best = readBest();
  let accumulator = 0;
  let last = performance.now();
  let navTarget = null;
  let wasRefuelling = false;

  // DOM overlay buttons (see index.html #hud): fixed 44px targets that stay tappable
  // on phones. The rotate button flips the renderer into landscape presentation (the
  // field is drawn turned 90° and touches are remapped); iOS Safari never supports
  // screen.orientation.lock, so no lock is attempted — the toast asks for the phone
  // itself to be turned, and the flag clears on its own once it is landscape.
  const exitBtn = document.getElementById('btn-exit');
  const rotateBtn = document.getElementById('btn-rotate');
  const musicBtn = document.getElementById('btn-music');
  const langBtn = document.getElementById('btn-lang');
  const toast = document.getElementById('toast');
  let toastTimer = 0;
  function showToast(message) {
    toast.textContent = message;
    toast.classList.add('show');
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => toast.classList.remove('show'), 3200);
  }
  function syncButtons() {
    langBtn.textContent = lang === 'vi' ? 'EN' : 'VI';
    musicBtn.classList.toggle('off', audio.isMuted());
  }
  exitBtn.addEventListener('click', () => {
    audio.unlock();
    audio.click();
    quitToTitle();
  });
  langBtn.addEventListener('click', () => {
    audio.unlock();
    lang = lang === 'vi' ? 'en' : 'vi';
    audio.click();
    syncButtons();
    if (howtoOpen) renderHowtoText();
  });
  musicBtn.addEventListener('click', () => {
    audio.unlock();
    audio.toggleMute();
    syncButtons();
  });
  rotateBtn.addEventListener('click', () => {
    audio.unlock();
    audio.click();
    if (window.innerWidth > window.innerHeight) {
      showToast(t('alreadyLandscape', lang));
      return;
    }
    const rotated = !renderer.isRotated();
    renderer.setRotated(rotated);
    if (rotated) showToast(t('rotateHint', lang));
    else toast.classList.remove('show');
  });
  syncButtons();
  // "Cách chơi" modal (DOM overlay): the title screen shows one instruction line;
  // the full rules live here, opened from the canvas pill beside the start button.
  // Text is filled from strings.js so the language button re-renders it live.
  const howtoOverlay = document.getElementById('howto');
  const howtoTitle = document.getElementById('howto-title');
  const howtoList = document.getElementById('howto-list');
  const howtoCloseBtn = document.getElementById('btn-howto-close');
  let howtoOpen = false;
  function renderHowtoText() {
    howtoTitle.textContent = t('howTitle', lang);
    const items = howtoList.querySelectorAll('li');
    ['how1', 'how2', 'how3', 'how4'].forEach((key, i) => {
      items[i].textContent = t(key, lang);
    });
    howtoCloseBtn.textContent = t('howClose', lang);
  }
  function openHowto() {
    renderHowtoText();
    howtoOverlay.classList.remove('hidden');
    howtoOpen = true;
    announce(t('howTitle', lang));
  }
  function closeHowto() {
    howtoOverlay.classList.add('hidden');
    howtoOpen = false;
  }
  howtoCloseBtn.addEventListener('click', () => {
    audio.unlock();
    audio.click();
    closeHowto();
  });
  howtoOverlay.addEventListener('click', (event) => {
    if (event.target === howtoOverlay) closeHowto();
  });
  // Small hook for the CDP playtest: current screen + music state (+ the modal,
  // so a screenshot can open it without guessing button pixels).
  window.__game = { screen: () => screen, musicOn: () => audio.musicOn(), muted: () => audio.isMuted(), rotated: () => renderer.isRotated(), openHowto: () => { if (screen === SCREEN_TITLE && !howtoOpen) openHowto(); }, howtoOpen: () => howtoOpen, howtoRect: () => renderer.howToRect() };

  // Screen readers (and anyone watching the page's text) hear the screen changes.
  function announce(message) {
    status.textContent = message;
  }

  function startGame() {
    world.reset();
    navTarget = null;
    accumulator = 0;
    screen = SCREEN_PLAY;
    audio.unlock();
    audio.click();
    announce(t('startPrompt', lang));
  }

  function endGame() {
    screen = SCREEN_OVER;
    navTarget = null;
    if (world.state.score > best) {
      best = world.state.score;
      saveBest(best);
    }
    announce(`${t('overTitle', lang)}. ${t('overScore', lang)} ${world.state.score}.`);
  }

  function quitToTitle() {
    if (screen === SCREEN_TITLE) {
      screen = SCREEN_BYE;
      announce(t('byeTitle', lang));
      return;
    }
    world.reset();
    navTarget = null;
    screen = SCREEN_TITLE;
    announce(t('title', lang));
  }

  function handleActions() {
    const actions = input.takeActions();
    if (howtoOpen) {
      // The modal owns the keyboard: Escape closes it, Space/Enter must not start
      // the game behind it; language and mute still work and re-render the modal.
      if (actions & ACTION_PAUSE) closeHowto();
      if (actions & ACTION_LANG) {
        lang = lang === 'vi' ? 'en' : 'vi';
        syncButtons();
        renderHowtoText();
      }
      if (actions & ACTION_MUTE) {
        audio.toggleMute();
        syncButtons();
      }
      return;
    }
    if (actions & ACTION_LANG) {
      lang = lang === 'vi' ? 'en' : 'vi';
      syncButtons();
    }
    if (actions & ACTION_MUTE) {
      audio.toggleMute();
      syncButtons();
    }
    if (actions & ACTION_QUIT) quitToTitle();
    if (actions & ACTION_PAUSE) {
      if (screen === SCREEN_PLAY) {
        screen = SCREEN_PAUSED;
        announce(t('paused', lang));
      } else if (screen === SCREEN_PAUSED) {
        screen = SCREEN_PLAY;
        announce(t('startPrompt', lang));
      }
      return;
    }
    if (actions & ACTION_CONFIRM) {
      if (screen === SCREEN_TITLE || screen === SCREEN_OVER || screen === SCREEN_BYE) startGame();
    }
  }

  /** Thrust for this frame: keys first (they clear a nav target), else steer to the nav target. */
  function controlForFrame() {
    const axes = input.axes();
    if (axes.x !== 0 || axes.y !== 0) {
      navTarget = null;
      return { ax: axes.x, ay: axes.y, scan: input.scanHeld() || pointerScanning() };
    }
    if (navTarget !== null) {
      const ship = world.state.ship;
      const dx = navTarget.x - ship.x;
      const dy = navTarget.y - ship.y;
      const d = Math.hypot(dx, dy);
      if (d < NAV_ARRIVE) {
        // Arrived: brake to a near stop before letting go, so the ship stays in scan range
        // instead of coasting past the planet it was sent to.
        const speed = Math.hypot(ship.vx, ship.vy);
        if (speed < 30) {
          navTarget = null;
          return { ax: 0, ay: 0, scan: input.scanHeld() || pointerScanning() };
        }
        return { ax: (-ship.vx / speed) * 0.9, ay: (-ship.vy / speed) * 0.9, scan: input.scanHeld() || pointerScanning() };
      }
      // Ease off on approach (speed the thrusters can still cancel over the distance left).
      const cruise = Math.min(240, 22 * Math.sqrt(d));
      const dvx = (dx / d) * cruise - ship.vx;
      const dvy = (dy / d) * cruise - ship.vy;
      const m = Math.hypot(dvx, dvy);
      if (m < 20) return { ax: 0, ay: 0, scan: input.scanHeld() || pointerScanning() };
      return { ax: (dvx / m) * 0.9, ay: (dvy / m) * 0.9, scan: input.scanHeld() || pointerScanning() };
    }
    return { ax: 0, ay: 0, scan: input.scanHeld() || pointerScanning() };
  }

  /** True while the pointer is held down on a planet (hold-to-scan with the mouse). */
  function pointerScanning() {
    if (!input.pointer.down || screen !== SCREEN_PLAY) return false;
    const field = renderer.toField(input.pointer.x, input.pointer.y);
    for (const planet of world.state.planets) {
      if (planet.scanned) continue;
      const range = planet.r + 80;
      if (Math.hypot(field.x - planet.x, field.y - planet.y) < range) return true;
    }
    return false;
  }

  function step() {
    if (screen === SCREEN_TITLE || screen === SCREEN_BYE) {
      world.step(STEP, { ax: 0, ay: 0, scan: false }, true);
      return;
    }
    const control = controlForFrame();
    const events = world.step(STEP, control, false);
    if (events & EVENT_SCAN) {
      audio.chime();
      announce(`${t('discovered', lang)} ${world.state.log[0]?.name[lang] ?? ''}`);
    }
    if (events & EVENT_HIT) {
      audio.thud();
      announce(t('hit', lang));
    }
    if (events & EVENT_REFUEL && !wasRefuelling) audio.refuel();
    wasRefuelling = Boolean(events & EVENT_REFUEL);
    if (events & EVENT_OVER) endGame();
  }

  function frame(now) {
    requestAnimationFrame(frame);
    // The phone itself is landscape now: drop the rotated presentation.
    if (renderer.isRotated() && window.innerWidth > window.innerHeight) {
      renderer.setRotated(false);
      toast.classList.remove('show');
    }
    accumulator += Math.min((now - last) / 1000, MAX_FRAME);
    last = now;
    if (input.pointer.clicked) {
      input.pointer.clicked = false;
      if (screen === SCREEN_PLAY) {
        const field = renderer.toField(input.pointer.clickX, input.pointer.clickY);
        if (field.x >= 0 && field.x <= FIELD.width && field.y >= 0 && field.y <= FIELD.height) {
          navTarget = { x: field.x, y: field.y };
          audio.unlock();
        }
      } else if (screen === SCREEN_PAUSED) {
        screen = SCREEN_PLAY;
        announce(t('startPrompt', lang));
      } else if (screen === SCREEN_TITLE) {
        // A click on the "Cách chơi" pill opens the rules modal; anywhere else
        // on the title starts the game. The pill rect is in field coordinates.
        const field = renderer.toField(input.pointer.clickX, input.pointer.clickY);
        if (pointInRect(field.x, field.y, renderer.howToRect())) {
          audio.unlock();
          audio.click();
          openHowto();
        } else {
          startGame();
        }
      } else if (screen === SCREEN_OVER || screen === SCREEN_BYE) {
        startGame();
      }
    }
    handleActions();
    if (screen === SCREEN_TITLE || screen === SCREEN_BYE || screen === SCREEN_PLAY) {
      while (accumulator >= STEP && (screen === SCREEN_TITLE || screen === SCREEN_BYE || screen === SCREEN_PLAY)) {
        step();
        accumulator -= STEP;
      }
    } else {
      accumulator = 0;
    }
    renderer.draw(world.state, screen, best, lang, { navTarget, showBye: screen === SCREEN_BYE });
  }

  // Leaving the tab pauses a running game rather than letting the clock run unseen.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && screen === SCREEN_PLAY) {
      screen = SCREEN_PAUSED;
      announce(t('paused', lang));
    }
  });

  announce(`${t('title', lang)}. ${t('startPrompt', lang)}`);
  requestAnimationFrame(frame);
}

if (shot) runShot(shot);
else runGame();
