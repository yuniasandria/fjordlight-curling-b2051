// main.js — Fjordlight Curling: game state, throwing, scoring, input, AI,
// the fixed-timestep loop and the screenshot scenes.
// ES modules only: no network, no eval, no external assets.
//
// PART 1: imports, canvas setup, seeded RNG, the initial state factory,
// throwStone() and nextThrowOrScoreEnd() (hammer rules + extra end on a tie).
// PART 2 (player/AI aiming) and PART 3 (loop, audio, scenes) follow below.

import { CANVAS, SHEET, MATCH, TEAMS, WEIGHT } from './config.js';
import { createStone, weightToSpeed, scoreEnd, predictPath } from './physics.js';
import { chooseAiShot } from './ai.js';
import { createInput } from './input.js';
import { createRenderer, screenToWorld } from './render.js';
import { createAudio } from './audio.js';

// --- Canvas setup --------------------------------------------------------
// index.html gives #rink its 1280x800 logical size; we assert it from config
// so the render transform and the input mapping always agree.
const canvas = document.getElementById('rink');
canvas.width = CANVAS.width;
canvas.height = CANVAS.height;
const ctx = canvas.getContext('2d');

// --- Seeded RNG ----------------------------------------------------------
// Screenshot scenes (?shot=...&seed=N) and the Glacier AI both replay from
// this seed, so a given seed always produces the same match.
function readSeed() {
  try {
    const raw = new URLSearchParams(window.location.search).get('seed');
    const n = Number.parseInt(raw === null ? '' : raw, 10);
    return Number.isFinite(n) ? n >>> 0 : 20261229;
  } catch (err) {
    return 20261229; // no window / no URL support: fixed default
  }
}

const SEED = readSeed();

// mulberry32: tiny deterministic PRNG, uniform [0, 1).
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const rng = mulberry32(SEED);

// --- Initial state factory -----------------------------------------------
// A fresh match: 6 ends (a tie adds an extra end), 8 stones per team per end,
// Ember owns the hammer (throws last) so Glacier opens the first end.
// `phase` starts at 'aim'; render.js reads 'end-scored' / 'match-over'.
function createState() {
  return {
    seed: SEED,
    time: 0,                       // seconds, drives HUD pulses
    phase: 'aim',
    end: 1,
    endsTotal: MATCH.ends,
    hammer: TEAMS.ember.key,
    scores: { ember: 0, glacier: 0 },
    perEnd: [],                    // [{ ember, glacier }] rows for the table
    stonesLeft: { ember: MATCH.stonesPerEnd, glacier: MATCH.stonesPerEnd },
    stonesThrown: 0,               // feeds the AI's late-end decisions
    stones: [],
    // The non-hammer team throws first; Ember has the hammer → Glacier opens.
    turnTeam: TEAMS.glacier.key,
    aim: {
      active: true,
      angle: 0,                    // radians, 0 = straight down the sheet
      weight: WEIGHT.presets.draw, // 0..100 meter value
      turn: 1,                     // +1 in-turn, -1 out-turn
      path: [],                    // predicted { x, y } points for the arc
    },
    sweeping: false,               // { x, y, dir } while brushes are down
    brushTrail: [],                // world points swept this shot, oldest first
    message: '',                   // banner under the HUD
    help: false,
    paused: false,
    winner: null,                  // 'ember' | 'glacier' | 'draw' | null
  };
}

let state = createState();

// --- throwStone: release a stone down the sheet --------------------------
// Builds the stone with physics.createStone at the delivery point (5, 0),
// converts the 0..100 weight meter to a release speed with weightToSpeed and
// launches it along `angle`. Also updates the per-team stone bookkeeping and
// hands the turn to the other team (they still have stones left).
// Returns the stone so callers can track it while it slides.
function throwStone(team, angle, weight, turn) {
  const stone = createStone(team, SHEET.deliveryX, 0);
  stone.resting = false;
  stone.turn = turn < 0 ? -1 : 1; // normalise to the physics convention
  const speed = weightToSpeed(weight);
  stone.vx = Math.cos(angle) * speed;
  stone.vy = Math.sin(angle) * speed;

  state.stones.push(stone);
  state.stonesThrown += 1;
  state.stonesLeft[team] = Math.max(0, state.stonesLeft[team] - 1);

  const other = team === TEAMS.ember.key ? TEAMS.glacier.key : TEAMS.ember.key;
  state.turnTeam = state.stonesLeft[other] > 0 ? other : team;

  state.phase = 'sliding';
  state.aim.active = false;
  state.sweeping = false;
  state.brushTrail = [];
  return stone;
}

// --- nextThrowOrScoreEnd: close the end and roll the hammer over --------
// Called once every stone has come to rest. Scores the end with
// physics.scoreEnd and applies the hammer rules:
//   * blank end (no stone in the house)  → hammer stays with its owner;
//   * any other score                    → hammer passes to the non-scorer;
//   * tie after the regulation ends      → one extra end decides the match.
// Sets phase 'end-scored' (score table) or 'match-over' (winner banner).
function nextThrowOrScoreEnd() {
  const result = scoreEnd(state.stones);
  const scorer = result.team; // null on a blank end
  const points = result.points || 0;

  // Per-end table row, then the running total.
  const row = { ember: 0, glacier: 0 };
  if (scorer) row[scorer] = points;
  state.perEnd.push(row);
  if (scorer) state.scores[scorer] += points;

  // Hammer roll-over: blank keeps it, a score hands it to the other team.
  if (scorer) {
    state.hammer = scorer === TEAMS.ember.key
      ? TEAMS.glacier.key
      : TEAMS.ember.key;
  }

  state.message = scorer
    ? `${TEAMS[scorer].name} scores ${points} in End ${state.end}`
    : `Blank end — ${TEAMS[state.hammer].name} keeps the hammer`;

  const played = state.end; // ends finished so far, extra ends included
  const regulationDone = played >= MATCH.ends;

  // Match over unless the scores are still level after the regulation ends.
  if (regulationDone && state.scores.ember !== state.scores.glacier) {
    state.phase = 'match-over';
    state.winner = state.scores.ember > state.scores.glacier
      ? TEAMS.ember.key
      : TEAMS.glacier.key;
    state.turnTeam = null;
    return state;
  }

  // Regular next end, or the extra end that breaks a tie after six.
  if (regulationDone) state.endsTotal = played + 1;
  state.end = played + 1;
  state.stones = [];
  state.stonesThrown = 0;
  state.stonesLeft = { ember: MATCH.stonesPerEnd, glacier: MATCH.stonesPerEnd };
  state.aim = {
    active: true,
    angle: 0,
    weight: WEIGHT.presets.draw,
    turn: 1,
    path: [],
  };
  state.sweeping = false;
  state.brushTrail = [];
  // The team without the hammer opens the end.
  state.turnTeam = state.hammer === TEAMS.ember.key
    ? TEAMS.glacier.key
    : TEAMS.ember.key;
  state.phase = 'aim';
  return state;
}
// ===========================================================================
// PART 2: renderer/audio/input wiring, aim helpers, and the Glacier AI turn.
// ===========================================================================
const renderer = createRenderer(canvas);
const audio = createAudio();
let aiTimer = 0, endTimer = 0, sweepHeld = false, aiShot = null;

// Predict the aim arc and place the target ring 38m down the sheet.
function refreshAimPath() {
  state.aim.path = predictPath(state.aim.angle, state.aim.weight, state.aim.turn);
  state.aim.target = { x: 38, y: 0 };
}

// Ember aims only while the game is unpaused and it is our shot.
function playerTurn() {
  return state.phase === 'aim' && state.turnTeam === TEAMS.ember.key && !state.paused;
}

// Release the player's stone from the current aim settings.
function releasePlayer() {
  if (playerTurn()) throwStone('ember', state.aim.angle, state.aim.weight, state.aim.turn);
}

createInput(canvas, {
  onAim(px, py) {
    if (!playerTurn()) return;
    const w = screenToWorld(px, py);
    state.aim.angle = Math.max(-0.12, Math.min(0.12, Math.atan2(w.y - 0, w.x - SHEET.deliveryX)));
    refreshAimPath();
  },
  onWeight(d) {
    if (!playerTurn()) return;
    state.aim.weight = Math.max(0, Math.min(100, state.aim.weight + d));
    refreshAimPath();
  },
  onRelease() {
    if (state.phase === 'sliding') sweepHeld = false;
    else releasePlayer();
  },
  onSweep(on) {
    sweepHeld = on;
    if (state.phase === 'aim' && on) releasePlayer();
  },
  onKey(code, down) {
    if (!down) return;
    if (code === 'KeyQ' || code === 'KeyA') { state.aim.turn = -1; refreshAimPath(); }
    else if (code === 'KeyE' || code === 'KeyD') { state.aim.turn = 1; refreshAimPath(); }
    else if (code === 'KeyW') { state.aim.weight = Math.min(100, state.aim.weight + 2); refreshAimPath(); }
    else if (code === 'KeyS') { state.aim.weight = Math.max(0, state.aim.weight - 2); refreshAimPath(); }
    else if (code === 'Digit1') { state.aim.weight = WEIGHT.presets.guard; refreshAimPath(); }
    else if (code === 'Digit2') { state.aim.weight = WEIGHT.presets.draw; refreshAimPath(); }
    else if (code === 'Digit3') { state.aim.weight = WEIGHT.presets.takeout; refreshAimPath(); }
    else if (code === 'KeyP') { state.paused = !state.paused; }
    else if (code === 'KeyH') { state.help = !state.help; }
    else if (code === 'KeyM') { audio.toggleMute(); }
    else if (code === 'KeyR') { state = createState(); refreshAimPath(); }
  },
});

// Glacier plans a shot, shows it on the aim arc, then throws after a beat.
function updateAi(dt) {
  if (state.phase !== 'aim' || state.turnTeam !== TEAMS.glacier.key || state.paused) return;
  aiTimer += dt;
  if (!aiShot) {
    aiShot = chooseAiShot(state);
    state.aim = {
      active: true,
      angle: aiShot.angle,
      weight: aiShot.weight,
      turn: aiShot.turn,
      path: predictPath(aiShot.angle, aiShot.weight, aiShot.turn),
      target: { x: 38, y: 0 },
    };
    state.message = 'Glacier plans a ' + aiShot.kind;
  }
  if (aiTimer > 1.1) {
    throwStone('glacier', aiShot.angle, aiShot.weight, aiShot.turn);
    aiShot = null;
    aiTimer = 0;
  }
}
// ===========================================================================
// PART 3: physics loop, sweep visuals/audio, screenshot scenes and main loop.
// ===========================================================================
import { stepStones } from './physics.js';
import { aiShouldSweep } from './ai.js';
import { applyShotScene } from './shots.js';

function slidingStone() {
  return state.stones.find(s => s.active && !s.resting) || null;
}

function stepPhysics(dt) {
  const stone = slidingStone();
  const wantSweep = stone && (stone.team === 'ember' ? sweepHeld : aiShouldSweep(state));
  if (stone) stone.sweeping = !!wantSweep;
  const events = stepStones(state.stones, dt, wantSweep ? stone.team : null) || [];
  for (const ev of events) {
    if (ev && ev.type === 'clack') audio.clack(ev.strength || 0.5);
  }
  if (stone && wantSweep) {
    state.sweeping = { x: stone.x, y: stone.y, dir: Math.atan2(stone.vy, stone.vx) };
    state.brushTrail.push({ x: stone.x, y: stone.y, age: 0 });
    if (state.brushTrail.length > 90) state.brushTrail.shift();
    audio.brush(true);
  } else {
    state.sweeping = false;
    audio.brush(false);
  }
  for (const p of state.brushTrail) p.age = Math.min(1, (p.age || 0) + dt * 0.25);
  if (stone) audio.slide(Math.hypot(stone.vx, stone.vy));
}

function afterRest() {
  if (state.stonesLeft.ember > 0 || state.stonesLeft.glacier > 0) {
    state.phase = 'aim';
    state.aim.active = true;
    state.message = state.turnTeam === 'ember' ? 'Your throw, Ember' : 'Glacier to throw';
    refreshAimPath();
  } else {
    endTimer += 1;
    if (endTimer > 150) {
      endTimer = 0;
      nextThrowOrScoreEnd();
      if (state.phase === 'aim') refreshAimPath();
      if (state.phase === 'match-over') audio.chime();
    }
  }
}

let last = performance.now(), acc = 0;

function frame(now) {
  requestAnimationFrame(frame);
  let dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (!state.paused && !shotMode) {
    state.time = (state.time || 0) + dt;
    updateAi(dt);
    acc += dt;
    const h = 1 / 120;
    while (acc >= h) {
      if (state.phase === 'sliding') {
        stepPhysics(h);
        if (!slidingStone()) afterRest();
      }
      acc -= h;
    }
  }
  renderer.draw(state);
}

// Screenshot scenes: ?shot=cover|aim|sweep|end&seed=N renders a deterministic
// still frame through the real renderer instead of starting a live match.
const params = new URLSearchParams(window.location.search);
const shot = params.get('shot');
const shotMode = ['cover', 'aim', 'sweep', 'end'].includes(shot);
if (shotMode) {
  applyShotScene(state, shot, Number(params.get('seed')) || 1);
  renderer.draw(state);
}

refreshAimPath();
window.__curling = { get state() { return state; }, throwStone, stepPhysics };
requestAnimationFrame(frame);

