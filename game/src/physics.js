// physics.js — the curling simulation: sliding, curling, sweeping, collisions
// and end scoring. Pure logic: no DOM, no network, no eval.
//
// Curling rules encoded here:
//   * a released stone glides until friction (0.09 m/s^2 on bare ice) stops it;
//   * the chosen turn bends the stone sideways, growing as it slows down;
//   * sweeping a sliding stone cuts friction ~35 % and halves the curl, so the
//     line visibly extends and straightens while the brushes work;
//   * equal-mass stones collide elastically (restitution 0.95) with positional
//     separation, which is what makes take-outs carry through;
//   * a stone is removed if it fully leaves the ice (side or back line) or if
//     it stops short of the hog line without ever touching another stone;
//   * scoring: stones in the house count, the team whose stone is closest to
//     the button scores one point per stone closer than the opponent's best.

import { SHEET, HOUSE, STONE_RADIUS, PHYSICS, WEIGHT } from './config.js';

// Fixed integration substep (s): stepStones splits dt into these so the
// simulation stays deterministic for a given dt sequence.
const SUBSTEP = PHYSICS.substep;

// --- Team / stone creation ------------------------------------------------

/**
 * Create a curling stone for `team` resting at world position (x, y).
 * Dynamic fields start clean: zero speed, no turn, no sweep, still in play.
 */
export function createStone(team, x, y) {
  return {
    team,
    x,
    y,
    vx: 0,
    vy: 0,
    turn: 1,          // +1 in-turn, -1 out-turn (curls one way or the other)
    sweeping: false,  // true only while this stone is actively swept
    active: true,     // false once removed from play (out of bounds / hog line)
    resting: true,    // true until the stone is released
    inPlay: true,     // main.js clears this for stones that started in the house
    touching: false,  // true once it has hit another stone (hog-line rule)
  };
}

// --- Weight -> release speed ---------------------------------------------

/**
 * Map the 0-100 weight meter to a release speed (m/s). Piecewise-linear so
 * the Guard / Draw / Takeout zones mean what the meter labels say: ~2.28 m/s
 * at the Guard|Draw edge, ~2.6 m/s at the Draw|Takeout edge, 5.2 at full.
 */
export function weightToSpeed(weight) {
  const w = Math.max(WEIGHT.min, Math.min(WEIGHT.max, weight));
  if (w <= WEIGHT.guardTop) {
    return WEIGHT.speedMin + (w / WEIGHT.guardTop) * (WEIGHT.guardSpeed - WEIGHT.speedMin);
  }
  if (w <= WEIGHT.drawTop) {
    const t = (w - WEIGHT.guardTop) / (WEIGHT.drawTop - WEIGHT.guardTop);
    return WEIGHT.guardSpeed + t * (WEIGHT.drawSpeed - WEIGHT.guardSpeed);
  }
  const t = (w - WEIGHT.drawTop) / (WEIGHT.max - WEIGHT.drawTop);
  return WEIGHT.drawSpeed + t * (WEIGHT.speedMax - WEIGHT.drawSpeed);
}

// --- Single-substep integration -------------------------------------------

/**
 * Advance one stone by dt seconds (one substep).
 * Friction decelerates along travel; curl applies a lateral acceleration
 * perpendicular to travel that grows as the stone slows; sweeping (flagged on
 * the stone by stepStones) cuts friction ~35 % and halves the curl.
 */
function integrateStone(stone, dt) {
  const speed = Math.hypot(stone.vx, stone.vy);
  if (speed <= 0) return;
  const sweep = stone.sweeping;

  // Curl: perpendicular to current travel, scaled by the chosen turn. The
  // ramp term makes the bend grow as the stone loses speed (curlSpeedRef is
  // the speed where the ramp is at full strength).
  const ramp = Math.max(0, 1 - speed / PHYSICS.curlSpeedRef);
  const curlScale = sweep ? PHYSICS.sweepCurlScale : 1;
  const curlAmp =
    (PHYSICS.curlAccel + PHYSICS.curlRamp * ramp) * curlScale * stone.turn;
  stone.vx += (-stone.vy / speed) * curlAmp * dt;
  stone.vy += (stone.vx / speed) * curlAmp * dt;

  // Friction: constant deceleration along the direction of travel.
  const friction =
    PHYSICS.friction * (sweep ? PHYSICS.sweepFrictionScale : 1);
  const sp = Math.hypot(stone.vx, stone.vy);
  if (sp <= friction * dt + PHYSICS.restSpeed) {
    stone.vx = 0;
    stone.vy = 0;
    stone.resting = true;
    return;
  }
  const keep = (sp - friction * dt) / sp;
  stone.vx *= keep;
  stone.vy *= keep;

  stone.x += stone.vx * dt;
  stone.y += stone.vy * dt;
}

// --- Collisions: equal-mass bounce + positional separation -----------------

/**
 * Resolve every overlapping pair: an equal-mass impulse along the contact
 * normal (restitution 0.95 keeps take-outs lively) plus positional push-out
 * so stones never rest inside each other. Both stones are marked `touching`,
 * which feeds the hog-line removal rule.
 */
function collideStones(stones) {
  const diameter = STONE_RADIUS * 2;
  for (let i = 0; i < stones.length; i++) {
    const a = stones[i];
    if (!a.active) continue;
    for (let j = i + 1; j < stones.length; j++) {
      const b = stones[j];
      if (!b.active) continue;
      let dx = b.x - a.x;
      let dy = b.y - a.y;
      let dist = Math.hypot(dx, dy);
      if (dist >= diameter) continue;
      if (dist < 1e-9) {
        dx = 1;
        dy = 0;
        dist = 1;
      }
      const nx = dx / dist;
      const ny = dy / dist;
      a.touching = true;
      b.touching = true;

      // Impulse: only the normal component bounces; tangential spin carries.
      const vn = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny;
      if (vn > 0) {
        const jImp = ((1 + PHYSICS.restitution) * vn) / 2;
        a.vx -= jImp * nx;
        a.vy -= jImp * ny;
        b.vx += jImp * nx;
        b.vy += jImp * ny;
        a.resting = false;
        b.resting = false;
      }

      // Positional separation: push each stone out half the overlap, never
      // less than the configured minimum nudge.
      const overlap = diameter - dist;
      const push = Math.max(overlap / 2, PHYSICS.separation);
      a.x -= nx * push;
      a.y -= ny * push;
      b.x += nx * push;
      b.y += ny * push;
    }
  }
}

// --- Removal rules: side line, back line, hog line ------------------------

/**
 * Removal rules (a stone leaves the sheet and is flagged inactive):
 *   * it has fully crossed a side line or the back line;
 *   * it stopped short of the hog line without ever touching another stone.
 * Stones still sliding are never hog-line culled — only resting ones are.
 */
function cullStones(stones) {
  const removed = [];
  for (const stone of stones) {
    if (!stone.active) continue;
    const pastSide = Math.abs(stone.y) - STONE_RADIUS > SHEET.yMax;
    const pastBack = stone.x - STONE_RADIUS > SHEET.backLineX;
    const shortOfHog =
      stone.resting &&
      stone.inPlay &&
      !stone.touching &&
      stone.x + STONE_RADIUS < SHEET.hogX;
    if (pastSide || pastBack || shortOfHog) {
      stone.active = false;
      removed.push(stone);
    }
  }
  return removed;
}

// --- World step -------------------------------------------------------------

/**
 * Advance the whole sheet by dt seconds in fixed substeps.
 * `sweepingTeam` is the team whose brushes are working right now ('ember',
 * 'glacier' or null): only their sliding stone gets the sweep bonuses.
 * Mutates `stones` in place (culled stones are spliced out) and returns the
 * list of stones removed this call so audio/render can react to them.
 */
export function stepStones(stones, dt, sweepingTeam) {
  // Sweep flags are recomputed once per call so resting stones never show one.
  for (const stone of stones) {
    stone.sweeping = stone.active && !stone.resting && stone.team === sweepingTeam;
  }

  const removed = [];
  let remaining = Math.max(0, dt);
  while (remaining > 1e-9) {
    const h = Math.min(SUBSTEP, remaining);
    remaining -= h;
    for (const stone of stones) {
      if (stone.active && !stone.resting) integrateStone(stone, h);
    }
    collideStones(stones);
    for (const stone of cullStones(stones)) {
      const at = stones.indexOf(stone);
      if (at >= 0) stones.splice(at, 1);
      removed.push(stone);
    }
  }
  return removed;
}

// --- Scoring -----------------------------------------------------------------

/**
 * Distance from a stone's centre to the button (the house centre). The
 * smallest value at the end of an end wins the hammer (last stone) next end.
 */
export function distanceToButton(stone) {
  return Math.hypot(stone.x - HOUSE.x, stone.y - HOUSE.y);
}

/**
 * True when the stone counts as in the house: the granite must reach the
 * rings, so the centre may be up to a stone radius past the outer edge.
 */
export function stoneInHouse(stone) {
  return distanceToButton(stone) <= HOUSE.radius + STONE_RADIUS;
}

/**
 * Score a finished end. Returns the winning team key ('ember' | 'glacier'),
 * the point total, and the counters that scored. A blank end (no stone in the
 * house) returns team null / 0 points, which keeps the hammer with the team
 * that already had it.
 */
export function scoreEnd(stones) {
  const best = {}; // team key -> distance of its closest stone to the button
  const inHouse = [];
  for (const stone of stones) {
    if (!stone.active || !stoneInHouse(stone)) continue;
    const dist = distanceToButton(stone);
    inHouse.push({ stone, dist });
    if (best[stone.team] === undefined || dist < best[stone.team]) {
      best[stone.team] = dist;
    }
  }
  const teams = Object.keys(best);
  if (teams.length === 0) return { team: null, points: 0, counters: [] };
  // Blank end: only one team reached the house, so that team takes everything.
  if (teams.length === 1) {
    const team = teams[0];
    const counters = inHouse.map((c) => c.stone);
    return { team, points: counters.length, counters };
  }
  const winner = best.ember <= best.glacier ? 'ember' : 'glacier';
  const loserBest = winner === 'ember' ? best.glacier : best.ember;
  // The winning team scores every stone no farther from the button than the
  // opponent's closest — the classic "one point per counter" rule.
  const counters = inHouse
    .filter((c) => c.stone.team === winner && c.dist <= loserBest)
    .map((c) => c.stone);
  return { team: winner, points: counters.length, counters };
}

// --- Predicted aim arc --------------------------------------------------------

/**
 * Sample the predicted path of a shot for the aim arc. The probe stone is
 * released from the delivery point with `angle` (radians, 0 = straight down
 * the sheet), the `weight` meter value and the chosen `turn`, then integrated
 * with the same friction and curl as a real throw — but no collisions, since
 * the preview only shows the line the stone would take on clean ice.
 * Returns an array of { x, y } points from release until the stone stops or
 * leaves the sheet (roughly every 3 cm of travel).
 */
export function predictPath(angle, weight, turn) {
  const probe = createStone('ember', SHEET.deliveryX, 0);
  probe.resting = false;
  probe.turn = turn < 0 ? -1 : 1;
  const speed = weightToSpeed(weight);
  probe.vx = Math.cos(angle) * speed;
  probe.vy = Math.sin(angle) * speed;

  const points = [{ x: probe.x, y: probe.y }];
  const sampleEvery = 8; // substeps between samples (33 ms)
  const maxSteps = 240 * 32; // never simulate more than 32 s
  for (let i = 1; i <= maxSteps; i++) {
    integrateStone(probe, SUBSTEP);
    if (i % sampleEvery === 0) points.push({ x: probe.x, y: probe.y });
    const pastBack = probe.x - STONE_RADIUS > SHEET.backLineX;
    const pastSide = Math.abs(probe.y) - STONE_RADIUS > SHEET.yMax;
    if (probe.resting || pastBack || pastSide) {
      const last = points[points.length - 1];
      if (last.x !== probe.x || last.y !== probe.y) {
        points.push({ x: probe.x, y: probe.y });
      }
      break;
    }
  }
  return points;
}
