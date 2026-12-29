// Fjordlight Curling - pointer and keyboard input.
// Maps browser events to game callbacks in 1280x800 canvas coordinates.

export function createInput(canvas, handlers) {
  const h = handlers || {};
  const keys = new Set();
  const mouse = { x: 640, y: 400, down: false };

  // Scale a DOM pointer position into the fixed 1280x800 game space.
  function toGame(evt) {
    const rect = canvas.getBoundingClientRect();
    const sx = rect.width > 0 ? 1280 / rect.width : 1;
    const sy = rect.height > 0 ? 800 / rect.height : 1;
    mouse.x = (evt.clientX - rect.left) * sx;
    mouse.y = (evt.clientY - rect.top) * sy;
    return mouse;
  }

  function onMove(evt) {
    const p = toGame(evt);
    if (typeof h.onAim === 'function') h.onAim(p.x, p.y);
  }

  function onWheel(evt) {
    if (typeof h.onWeight === 'function') {
      h.onWeight(evt.deltaY);
    }
    // Keep the page from scrolling while aiming weight.
    if (evt.cancelable) evt.preventDefault();
  }

  function onDown(evt) {
    toGame(evt);
    mouse.down = true;
    if (typeof h.onAim === 'function') h.onAim(mouse.x, mouse.y);
    if (evt.cancelable) evt.preventDefault();
  }

  function onUp(evt) {
    if (evt && typeof evt.clientX === 'number') toGame(evt);
    mouse.down = false;
    if (typeof h.onRelease === 'function') h.onRelease();
  }

  // Sweep is a hold-to-brush action (Shift or F), reported via onSweep(on).
  const SWEEP_CODES = ['ShiftLeft', 'ShiftRight', 'KeyF'];

  function sweepKey(code) {
    return SWEEP_CODES.indexOf(code) !== -1;
  }

  function onKeyDown(evt) {
    const code = evt.code;
    if (code === 'Space' || code === 'ArrowUp' || code === 'ArrowDown' ||
        code === 'ArrowLeft' || code === 'ArrowRight') {
      if (evt.cancelable) evt.preventDefault();
    }
    const wasDown = keys.has(code);
    keys.add(code);
    if (!wasDown && sweepKey(code) && typeof h.onSweep === 'function') {
      h.onSweep(true);
    }
    if (typeof h.onKey === 'function') h.onKey(code, true);
  }

  function onKeyUp(evt) {
    const code = evt.code;
    if (code === 'Space' || code === 'ArrowUp' || code === 'ArrowDown' ||
        code === 'ArrowLeft' || code === 'ArrowRight') {
      if (evt.cancelable) evt.preventDefault();
    }
    keys.delete(code);
    if (sweepKey(code) && typeof h.onSweep === 'function') {
      h.onSweep(false);
    }
    if (typeof h.onKey === 'function') h.onKey(code, false);
  }

  // Wire everything up.
  const targets = [
    [canvas, 'mousemove', onMove],
    [canvas, 'wheel', onWheel, { passive: false }],
    [canvas, 'mousedown', onDown],
    [window, 'mouseup', onUp],
    [window, 'keydown', onKeyDown],
    [window, 'keyup', onKeyUp],
  ];
  for (const entry of targets) {
    const [target, type, fn, opts] = entry;
    if (target && typeof target.addEventListener === 'function') {
      target.addEventListener(type, fn, opts);
    }
  }

  function destroy() {
    for (const entry of targets) {
      const [target, type, fn, opts] = entry;
      if (target && typeof target.removeEventListener === 'function') {
        target.removeEventListener(type, fn, opts);
      }
    }
    keys.clear();
    mouse.down = false;
  }

  return { keys, mouse, destroy };
}
