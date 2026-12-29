// ai.js — the Glacier skip: decides what shot to play and whether to sweep.
// Pure logic: no DOM, no network, no eval. Every number comes from config.js
// so the AI throws with the same physics constants the player uses.
//
// Curling tactics encoded here:
//   * if the opponent (Ember) holds the shot stone in the house, answer with
//     a takeout when the line looks makeable, or guard the button when taking
//     out is low-percentage;
//   * with a lead or hammer late in the end, protect the advantage with a
//     tight guard instead of taking a risk;
//   * otherwise draw to a spot near the button;
//   * after releasing, sweep the own stone when it looks light so it still
//     reaches the house.

import { WEIGHT, HOUSE, STONE_RADIUS, TEAMS, SHEET, PHYSICS, MATCH } from './config.js';
import { stoneInHouse, predictPath, distanceToButton } from './physics.js';

// Weight values inside each meter zone: a planned shot should never land
// exactly on a boundary the HUD colours differently.
const WEIGHTS = {
  guard: WEIGHT.presets.guard + 3,     // ~27: sits in the Guard zone
  draw: WEIGHT.presets.draw + 4,       // ~52: centre of the Draw zone
  takeout: WEIGHT.presets.takeout - 4, // ~82: inside Takeout, above the edge
};

const AI_TEAM = TEAMS.glacier.key;
const PLAYER_TEAM = TEAMS.ember.key;

// --- Deterministic RNG for AI error ----------------------------------------

/** FNV-1a: hash a string into a 32-bit unsigned integer (pure, no eval). */
function hashSeed(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** xorshift32 step: one deterministic 32-bit value from a seed. */
function xorshift32(seed) {
  let x = seed | 0;
  x ^= x << 13;
  x ^= x >>> 17;
  x ^= x << 5;
  return x >>> 0;
}

/**
 * Seeded uniform in [-1, 1) built from state.seed plus a tag and counters.
 * state.seed comes from main.js (?shot=...&seed=N) so screenshot scenes and
 * smoke tests replay identical AI decisions.
 */
function seededJitter(state, tag) {
  const base = hashSeed(
    `${state.seed || 0}:${tag}:${state.end || 0}:${state.stonesThrown || 0}`
  );
  const r = xorshift32(base) / 4294967296; // [0, 1)
  return r * 2 - 1;                        // [-1, 1)
}

// --- Reading the situation ---------------------------------------------------

/**
 * Find the opponent stone closest to the button, or null. This is the stone
 * a takeout would remove to steal or steal back the end.
 */
function closestOpponentStone(stones) {
  let best = null;
  let bestDist = Infinity;
  for (const stone of stones) {
    if (!stone.active || stone.team !== PLAYER_TEAM) continue;
    const dist = distanceToButton(stone);
    if (dist < bestDist) {
      bestDist = dist;
      best = stone;
    }
  }
  return best;
}

/** True when Ember holds shot: their closest stone is nearer the button. */
function playerHoldsShot(stones) {
  const opp = closestOpponentStone(stones);
  if (!opp || !stoneInHouse(opp)) return false;
  let ownBest = Infinity;
  for (const stone of stones) {
    if (!stone.active || stone.team !== AI_TEAM) continue;
    if (stoneInHouse(stone)) ownBest = Math.min(ownBest, distanceToButton(stone));
  }
  return distanceToButton(opp) < ownBest;
}

/**
 * How far in front of the house a guard should sit: just above the tee line's
 * front edge so it blocks the direct line to the button without ticking in.
 */
function guardSpotX() {
  return HOUSE.x - HOUSE.radius - 0.45; // ~35.7 m, a foot in front of the rings
}

/**
 * A draw target near the button: the tee itself when the AI has the hammer or
 * an open house, nudged off-centre when the button is already occupied so the
 * stone settles beside the counter instead of crashing into it.
 */
function drawTarget(stones) {
  let tx = HOUSE.x;
  let ty = HOUSE.y;
  for (const stone of stones) {
    if (!stone.active || !stoneInHouse(stone)) continue;
    if (distanceToButton(stone) < 0.45) {
      // Button taken: come to rest just in front of it, off to one side.
      tx = HOUSE.x - 0.75;
      ty = stone.y >= 0 ? -0.55 : 0.55;
    }
  }
  return { x: tx, y: ty };
}

// --- Solving for angle and weight --------------------------------------------

/**
 * Choose (angle, weight) whose simulated path best reaches the target.
 * metric 'rest' scores the final rest point — draws and guards must stop on
 * the target. metric 'path' scores the closest approach of the whole path to
 * the target — a takeout strikes on the way through and carries past, so the
 * hit is what matters, not where the shooter finishes. Coarse-to-fine: a
 * 9-point angle sweep, then a 7-point refinement around the best.
 */
function solveShot(target, weight, turn, angleLo, angleHi, metric) {
  let best = { angle: 0, miss: Infinity };
  const scan = (lo, hi, n) => {
    for (let i = 0; i < n; i++) {
      const angle = lo + ((hi - lo) * i) / (n - 1);
      const pts = predictPath(angle, weight, turn);
      let miss;
      if (metric === 'path') {
        miss = Infinity;
        for (const p of pts) {
          const d = Math.hypot(p.x - target.x, p.y - target.y);
          if (d < miss) miss = d;
        }
      } else {
        const rest = pts[pts.length - 1];
        miss = Math.hypot(rest.x - target.x, rest.y - target.y);
      }
      if (miss < best.miss) best = { angle, miss };
    }
  };
  scan(angleLo, angleHi, 9);
  const half = (angleHi - angleLo) / 8;
  scan(best.angle - half, best.angle + half, 7);
  return best;
}

/**
 * Solve a draw or guard: scan the draw weight range and keep the weight whose
 * best-aimed shot lands nearest the target. The curl grows as the stone slows,
 * so heavier weights need slightly different angles — the scan handles that.
 */
function solveToTarget(target, baseWeight, turn) {
  let best = null;
  const weights = [baseWeight - 6, baseWeight - 3, baseWeight, baseWeight + 3, baseWeight + 6];
  for (const w of weights) {
    if (w < WEIGHT.guardTop || w > WEIGHT.drawTop) continue;
    const s = solveShot(target, w, turn, -0.22, 0.22, 'rest');
    if (!best || s.miss < best.miss) best = { ...s, weight: w };
  }
  return best || { angle: 0, weight: baseWeight, miss: Infinity };
}

/**
 * Solve a takeout: keep the weight firm and aim so the predicted path passes
 * through the target stone — the closest approach of the path to the stone is
 * what decides whether the hit lands. Path metric (not rest) because the
 * shooter carries past the target after the strike.
 */
function solveTakeout(targetStone, turn) {
  const aim = { x: targetStone.x, y: targetStone.y };
  const s = solveShot(aim, WEIGHTS.takeout, turn, -0.3, 0.3, 'path');
  return { angle: s.angle, weight: WEIGHTS.takeout, miss: s.miss };
}

// --- Choosing the shot -------------------------------------------------------

/**
 * Pick which turn gives the cleaner line: aim once with each turn and keep
 * the one whose solved shot misses less. Curl bends both ways; against stones
 * hugging one side board the difference decides whether the hit is makeable.
 */
function bestTurn(pick) {
  const inTurn = pick(1);      // +1: curls toward +y as it slows
  const outTurn = pick(-1);    // -1: curls toward -y
  return inTurn.score <= outTurn.score
    ? { ...inTurn, turn: 1 }
    : { ...outTurn, turn: -1 };
}

/**
 * Decide Glacier's next shot. Returns { angle, weight, turn, kind } where
 * kind is 'takeout' | 'guard' | 'draw'.
 *
 * Priority order (the curling decision tree):
 *   1. Ember holds the shot stone in the house and the takeout line is
 *      makeable (predicted strike within a stone's width) → takeout;
 *   2. protecting a lead late in the end (own counter in the house, fewer
 *      than three stones left to throw) → guard in front of the house;
 *   3. otherwise a draw to a target near the button.
 *
 * `state` shape (main.js supplies it): { stones, end, stonesThrown, hammer,
 * score, seed }. All aiming uses the same predictPath / config constants the
 * player's aim arc uses, plus a small seeded human-like jitter so Glacier is
 * beatable.
 */
export function chooseAiShot(state) {
  const stones = state.stones || [];
  const late = (state.stonesThrown || 0) >= MATCH.stonesPerEnd * 2 - 3;
  const oppShot = playerHoldsShot(stones);
  let ownBest = Infinity;
  for (const stone of stones) {
    if (stone.active && stone.team === AI_TEAM && stoneInHouse(stone)) {
      ownBest = Math.min(ownBest, distanceToButton(stone));
    }
  }
  // Glacier "leads" the end only when its counter is in the house and nearer
  // the button than Ember's — that is the lead worth protecting with a guard.
  const leading = !oppShot && ownBest < 1.6;
  const jitter = seededJitter(state, 'aim') * 0.012;     // ±0.7° human error
  const wJitter = seededJitter(state, 'weight') * 2.5;   // ±2.5 on the meter
  // 1. Takeout when Ember holds shot and the line is makeable.
  if (oppShot) {
    const opp = closestOpponentStone(stones);
    const solved = bestTurn((turn) => {
      const s = solveTakeout(opp, turn);
      return { ...s, score: s.miss };
    });
    if (solved.miss < STONE_RADIUS * 1.4) {
      return {
        angle: solved.angle + jitter,
        weight: Math.min(WEIGHT.max - 2, WEIGHTS.takeout + wJitter),
        turn: solved.turn,
        kind: 'takeout',
      };
    }
    // Line not makeable: fall through to a guard instead of missing.
  }

  // 2. Guard when protecting a lead late in the end: a counter in the house
  //    and only a few stones left to throw — block the front rather than
  //    crash the house and open a score for Ember.
  if (leading && late) {
    const guard = { x: guardSpotX(), y: seededJitter(state, 'guardY') * 0.35 };
    const solved = bestTurn((turn) => {
      const s = solveShot(guard, WEIGHTS.guard, turn, -0.2, 0.2, 'rest');
      return { ...s, score: s.miss };
    });
    return {
      angle: solved.angle + jitter,
      weight: Math.max(WEIGHT.min + 2, WEIGHTS.guard + wJitter),
      turn: solved.turn,
      kind: 'guard',
    };
  }

  // 3. Draw to a target near the button (open house, or out-counting the
  //    opponent's counter when the takeout line wasn't makeable).
  const target = drawTarget(stones);
  const solved = bestTurn((turn) => {
    const s = solveToTarget(target, WEIGHTS.draw, turn);
    return { ...s, score: s.miss };
  });
  return {
    angle: solved.angle + jitter,
    weight: Math.max(WEIGHT.guardTop + 2, Math.min(WEIGHT.drawTop - 2, WEIGHTS.draw + wJitter)),
    turn: solved.turn,
    kind: 'draw',
  };
}

// --- Sweeping ----------------------------------------------------------------

/**
 * Should Glacier sweep its sliding stone? The brushes extend the line and
 * straighten the curl, so sweep when the stone looks light: predict where it
 * would stop on bare ice (d = v² / 2μ, the same friction constant the
 * simulation uses) and work the brushes if that stop point is short of the
 * house or short of the hog line. Never sweep a stone already heavy for the
 * back line — brushing would carry it out the back.
 *
 * `state` shape: { stones, seed } (main.js); the sliding Glacier stone is
 * found in `stones`.
 */
export function aiShouldSweep(state) {
  const stones = (state && state.stones) || [];
  let sliding = null;
  for (const stone of stones) {
    if (stone.active && !stone.resting && stone.team === AI_TEAM) {
      sliding = stone;
      break;
    }
  }
  if (!sliding) return false;

  const speed = Math.hypot(sliding.vx, sliding.vy);
  if (speed <= PHYSICS.restSpeed) return false;

  // Where does it stop on bare ice? (Curl bends the path sideways but does
  // not change the distance travelled to first order.)
  const stopDist = (speed * speed) / (2 * PHYSICS.friction);
  const ux = sliding.vx / speed;
  const uy = sliding.vy / speed;
  const stopX = sliding.x + ux * stopDist;
  const stopY = sliding.y + uy * stopDist;

  // Too heavy: sweeping would push it past the back line — leave it alone.
  if (stopX - STONE_RADIUS > SHEET.backLineX - 0.15) return false;

  // Light: it would stop short of the rings (or short of the hog line and
  // face removal). Brush hard to drag it into scoring position.
  const stopToButton = Math.hypot(stopX - HOUSE.x, stopY - HOUSE.y);
  const lightForHouse = stopToButton > HOUSE.radius - 0.3;
  const lightForHog = stopX + STONE_RADIUS < SHEET.hogX;
  return lightForHouse || lightForHog;
}
