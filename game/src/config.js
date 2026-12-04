// Stellar Cartographer — every tuning number, colour and map constant in one place.
// The playfield is a fixed 1280x720 logical area; the renderer scales it to the window,
// so no rule below depends on the screen size.

export const FIELD = { width: 1280, height: 720 };

/** The simulation's fixed step, in seconds: 60 updates a second whatever the display's rate. */
export const STEP = 1 / 60;

/** One expedition lasts this long (seconds); the timer is the second decision beside fuel. */
export const EXPEDITION_SECONDS = 150;

export const SHIP = {
  x: 640,
  y: 620,
  radius: 17,
  /** Acceleration while thrusting, px/s^2. */
  thrust: 340,
  /** Gentle drag so the ship settles; drift stays visible (feel criterion). */
  drag: 0.35,
  maxSpeed: 320,
  /** Fuel burned per second at full thrust. */
  burnRate: 6,
  invulnerable: 1.2,
};

export const FUEL = {
  max: 100,
  start: 100,
  /** Fuel gained per second while docked near a station. */
  stationRate: 20,
  stationRadius: 120,
  /** Fuel lost when an asteroid hits the ship. */
  asteroidHit: 8,
  /** Fuel drained per second inside a storm. */
  stormDrain: 4,
};

/** Seconds of holding the scan on a planet before its discovery lands. */
export const SCAN = { seconds: 3.2, rangeBonus: 80 };

export const STORMS = [
  { x: 420, y: 300, r: 100 },
  { x: 820, y: 300, r: 110 },
];

/** Fuel stations: {x, y, name}. */
export const STATIONS = [
  { x: 120, y: 560, key: 'alpha' },
  { x: 1150, y: 580, key: 'beta' },
];

/**
 * The seven planets. Position is the base; a seeded jitter (±26 px) is added at map build,
 * so every seed gives a slightly different chart while the layout stays readable.
 * `value` is data points (reward.data) or fuel (reward.fuel). Outer planets pay more.
 */
export const PLANETS = [
  {
    key: 'moon', type: 'moon', x: 300, y: 430, r: 34,
    reward: { data: 30 },
    name: { vi: 'Mặt Trăng Miệng Núi Lửa', en: 'Crater Moon' },
    find: { vi: 'Miệng núi lửa cổ chứa nước đóng băng', en: 'Ancient craters hold frozen water' },
  },
  {
    key: 'dune', type: 'desert', x: 560, y: 470, r: 40,
    reward: { fuel: 25 },
    name: { vi: 'Hành Tinh Sa Mạc', en: 'Dune' },
    find: { vi: 'Cát vàng giấu một mạch nhiên liệu', en: 'Golden dunes hide a fuel seam' },
  },
  {
    key: 'verdant', type: 'green', x: 880, y: 450, r: 44,
    reward: { fuel: 30 },
    name: { vi: 'Hành Tinh Xanh', en: 'Verdant' },
    find: { vi: 'Rừng phát sáng cho nhiên liệu sinh học', en: 'Glowing forests yield bio-fuel' },
  },
  {
    key: 'frost', type: 'ice', x: 180, y: 200, r: 38,
    reward: { data: 45 },
    name: { vi: 'Vệ Tinh Băng', en: 'Frostmoon' },
    find: { vi: 'Đại dương ngầm dưới lớp băng', en: 'A subsurface ocean sleeps beneath the ice' },
  },
  {
    key: 'aurelia', type: 'ringed', x: 520, y: 150, r: 52,
    reward: { data: 60 },
    name: { vi: 'Hành Tinh Vành Đai', en: 'Aurelia' },
    find: { vi: 'Vành đai chứa tinh thể cổ xưa', en: 'Ancient crystals drift in the rings' },
  },
  {
    key: 'ember', type: 'lava', x: 900, y: 170, r: 46,
    reward: { data: 75 },
    name: { vi: 'Sao Dung Nham', en: 'Ember' },
    find: { vi: 'Dòng dung nham chảy thành sông năng lượng', en: 'Lava rivers run like veins of energy' },
  },
  {
    key: 'pelagia', type: 'ocean', x: 1020, y: 520, r: 48,
    reward: { data: 80 },
    name: { vi: 'Hành Tinh Đại Dương', en: 'Pelagia' },
    find: { vi: 'Đại dương sâu thẳm đầy sinh vật phát quang', en: 'Deep oceans glow with living light' },
  },
  {
    key: 'comet', type: 'comet', x: 120, y: 90, r: 26,
    reward: { data: 90 },
    name: { vi: 'Sao Chổi', en: 'Comet' },
    find: { vi: 'Đuôi sao chổi mang bụi sao cổ xưa', en: 'Its tail carries ancient stardust' },
  },
  {
    key: 'violet', type: 'violet', x: 1150, y: 480, r: 42,
    reward: { data: 65 },
    name: { vi: 'Hành Tinh Tím', en: 'Violet' },
    find: { vi: 'Tinh thể tím hát khi có tàu đến gần', en: 'Violet crystals hum as the ship nears' },
  },
];

export const ASTEROIDS = { count: 10, minR: 10, maxR: 20, minSpeed: 12, maxSpeed: 34 };

export const PALETTE = {
  backdrop: '#05070f',
  spaceTop: '#0a1230',
  spaceBottom: '#04050c',
  panel: 'rgba(10, 18, 38, 0.82)',
  panelBorder: 'rgba(120, 200, 255, 0.35)',
  text: '#eef4ff',
  muted: '#9fb2d8',
  gold: '#f2c94c',
  cyan: '#4fc3f7',
  fuel: '#58e0a0',
  fuelLow: '#ff6b5e',
  danger: '#ff5a4e',
  ship: '#dfe9ff',
  shipAccent: '#ff9d4d',
  logTitle: '#8fd8ff',
};

export const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';

/** Where the best score is kept between visits (this browser only). */
export const BEST_KEY = 'stellar-cartographer.best';
