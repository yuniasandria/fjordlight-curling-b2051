// config.js — every tunable constant for Fjordlight Curling.
// World units are metres; the sheet runs left (x = 2) to right (x = 42).

// Logical canvas resolution (render.js scales it to the window).
export const CANVAS = { width: 1280, height: 800 };

// --- Sheet geometry (metres, top-down view) ---
export const SHEET = {
  xMin: 2,            // left edge of the ice
  xMax: 42,           // right edge of the ice (past the back line)
  yMin: -2.375,       // side line (the sheet is 4.75 m wide)
  yMax: 2.375,
  deliveryX: 5,       // where stones are released
  hogX: 14,           // near hog line: a stone must reach it to stay in play
  teeLineX: 38,       // tee line runs through the house centre
  backLineX: 40.2,    // stones fully past this are removed
};

// House: centre and radius of the outermost ring.
export const HOUSE = { x: 38, y: 0, radius: 1.83 };

// Granite stone radius (a stone scores only when its edge is inside the rings).
export const STONE_RADIUS = 0.145;

// --- Physics ---
export const PHYSICS = {
  substep: 1 / 240,         // fixed integration substep (s)
  friction: 0.09,           // m/s^2 deceleration gliding on bare ice
  restSpeed: 0.012,         // below this speed a stone is at rest
  restitution: 0.95,        // equal-mass collision bounce
  separation: 0.0006,       // positional push-out per substep: no overlaps
  curlAccel: 0.002,         // base lateral acceleration of the chosen turn
  curlRamp: 0.004,           // extra curl per second as the stone slows
  curlSpeedRef: 1.2,        // speed at which the ramp is at full strength
  sweepFrictionScale: 0.65, // sweeping cuts friction by ~35 %
  sweepCurlScale: 0.5,      // sweeping halves the curl so the line straightens
};

// --- Weight meter (0-100): piecewise so the zones mean what they say ---
export const WEIGHT = {
  min: 0,
  max: 100,
  guardTop: 33,            // Guard | Draw boundary
  drawTop: 66,             // Draw | Takeout boundary
  presets: { guard: 24, draw: 48, takeout: 86 }, // keys 1 / 2 / 3
  speedMin: 1.98,          // m/s at weight 0 (still clears the hog line)
  guardSpeed: 2.40,        // m/s at the Guard|Draw edge (stops ~x = 34)
  drawSpeed: 2.50,          // m/s at the Draw|Takeout edge (slides through)
  speedMax: 5.2,           // m/s at weight 100 (hard takeout)
};

// --- Match rules ---
export const MATCH = {
  ends: 6,                 // regulation length; a tie adds an extra end
  stonesPerEnd: 8,         // stones each team throws per end
};

// --- Teams: Ember (player, orange) vs Glacier (AI, cyan) ---
export const TEAMS = {
  ember: {
    key: 'ember',
    name: 'Ember',
    colour: '#ff7a2f',
    light: '#ffd0ad',
    dark: '#a83c07',
  },
  glacier: {
    key: 'glacier',
    name: 'Glacier',
    colour: '#54d8ee',
    light: '#d4f6fd',
    dark: '#0d7c96',
  },
};

// --- Palette: ice, rings, boards, HUD ---
export const COLOURS = {
  ice: '#cfeaf3',
  iceDeep: '#a9d6e5',
  pebble: '#e8f6fa',
  scratch: '#b7dcea',
  ringTeal: '#0f5f6e',
  ringWhite: '#f6fbfd',
  ringCoral: '#e2553f',
  button: '#f2a93b',
  board: '#7a4a22',
  boardDark: '#4e2d12',
  boardLight: '#9a6637',
  hud: '#0d1b24',
  hudText: '#eaf6fa',
  aim: '#ff7a2f',
  aimGhost: 'rgba(255,122,47,0.35)',
};

// --- Board banner words (original, shown on the wooden side boards) ---
export const BANNERS = ['FJORDLIGHT', 'STONE & SWEEP', 'CURLING CLUB', 'NORTH ICE'];

// --- Screenshot scenes: ?shot=cover|aim|sweep|end&seed=N ---
export const SHOT_SEEDS = { cover: 1, aim: 2, sweep: 3, end: 4 };
