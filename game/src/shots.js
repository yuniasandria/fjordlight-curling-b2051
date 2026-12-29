// shots.js — deterministic screenshot scenes for Fjordlight Curling
import { createStone, predictPath } from './physics.js';

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function put(state, team, x, y, opts) {
  const o = opts || {};
  const stone = createStone(team, x, y);
  if (o.vx !== undefined) stone.vx = o.vx;
  if (o.vy !== undefined) stone.vy = o.vy;
  if (o.resting !== undefined) stone.resting = o.resting;
  if (o.sweeping !== undefined) stone.sweeping = o.sweeping;
  if (o.turn !== undefined) stone.turn = o.turn;
  if (o.active !== undefined) stone.active = o.active;
  state.stones.push(stone);
  return stone;
}

function trail(state, x0, x1, y, n) {
  state.brushTrail = [];
  const steps = Math.max(1, n - 1);
  for (let i = 0; i < n; i++) {
    const t = i / steps;
    const wob = Math.sin(i * 1.7) * 0.06;
    state.brushTrail.push({
      x: x0 + (x1 - x0) * t + wob,
      y: y + wob * 0.5,
      age: i / n
    });
  }
}

function base(state, end, ember, glacier, hammer, perEnd) {
  state.end = end;
  state.endsTotal = 6;
  state.hammer = hammer;
  state.scores = { ember: ember, glacier: glacier };
  state.perEnd = perEnd;
  state.stonesLeft = { ember: 5, glacier: 5 };
  state.stonesThrown = 0;
  state.stones = [];
  state.brushTrail = [];
  state.sweeping = false;
  state.aim = {
    active: false,
    angle: 0,
    weight: 48,
    turn: 1,
    path: [],
    target: { x: 38, y: 0 }
  };
  state.message = '';
  state.help = false;
  state.paused = false;
  state.winner = null;
  state.time = 12;
  state.phase = 'sliding';
  state.turnTeam = hammer;
}

export function applyShotScene(state, name, seed) {
  const rnd = mulberry32(seed * 7919 + 13);
  const j = () => (rnd() - 0.5) * 0.3;

  if (name === 'aim') {
    base(state, 2, 1, 1, 'glacier', [
      { ember: 1, glacier: 0 }, { ember: 0, glacier: 1 }
    ]);
    put(state, 'ember', 37.6 + j(), 0.5 + j());
    put(state, 'glacier', 38.5 + j(), -0.6 + j());
    put(state, 'ember', 36.4 + j(), -1.1 + j());
    put(state, 'glacier', 39.3 + j(), 0.9 + j());
    put(state, 'ember', 34.2 + j(), 0.4 + j());
    state.phase = 'aim';
    state.turnTeam = 'ember';
    state.stonesLeft = { ember: 5, glacier: 4 };
    state.aim = {
      active: true, angle: 0.012, weight: 48, turn: 1,
      path: predictPath(0.012, 48, 1), target: { x: 38, y: 0 }
    };
    state.message = 'End 2 - draw to the button';
    return state;
  }

  if (name === 'sweep') {
    base(state, 5, 4, 4, 'glacier', [
      { ember: 2, glacier: 0 }, { ember: 0, glacier: 2 },
      { ember: 1, glacier: 0 }, { ember: 0, glacier: 1 },
      { ember: 1, glacier: 1 }
    ]);
    put(state, 'ember', 37.8 + j(), -0.4 + j());
    put(state, 'glacier', 38.4 + j(), 0.7 + j());
    put(state, 'ember', 36.9 + j(), 1.0 + j());
    put(state, 'glacier', 35.8 + j(), -0.9 + j());
    put(state, 'glacier', 22, 0.35, {
      vx: 2.0, vy: -0.05, resting: false, sweeping: true, turn: -1
    });
    state.sweeping = { x: 22, y: 0.35, dir: 0 };
    trail(state, 6, 21.6, 0.3, 44);
    state.stonesLeft = { ember: 3, glacier: 2 };
    state.message = 'End 5 - sweep it home';
    return state;
  }
  if (name === 'end') {
    base(state, 4, 5, 3, 'glacier', [
      { ember: 2, glacier: 0 }, { ember: 0, glacier: 1 },
      { ember: 1, glacier: 0 }, { ember: 2, glacier: 2 }
    ]);
    put(state, 'ember', 37.9 + j(), 0.2 + j());
    put(state, 'ember', 38.6 + j(), -0.5 + j());
    put(state, 'glacier', 37.2 + j(), 1.1 + j());
    put(state, 'ember', 36.5 + j(), -1.2 + j());
    put(state, 'glacier', 39.4 + j(), 0.8 + j());
    state.phase = 'end-scored';
    state.stonesLeft = { ember: 0, glacier: 0 };
    trail(state, 24, 36.5, -0.4, 30);
    state.message = 'Ember scores 2 in End 4';
    return state;
  }

  base(state, 4, 3, 2, 'ember', [
    { ember: 1, glacier: 0 }, { ember: 0, glacier: 2 },
    { ember: 2, glacier: 0 }
  ]);
  put(state, 'ember', 37.7 + j(), 0.45 + j());
  put(state, 'glacier', 38.45 + j(), -0.55 + j());
  put(state, 'ember', 36.6 + j(), -1.05 + j());
  put(state, 'glacier', 39.25 + j(), 0.85 + j());
  put(state, 'ember', 35.4 + j(), 0.9 + j());
  put(state, 'glacier', 34.6 + j(), -0.5 + j());
  put(state, 'ember', 38.1 + j(), 1.35 + j());
  put(state, 'glacier', 36.2 + j(), 1.7 + j());
  put(state, 'ember', 30, 0.55, {
    vx: 1.9, vy: -0.04, resting: false, sweeping: true, turn: 1
  });
  state.sweeping = { x: 30, y: 0.55, dir: 0 };
  trail(state, 8, 29.6, 0.75, 48);
  state.stonesLeft = { ember: 2, glacier: 3 };
  state.message = 'End 4 - Ember with hammer';
  return state;
}