// Keyboard and pointer input. Held keys give a 2D thrust vector; one-shot presses
// (start, pause, quit, language, mute) are queued as bit flags and taken once by the
// loop, so a press between two frames is never lost and never counted twice. The
// pointer gives a click position (client pixels, converted by the caller) and whether
// the scan is being held.

export const ACTION_CONFIRM = 1;
export const ACTION_PAUSE = 2;
export const ACTION_QUIT = 4;
export const ACTION_LANG = 8;
export const ACTION_MUTE = 16;

const UP = new Set(['ArrowUp', 'KeyW']);
const DOWN = new Set(['ArrowDown', 'KeyS']);
const LEFT = new Set(['ArrowLeft', 'KeyA']);
const RIGHT = new Set(['ArrowRight', 'KeyD']);
const CONFIRM = new Set(['Space', 'Enter']);
const PAUSE = new Set(['KeyP', 'Escape']);
const QUIT = new Set(['KeyQ']);
const LANG = new Set(['KeyL']);
const MUTE = new Set(['KeyM']);

export function createInput(target) {
  const keys = { up: false, down: false, left: false, right: false, scan: false };
  let actions = 0;
  // Pointer state in client pixels; the caller converts to field coordinates.
  const pointer = { x: 0, y: 0, down: false, clicked: false, clickX: 0, clickY: 0 };

  function flagFor(code) {
    if (CONFIRM.has(code)) return ACTION_CONFIRM;
    if (PAUSE.has(code)) return ACTION_PAUSE;
    if (QUIT.has(code)) return ACTION_QUIT;
    if (LANG.has(code)) return ACTION_LANG;
    if (MUTE.has(code)) return ACTION_MUTE;
    return 0;
  }

  window.addEventListener('keydown', (event) => {
    if (UP.has(event.code)) keys.up = true;
    else if (DOWN.has(event.code)) keys.down = true;
    else if (LEFT.has(event.code)) keys.left = true;
    else if (RIGHT.has(event.code)) keys.right = true;
    else if (event.code === 'Space') {
      keys.scan = true;
      if (!event.repeat) actions |= ACTION_CONFIRM;
    } else {
      const flag = flagFor(event.code);
      if (flag !== 0 && !event.repeat) actions |= flag;
      else if (flag === 0) return;
    }
    event.preventDefault();
  });
  window.addEventListener('keyup', (event) => {
    if (UP.has(event.code)) keys.up = false;
    else if (DOWN.has(event.code)) keys.down = false;
    else if (LEFT.has(event.code)) keys.left = false;
    else if (RIGHT.has(event.code)) keys.right = false;
    else if (event.code === 'Space') keys.scan = false;
  });
  // A key released while the tab is hidden never sends keyup: let go of everything on blur.
  window.addEventListener('blur', () => {
    keys.up = keys.down = keys.left = keys.right = keys.scan = false;
    pointer.down = false;
  });

  target.addEventListener('pointerdown', (event) => {
    pointer.x = event.clientX;
    pointer.y = event.clientY;
    pointer.down = true;
    pointer.clicked = true;
    pointer.clickX = event.clientX;
    pointer.clickY = event.clientY;
  });
  window.addEventListener('pointermove', (event) => {
    pointer.x = event.clientX;
    pointer.y = event.clientY;
  });
  window.addEventListener('pointerup', () => {
    pointer.down = false;
  });

  return {
    /** Thrust axes from the held keys, -1..1 each. Zero when nothing is held. */
    axes() {
      return {
        x: (keys.right ? 1 : 0) - (keys.left ? 1 : 0),
        y: (keys.down ? 1 : 0) - (keys.up ? 1 : 0),
      };
    },
    /** True while the scan key is held. */
    scanHeld() {
      return keys.scan;
    },
    pointer,
    /** The one-shot presses since the last call, as ACTION_* flags. */
    takeActions() {
      const taken = actions;
      actions = 0;
      return taken;
    },
    /** True when any movement key is held. */
    hasKeys() {
      return keys.up || keys.down || keys.left || keys.right;
    },
  };
}
