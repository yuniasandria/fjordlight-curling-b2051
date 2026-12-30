// render.js — PART 1: sheet geometry transform, pre-baked ice texture, sheet painting.
// World units are metres (x 2..42, y -2.375..2.375); the canvas is 1280x800 logical px.
// This part draws everything static: ice, boards with banners, lines and house rings.
// Stones, HUD and overlays are added in PART 2.

import {
  CANVAS, SHEET, HOUSE, COLOURS, BANNERS, TEAMS, MATCH,
  STONE_RADIUS, WEIGHT,
} from './config.js';

// --- Screen layout -------------------------------------------------------
// The sheet rect leaves a top HUD band and a bottom weight-meter band.
export const HUD_TOP = 92;
export const METER_BOTTOM = 84;   // reserved band at the bottom of the canvas
export const SHEET_RECT = {
  x: 0,
  y: HUD_TOP,
  w: CANVAS.width,
  h: CANVAS.height - HUD_TOP - METER_BOTTOM,
};

// View range: show extra ice past the back line so the whole house fits
// inside the canvas at the vertical scale (right edge of the rings needs margin).
const VIEW_X_MAX = 47;

// --- World -> screen transform ------------------------------------------
// sheet x runs left->right, y runs top->bottom (yMin is the far side line).
export function worldToScreen(wx, wy) {
  const sx = SHEET_RECT.x + ((wx - SHEET.xMin) / (VIEW_X_MAX - SHEET.xMin)) * SHEET_RECT.w;
  const sy = SHEET_RECT.y + ((wy - SHEET.yMin) / (SHEET.yMax - SHEET.yMin)) * SHEET_RECT.h;
  return { x: sx, y: sy };
}

// Metres -> pixels (uniform: the sheet is scaled to fit the rect by height).
const SCALE_Y = SHEET_RECT.h / (SHEET.yMax - SHEET.yMin);
export const WORLD_SCALE = SCALE_Y;
export function metresToPx(m) { return m * SCALE_Y; }

// Screen -> world (pointer input, aim lines).
export function screenToWorld(sx, sy) {
  const wx = SHEET.xMin + ((sx - SHEET_RECT.x) / SHEET_RECT.w) * (VIEW_X_MAX - SHEET.xMin);
  const wy = SHEET.yMin + ((sy - SHEET_RECT.y) / SHEET_RECT.h) * (SHEET.yMax - SHEET.yMin);
  return { x: wx, y: wy };
}

// Convenience: draw a world-space circle in screen space.
export function circlePath(ctx, wx, wy, rMetres) {
  const p = worldToScreen(wx, wy);
  ctx.beginPath();
  ctx.arc(p.x, p.y, metresToPx(rMetres), 0, Math.PI * 2);
}

// --- Pre-rendered ice texture (pebble bumps + pebble scratches) ----------
// Built once into an offscreen canvas the size of the sheet rect; drawSheet
// blits it every frame instead of drawing thousands of specks live.
let iceTexture = null;

// Deterministic PRNG so the texture never changes between reloads.
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function buildIceTexture() {
  const cv = document.createElement('canvas');
  cv.width = SHEET_RECT.w;
  cv.height = SHEET_RECT.h;
  const g = cv.getContext('2d');

  // Base ice with a soft vertical gradient (deeper blue toward the boards).
  const grad = g.createLinearGradient(0, 0, 0, cv.height);
  grad.addColorStop(0, COLOURS.iceDeep);
  grad.addColorStop(0.5, COLOURS.ice);
  grad.addColorStop(1, COLOURS.iceDeep);
  g.fillStyle = grad;
  g.fillRect(0, 0, cv.width, cv.height);

  const rnd = mulberry32(20261229);

  // Pebble: tiny frozen droplets sprinkled over the whole sheet.
  const pebbleCount = Math.floor((cv.width * cv.height) / 90);
  for (let i = 0; i < pebbleCount; i++) {
    const x = rnd() * cv.width;
    const y = rnd() * cv.height;
    const r = 0.5 + rnd() * 1.4;
    g.fillStyle = rnd() < 0.7 ? COLOURS.pebble : COLOURS.ice;
    g.globalAlpha = 0.25 + rnd() * 0.45;
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
  }

  // Scratches: short near-horizontal shave marks left by stones and brushes.
  const scratchCount = Math.floor((cv.width * cv.height) / 700);
  g.lineCap = 'round';
  for (let i = 0; i < scratchCount; i++) {
    const x = rnd() * cv.width;
    const y = rnd() * cv.height;
    const len = 6 + rnd() * 46;
    const tilt = (rnd() - 0.5) * 0.5;
    g.strokeStyle = COLOURS.scratch;
    g.globalAlpha = 0.12 + rnd() * 0.3;
    g.lineWidth = 0.6 + rnd() * 1.1;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + len, y + tilt * len);
    g.stroke();
  }

  // A few wider shave bands where the sheet is swept most.
  for (let i = 0; i < 26; i++) {
    const y = rnd() * cv.height;
    g.strokeStyle = COLOURS.pebble;
    g.globalAlpha = 0.08 + rnd() * 0.1;
    g.lineWidth = 2 + rnd() * 5;
    g.beginPath();
    g.moveTo(rnd() * cv.width * 0.3, y);
    g.lineTo(cv.width * (0.5 + rnd() * 0.5), y + (rnd() - 0.5) * 14);
    g.stroke();
  }

  g.globalAlpha = 1;
  return cv;
}

export function getIceTexture() {
  if (!iceTexture) iceTexture = buildIceTexture();
  return iceTexture;
}

// --- Boards (wooden side rails carrying the banner words) ---------------
function drawBoards(ctx) {
  const top = SHEET_RECT.y;
  const bottom = SHEET_RECT.y + SHEET_RECT.h;
  const rails = [
    { y: top - 34, h: 34 },        // far rail (under the HUD band)
    { y: bottom, h: 34 },          // near rail (above the meter band)
  ];

  for (const rail of rails) {
    // Plank body with a darker lower edge and a lighter top highlight.
    ctx.fillStyle = COLOURS.board;
    ctx.fillRect(0, rail.y, CANVAS.width, rail.h);
    ctx.fillStyle = COLOURS.boardLight;
    ctx.fillRect(0, rail.y, CANVAS.width, 3);
    ctx.fillStyle = COLOURS.boardDark;
    ctx.fillRect(0, rail.y + rail.h - 4, CANVAS.width, 4);

    // Vertical plank seams.
    ctx.strokeStyle = COLOURS.boardDark;
    ctx.lineWidth = 2;
    for (let x = 0; x < CANVAS.width; x += 96) {
      ctx.beginPath();
      ctx.moveTo(x, rail.y);
      ctx.lineTo(x, rail.y + rail.h);
      ctx.stroke();
    }

    // Banner words stamped along the rail.
    ctx.font = 'bold 17px Georgia, serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const cy = rail.y + rail.h / 2;
    for (let i = 0; i < BANNERS.length; i++) {
      const word = BANNERS[i];
      const x = (CANVAS.width / BANNERS.length) * (i + 0.5);
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.fillText(word, x, cy + 1);
      ctx.fillStyle = COLOURS.boardLight;
      ctx.fillText(word, x, cy);
    }
  }
}

// --- Lines: centre, hog, tee, back --------------------------------------
function drawLines(ctx) {
  const drawVLine = (wx, colour, width, dash) => {
    const p = worldToScreen(wx, 0);
    ctx.save();
    ctx.strokeStyle = colour;
    ctx.lineWidth = width;
    if (dash) ctx.setLineDash(dash);
    ctx.beginPath();
    ctx.moveTo(p.x, SHEET_RECT.y);
    ctx.lineTo(p.x, SHEET_RECT.y + SHEET_RECT.h);
    ctx.stroke();
    ctx.restore();
  };

  // Centre line: solid red-ish, runs the length of the playing area.
  drawVLine(SHEET.xMin + 6, COLOURS.ringCoral, 3);
  // Hog lines: solid, at delivery-side and house-side hogs.
  drawVLine(SHEET.hogX, COLOURS.ringTeal, 4);
  drawVLine(SHEET.xMin + 24, COLOURS.ringTeal, 4);
  // Tee line through the house centre.
  drawVLine(SHEET.teeLineX, COLOURS.ringTeal, 4);
  // Back line: dashed, past it a stone is removed.
  drawVLine(SHEET.backLineX, COLOURS.boardDark, 3, [10, 8]);

  // Side lines (the sheet edges).
  for (const wy of [SHEET.yMin, SHEET.yMax]) {
    const p = worldToScreen(0, wy);
    ctx.strokeStyle = COLOURS.boardDark;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(SHEET_RECT.x, p.y);
    ctx.lineTo(SHEET_RECT.x + SHEET_RECT.w, p.y);
    ctx.stroke();
  }
}

// --- House rings: deep teal / white / coral / amber button --------------
// Rings are painted from the outside in, each circle stroked as well as
// filled so the bands stay crisp against the pebbled ice.
function drawHouse(ctx) {
  const centre = worldToScreen(HOUSE.x, HOUSE.y);
  const bands = [
    { r: HOUSE.radius, fill: COLOURS.ringTeal },
    { r: HOUSE.radius * 0.66, fill: COLOURS.ringWhite },
    { r: HOUSE.radius * 0.33, fill: COLOURS.ringCoral },
  ];
  for (const band of bands) {
    circlePath(ctx, HOUSE.x, HOUSE.y, band.r);
    ctx.fillStyle = band.fill;
    ctx.fill();
    ctx.strokeStyle = COLOURS.ringTeal;
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }
  // The button at the tee.
  circlePath(ctx, HOUSE.x, HOUSE.y, 0.16);
  ctx.fillStyle = COLOURS.button;
  ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.35)';
  ctx.lineWidth = 1;
  ctx.stroke();

  // Tee-line mark crossing the button (small cross hairs).
  ctx.strokeStyle = 'rgba(15,95,110,0.8)';
  ctx.lineWidth = 2;
  const arm = metresToPx(0.3);
  ctx.beginPath();
  ctx.moveTo(centre.x - arm, centre.y);
  ctx.lineTo(centre.x + arm, centre.y);
  ctx.moveTo(centre.x, centre.y - arm);
  ctx.lineTo(centre.x, centre.y + arm);
  ctx.stroke();
}

// --- drawSheet: everything static on the ice ----------------------------
// Paints ice texture, lines and house, then the banner boards over the top.
export function drawSheet(ctx) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(SHEET_RECT.x, SHEET_RECT.y, SHEET_RECT.w, SHEET_RECT.h);
  ctx.clip();

  // Ice base + pre-baked pebble/scratch texture.
  ctx.fillStyle = COLOURS.ice;
  ctx.fillRect(SHEET_RECT.x, SHEET_RECT.y, SHEET_RECT.w, SHEET_RECT.h);
  ctx.drawImage(getIceTexture(), SHEET_RECT.x, SHEET_RECT.y);

  drawLines(ctx);
  drawHouse(ctx);
  ctx.restore();

  // Boards sit outside the ice clip so they frame the sheet.
  drawBoards(ctx);
}

// --- drawStone: granite body, team handle, shadow, specular -------------
// stone: { x, y, team: 'ember'|'glacier', angle? } in world metres.
export function drawStone(ctx, stone) {
  const team = TEAMS[stone.team] || TEAMS.ember;
  const p = worldToScreen(stone.x, stone.y);
  const r = metresToPx(STONE_RADIUS);
  const angle = stone.angle || 0;

  // Soft contact shadow, offset down-right from the light source.
  const sg = ctx.createRadialGradient(
    p.x + r * 0.3, p.y + r * 0.42, r * 0.2,
    p.x + r * 0.3, p.y + r * 0.42, r * 1.35,
  );
  sg.addColorStop(0, 'rgba(4,18,28,0.42)');
  sg.addColorStop(1, 'rgba(4,18,28,0)');
  ctx.fillStyle = sg;
  ctx.beginPath();
  ctx.ellipse(p.x + r * 0.3, p.y + r * 0.42, r * 1.35, r * 1.1, 0, 0, Math.PI * 2);
  ctx.fill();

  // Granite body: cool grey radial gradient lit from the upper left.
  const bg = ctx.createRadialGradient(
    p.x - r * 0.38, p.y - r * 0.44, r * 0.08,
    p.x, p.y, r,
  );
  bg.addColorStop(0, '#9aa4b1');
  bg.addColorStop(0.45, '#66707d');
  bg.addColorStop(0.8, '#414955');
  bg.addColorStop(1, '#262c35');
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
  ctx.fill();

  // Dark granite rim so the stone reads against pale ice.
  ctx.strokeStyle = 'rgba(12,16,22,0.85)';
  ctx.lineWidth = Math.max(1, r * 0.12);
  ctx.stroke();

  // Handle: team-coloured bar across the top, rotated with the stone.
  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.rotate(angle);
  ctx.lineCap = 'round';
  ctx.strokeStyle = team.dark;
  ctx.lineWidth = r * 0.46;
  ctx.beginPath();
  ctx.moveTo(-r * 0.52, 0);
  ctx.lineTo(r * 0.52, 0);
  ctx.stroke();
  ctx.strokeStyle = team.colour;
  ctx.lineWidth = r * 0.3;
  ctx.beginPath();
  ctx.moveTo(-r * 0.5, 0);
  ctx.lineTo(r * 0.5, 0);
  ctx.stroke();
  // Grip button at the centre of the handle.
  ctx.fillStyle = team.light;
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.17, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Specular: small bright arc on the upper-left shoulder.
  ctx.strokeStyle = 'rgba(255,255,255,0.55)';
  ctx.lineWidth = Math.max(1, r * 0.14);
  ctx.beginPath();
  ctx.arc(p.x, p.y, r * 0.74, Math.PI * 1.08, Math.PI * 1.52);
  ctx.stroke();
}

// --- drawBrushTrail: fading swept ribbon + the two brush heads ----------
// state.brushTrail: [{ x, y, age? }] world points, oldest first (age 0..1
// newest, defaults to index-based fade). state.sweeping: { x, y, dir? }
// world position of the stone being swept; dir is travel direction (rad).
export function drawBrushTrail(ctx, state) {
  const trail = (state && state.brushTrail) || [];
  if (trail.length > 1) {
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (let i = 1; i < trail.length; i++) {
      const a = trail[i - 1];
      const b = trail[i];
      // Newest segments are widest and brightest, oldest melt into the ice.
      const f = i / trail.length;
      const age = (b.age != null) ? b.age : 1 - f;
      const p0 = worldToScreen(a.x, a.y);
      const p1 = worldToScreen(b.x, b.y);
      ctx.strokeStyle = `rgba(235,250,255,${(0.05 + 0.4 * f).toFixed(3)})`;
      ctx.lineWidth = 2 + 14 * f;
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y);
      ctx.lineTo(p1.x, p1.y);
      ctx.stroke();
      // A cooler inner streak where the brush actually bit the pebble.
      ctx.strokeStyle = `rgba(150,220,240,${(0.04 + 0.3 * f * (1 - age)).toFixed(3)})`;
      ctx.lineWidth = 1 + 5 * f;
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y);
      ctx.lineTo(p1.x, p1.y);
      ctx.stroke();
    }
    ctx.restore();
  }

  // Two brush heads just ahead of the sweeping stone, fanned to either side.
  const sw = state && state.sweeping;
  if (!sw) return;
  const dir = (sw.dir != null) ? sw.dir : 0;
  const head = worldToScreen(sw.x, sw.y);
  const fwd = { x: Math.cos(dir), y: Math.sin(dir) };
  const side = { x: -fwd.y, y: fwd.x };
  const lead = metresToPx(0.34);
  const spread = metresToPx(0.2);

  for (const s of [-1, 1]) {
    const hx = head.x + fwd.x * lead + side.x * spread * s;
    const hy = head.y + fwd.y * lead + side.y * spread * s;
    ctx.save();
    ctx.translate(hx, hy);
    ctx.rotate(dir + s * 0.35);
    // Pad: rounded block, brighter leading edge.
    ctx.fillStyle = 'rgba(28,44,56,0.9)';
    ctx.strokeStyle = 'rgba(230,248,255,0.85)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(-9, -6, 18, 12, 4);
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = 'rgba(84,216,238,0.9)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-7, -4);
    ctx.lineTo(7, -4);
    ctx.stroke();
    ctx.restore();
  }
}

// --- drawAim: dotted predicted path, target marker, turn arrow ----------
// state.aim: { path: [{x,y}] world points, target: {x,y}, turn: +1|-1,
//              weight: 0..100 }. All sub-fields are optional.
export function drawAim(ctx, state) {
  const aim = state && state.aim;
  if (!aim || aim.active === false) return;
  const col = COLOURS.aim;

  // Dotted line along the predicted trajectory, fading toward the target.
  const path = aim.path || [];
  if (path.length > 1) {
    ctx.save();
    ctx.lineCap = 'round';
    ctx.setLineDash([3, 11]);
    for (let i = 1; i < path.length; i++) {
      const f = i / (path.length - 1);
      const a = worldToScreen(path[i - 1].x, path[i - 1].y);
      const b = worldToScreen(path[i].x, path[i].y);
      ctx.strokeStyle = `rgba(255,122,47,${(0.75 - 0.45 * f).toFixed(3)})`;
      ctx.lineWidth = 4 - 2 * f;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }
    ctx.restore();
  }

  if (!aim.target) return;
  const t = worldToScreen(aim.target.x, aim.target.y);
  const tr = metresToPx(0.35);

  // Target marker: ring + cross hairs, with a soft pulsing halo.
  ctx.save();
  ctx.strokeStyle = col;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(t.x, t.y, tr, 0, Math.PI * 2);
  ctx.stroke();
  ctx.globalAlpha = 0.4;
  ctx.beginPath();
  ctx.arc(t.x, t.y, tr * 1.7, 0, Math.PI * 2);
  ctx.stroke();
  ctx.globalAlpha = 1;
  ctx.lineWidth = 2;
  const arm = tr * 0.55;
  ctx.beginPath();
  ctx.moveTo(t.x - arm, t.y);
  ctx.lineTo(t.x + arm, t.y);
  ctx.moveTo(t.x, t.y - arm);
  ctx.lineTo(t.x, t.y + arm);
  ctx.stroke();
  ctx.fillStyle = col;
  ctx.beginPath();
  ctx.arc(t.x, t.y, 3.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Turn arrow: arc around the target showing which way it will curl.
  const turn = aim.turn || 0;
  if (turn !== 0) {
    const rr = tr * 2.5;
    const start = turn > 0 ? Math.PI * 1.15 : Math.PI * 1.85;
    const end = turn > 0 ? Math.PI * 1.85 : Math.PI * 1.15;
    ctx.save();
    ctx.strokeStyle = col;
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(t.x, t.y, rr, start, end, turn < 0);
    ctx.stroke();
    // Arrowhead at the leading end of the arc.
    const tipA = turn > 0 ? end : start;
    const hx = t.x + Math.cos(tipA) * rr;
    const hy = t.y + Math.sin(tipA) * rr;
    const tang = tipA + (turn > 0 ? Math.PI / 2 : -Math.PI / 2);
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.moveTo(hx, hy);
    ctx.lineTo(hx - Math.cos(tang - 0.5) * 10, hy - Math.sin(tang - 0.5) * 10);
    ctx.lineTo(hx - Math.cos(tang + 0.5) * 10, hy - Math.sin(tang + 0.5) * 10);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
}

// --- drawWeightMeter: bottom-band 0..100 meter with Guard/Draw/Takeout --
// state.aim.weight (0..100) places the marker; absent weight shows 0.
export function drawWeightMeter(ctx, state) {
  const bandTop = CANVAS.height - METER_BOTTOM;
  const trackX = 260;
  const trackW = CANVAS.width - trackX * 2;
  const trackY = bandTop + 24;
  const trackH = 26;
  const toX = (w) => trackX + ((w - WEIGHT.min) / (WEIGHT.max - WEIGHT.min)) * trackW;

  // Band backdrop so the meter reads as its own HUD strip.
  ctx.fillStyle = 'rgba(9,20,28,0.92)';
  ctx.fillRect(0, bandTop, CANVAS.width, METER_BOTTOM);

  // Zone blocks: Guard (teal) | Draw (amber) | Takeout (coral).
  const zones = [
    { a: WEIGHT.min, b: WEIGHT.guardTop, fill: '#0f5f6e', label: 'GUARD' },
    { a: WEIGHT.guardTop, b: WEIGHT.drawTop, fill: '#f2a93b', label: 'DRAW' },
    { a: WEIGHT.drawTop, b: WEIGHT.max, fill: '#e2553f', label: 'TAKEOUT' },
  ];
  ctx.font = 'bold 12px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const z of zones) {
    const x0 = toX(z.a);
    const x1 = toX(z.b);
    ctx.fillStyle = z.fill;
    ctx.fillRect(x0, trackY, x1 - x0, trackH);
    ctx.fillStyle = 'rgba(255,255,255,0.92)';
    ctx.fillText(z.label, (x0 + x1) / 2, trackY + trackH / 2);
    ctx.fillStyle = 'rgba(9,20,28,0.75)';
    ctx.fillRect(x1 - 1, trackY, 2, trackH);
  }

  // Track frame + numeric ticks under the zone boundaries.
  ctx.strokeStyle = 'rgba(234,246,250,0.55)';
  ctx.lineWidth = 2;
  ctx.strokeRect(trackX, trackY, trackW, trackH);
  ctx.fillStyle = 'rgba(234,246,250,0.8)';
  ctx.font = '11px Georgia, serif';
  for (const w of [WEIGHT.min, WEIGHT.guardTop, WEIGHT.drawTop, WEIGHT.max]) {
    ctx.fillText(String(w), toX(w), trackY + trackH + 12);
  }

  // Marker: needle + flag at the current weight.
  const weight = (state && state.aim && state.aim.weight != null)
    ? state.aim.weight : WEIGHT.min;
  const mx = toX(Math.max(WEIGHT.min, Math.min(WEIGHT.max, weight)));
  const tipY = trackY - 4;
  ctx.fillStyle = '#eaf6fa';
  ctx.beginPath();
  ctx.moveTo(mx, tipY);
  ctx.lineTo(mx - 8, tipY - 12);
  ctx.lineTo(mx + 8, tipY - 12);
  ctx.closePath();
  ctx.fill();

  ctx.closePath();
  ctx.fill();

  // Needle line through the track and the numeric read-out above the flag.
  ctx.strokeStyle = '#eaf6fa';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(mx, tipY - 12);
  ctx.lineTo(mx, trackY + trackH);
  ctx.stroke();
  ctx.fillStyle = '#eaf6fa';
  ctx.font = 'bold 13px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.fillText(String(Math.round(weight)), mx, tipY - 22);
}

// --- HUD helpers --------------------------------------------------------
// team: 'ember' | 'glacier' | 'both' | anything else → neutral steel.
function hudTeam(team) {
  if (team === 'ember' || team === 'glacier') return TEAMS[team];
  return { colour: '#9fb6c4', dark: '#4a5c68', light: '#dceaf1', name: String(team || '') };
}

// Small filled chevron — the hammer (last-stone) marker beside a team.
function hammerIcon(ctx, x, y, size, colour) {
  ctx.save();
  ctx.fillStyle = colour;
  ctx.beginPath();
  ctx.moveTo(x - size * 0.4, y + size * 0.5);
  ctx.lineTo(x + size * 0.4, y + size * 0.5);
  ctx.lineTo(x + size * 0.4, y - size * 0.1);
  ctx.lineTo(x, y - size * 0.55);
  ctx.lineTo(x - size * 0.4, y - size * 0.1);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.55)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.restore();
}

// Big score block for one team: name, oversized numeral, hammer chevron.
function drawTeamScore(ctx, teamKey, value, x, hammerTeam) {
  const team = TEAMS[teamKey];
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 15px Georgia, serif';
  ctx.fillStyle = team.colour;
  ctx.fillText(team.name.toUpperCase(), x, 24);
  ctx.font = 'bold 44px Georgia, serif';
  ctx.fillStyle = COLOURS.hudText;
  ctx.fillText(String(value), x, 58);
  if (hammerTeam === teamKey) {
    hammerIcon(ctx, x + 62, 58, 22, team.colour);
    ctx.font = 'bold 11px Georgia, serif';
    ctx.fillStyle = team.light;
    ctx.fillText('HAMMER', x + 78, 58);
  }
}

// One row of dots: each dot is a stone that team still has to throw.
function drawStonesLeft(ctx, teamKey, count, x, y) {
  const team = TEAMS[teamKey];
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 12px Georgia, serif';
  ctx.fillStyle = team.colour;
  ctx.fillText(team.name.toUpperCase(), x - 84, y);
  const n = Math.max(0, Math.min(MATCH.stonesPerEnd, count));
  for (let i = 0; i < MATCH.stonesPerEnd; i++) {
    ctx.beginPath();
    ctx.arc(x + i * 17, y, 5.5, 0, Math.PI * 2);
    if (i < n) {
      ctx.fillStyle = team.colour;
      ctx.fill();
      ctx.strokeStyle = team.dark;
      ctx.lineWidth = 1.5;
      ctx.stroke();
    } else {
      ctx.strokeStyle = 'rgba(234,246,250,0.28)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
  }
}

// --- drawScoreboard: top HUD band --------------------------------------
// Title + end counter, big team scores, hammer marker and stones-left dots
// for each side, plus a turn indicator naming the team to throw next.
export function drawScoreboard(ctx, state) {
  const S = state || {};
  ctx.save();
  ctx.fillStyle = COLOURS.hud;
  ctx.fillRect(0, 0, CANVAS.width, HUD_TOP);

  const end = S.end || 1;
  const endsTotal = S.endsTotal || MATCH.ends;
  const scores = S.scores || { ember: 0, glacier: 0 };

  // Left: the match title and the "End n of 6" counter under it.
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 24px Georgia, serif';
  ctx.fillStyle = COLOURS.hudText;
  ctx.fillText('FJORDLIGHT CURLING', 22, 26);
  ctx.font = 'bold 15px Georgia, serif';
  ctx.fillStyle = COLOURS.aim;
  ctx.fillText(`END ${end} / ${endsTotal}`, 24, 58);

  // Centre: EMBER score vs GLACIER score, big, with a small hammer icon
  // beside whichever team owns the last stone this end.
  drawTeamScore(ctx, 'ember', scores.ember || 0, 420, S.hammer);
  drawTeamScore(ctx, 'glacier', scores.glacier || 0, 690, S.hammer);

  // Right: stones still to throw for each team, one dot per remaining stone.
  const left = S.stonesLeft || {};
  drawStonesLeft(ctx, 'ember', left.ember || 0, 990, 30);
  drawStonesLeft(ctx, 'glacier', left.glacier || 0, 990, 66);

  // Turn indicator: pulsing team chevron + label on the far right.
  const turnTeam = S.turnTeam ? hudTeam(S.turnTeam) : null;
  if (turnTeam) {
    const on = 0.6 + 0.4 * Math.abs(Math.sin((S.time || 0) * 3));
    ctx.save();
    ctx.globalAlpha = on;
    ctx.fillStyle = turnTeam.colour;
    ctx.beginPath();
    ctx.moveTo(1252, 26);
    ctx.lineTo(1238, 44);
    ctx.lineTo(1266, 44);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.font = 'bold 14px Georgia, serif';
    ctx.fillStyle = turnTeam.colour;
    ctx.fillText(`${turnTeam.name.toUpperCase()} TO THROW`, 1262, 62);
  }
  ctx.restore();
}
// Translucent dim over the whole frame so overlay panels read clearly.
function dimFrame(ctx) {
  ctx.save();
  ctx.fillStyle = 'rgba(9,20,28,0.72)';
  ctx.fillRect(0, 0, CANVAS.width, CANVAS.height);
  ctx.restore();
}

// Centred panel with a title line and body lines stacked beneath it.
function panel(ctx, cx, cy, w, lines) {
  const lineH = 34;
  const h = lines.length * lineH + 30;
  const x = cx - w / 2;
  const y = cy - h / 2;
  ctx.save();
  ctx.fillStyle = 'rgba(9,20,28,0.96)';
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 12);
  ctx.fill();
  ctx.strokeStyle = COLOURS.aim;
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (let i = 0; i < lines.length; i++) {
    if (i === 0) {
      ctx.font = 'bold 24px Georgia, serif';
      ctx.fillStyle = COLOURS.aim;
    } else {
      ctx.font = '16px Georgia, serif';
      ctx.fillStyle = COLOURS.hudText;
    }
    ctx.fillText(lines[i], cx, y + 32 + i * lineH);
  }
  ctx.restore();
}

// --- drawOverlays: message banner, help / paused / winner panels --------
// Drawn last so it sits over the stones; each overlay dims the frame first.
export function drawOverlays(ctx, state) {
  const S = state || {};

  // Message banner: a centred strip under the HUD carrying state.message.
  if (S.message) {
    ctx.save();
    ctx.font = 'bold 20px Georgia, serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const w = Math.min(CANVAS.width - 80, ctx.measureText(S.message).width + 64);
    const x = (CANVAS.width - w) / 2;
    const y = HUD_TOP + 12;
    ctx.fillStyle = 'rgba(9,20,28,0.9)';
    ctx.beginPath();
    ctx.roundRect(x, y, w, 40, 8);
    ctx.fill();
    ctx.strokeStyle = COLOURS.aim;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = COLOURS.hudText;
    ctx.fillText(S.message, CANVAS.width / 2, y + 21);
    ctx.restore();
  }

  // Help overlay: full key legend, shown while state.help is true.
  if (S.help) {
    dimFrame(ctx);
    const lines = [
      'HOW TO PLAY',
      'DRAG on the ice to aim — the arrow shows the curl direction.',
      'SPACE or release to throw; hold SHIFT while sweeping.',
      '1 / 2 / 3 pick Guard / Draw / Takeout weight on the meter.',
      'H toggles this help · P pauses · R restarts the match.',
      'Closest stone to the button scores — one point per counter.',
    ];
    panel(ctx, CANVAS.width / 2, CANVAS.height / 2, 660, lines.length * 34 + 44, lines);
  }

  drawPauseOverlay(ctx, S);
  drawWinnerOverlay(ctx, S);
  drawEndScoreTable(ctx, S);
}
// Paused banner: dims the frame and shows a single PAUSED plate.
function drawPauseOverlay(ctx, S) {
  if (!S.paused) return;
  dimFrame(ctx);
  panel(ctx, CANVAS.width / 2, CANVAS.height / 2, 420, [
    'PAUSED',
    'Press P to resume the match.',
    'Press H for the controls.',
  ]);
}

// Winner banner: names the champion with the final score line.
function drawWinnerOverlay(ctx, S) {
  if (!S.winner) return;
  dimFrame(ctx);
  const scores = S.scores || { ember: 0, glacier: 0 };
  const team = hudTeam(S.winner);
  const isDraw = S.winner === 'draw' || S.winner === 'tie';
  const lines = [
    isDraw ? 'DRAW' : `${team.name.toUpperCase()} WINS`,
    isDraw
      ? `Even at ${scores.ember || 0} – ${scores.glacier || 0} after ${S.endsTotal || MATCH.ends} ends.`
      : `Final score  ${scores.ember || 0} – ${scores.glacier || 0}`,
    'Press R to play another match.',
  ];
  panel(ctx, CANVAS.width / 2, CANVAS.height / 2, 520, lines);
}
// Per-end score table: shown while an end is being scored or at match end.
function drawEndScoreTable(ctx, S) {
  if (S.phase !== 'end-scored' && S.phase !== 'match-over') return;
  const rows = S.perEnd || S.endScores || [];
  if (!rows.length) return;
  dimFrame(ctx);

  const boxW = 420;
  const rowH = 28;
  const boxH = 56 + (rows.length + 1) * rowH + 18;
  const x = (CANVAS.width - boxW) / 2;
  const y = (CANVAS.height - boxH) / 2;

  ctx.save();
  ctx.fillStyle = 'rgba(9,20,28,0.96)';
  ctx.beginPath();
  ctx.roundRect(x, y, boxW, boxH, 12);
  ctx.fill();
  ctx.strokeStyle = COLOURS.aim;
  ctx.lineWidth = 3;
  ctx.stroke();

  const colEnd = x + 70;
  const colEmber = x + boxW - 230;
  const colGlacier = x + boxW - 110;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  ctx.font = 'bold 17px Georgia, serif';
  ctx.fillStyle = COLOURS.aim;
  const heading = (S.phase === 'match-over') ? 'FINAL — POINTS BY END' : `END ${S.end} SCORE`;
  ctx.fillText(heading, x + boxW / 2, y + 30);

  ctx.font = 'bold 14px Georgia, serif';
  ctx.fillStyle = COLOURS.hudText;
  ctx.fillText('END', colEnd, y + 58);
  ctx.fillStyle = TEAMS.ember.colour;
  ctx.fillText('EMBER', colEmber, y + 58);
  ctx.fillStyle = TEAMS.glacier.colour;
  ctx.fillText('GLACIER', colGlacier, y + 58);
  let emberTotal = 0;
  let glacierTotal = 0;
  ctx.font = '15px Georgia, serif';
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i] || {};
    const e = (row.ember != null) ? row.ember : ((row[0] != null) ? row[0] : 0);
    const g = (row.glacier != null) ? row.glacier : ((row[1] != null) ? row[1] : 0);
    emberTotal += e;
    glacierTotal += g;
    const ry = y + 58 + (i + 1) * rowH;
    ctx.fillStyle = (i % 2) ? 'rgba(234,246,250,0.05)' : 'rgba(234,246,250,0.1)';
    ctx.fillRect(x + 16, ry - rowH / 2 + 2, boxW - 32, rowH - 4);
    ctx.fillStyle = COLOURS.hudText;
    ctx.fillText(String(i + 1), colEnd, ry);
    ctx.fillStyle = TEAMS.ember.colour;
    ctx.fillText(String(e), colEmber, ry);
    ctx.fillStyle = TEAMS.glacier.colour;
    ctx.fillText(String(g), colGlacier, ry);
  }

  // Totals footer rule so the running score reads at a glance.
  const fy = y + 58 + (rows.length + 1) * rowH;
  ctx.strokeStyle = 'rgba(234,246,250,0.4)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(x + 16, fy - rowH / 2);
  ctx.lineTo(x + boxW - 16, fy - rowH / 2);
  ctx.stroke();
  ctx.font = 'bold 15px Georgia, serif';
  ctx.fillStyle = COLOURS.hudText;
  ctx.fillText('TOTAL', colEnd, fy);
  ctx.fillStyle = TEAMS.ember.colour;
  ctx.fillText(String(emberTotal), colEmber, fy);
  ctx.fillStyle = TEAMS.glacier.colour;
  ctx.fillText(String(glacierTotal), colGlacier, fy);
  ctx.restore();
}
// --- createRenderer: the per-frame draw entry point ---------------------
// The 2D context is fetched once and closed over; draw(state) repaints the
// whole frame: clear, static sheet, brush trail, stones, then HUD layers.
export function createRenderer(canvas) {
  const ctx = canvas.getContext('2d');

  function draw(state) {
    ctx.clearRect(0, 0, CANVAS.width, CANVAS.height);
    drawSheet(ctx);
    drawBrushTrail(ctx, state);
    const stones = (state && state.stones) || [];
    for (const stone of stones) {
      if (stone && stone.active) drawStone(ctx, stone);
    }
    drawAim(ctx, state);
    drawWeightMeter(ctx, state);
    drawScoreboard(ctx, state);
    drawOverlays(ctx, state);
  }

  return { draw };
}





