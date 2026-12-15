/** Scrolling, dragging and keys. */
const DRAG_START = 9; // px before a press counts as a drag
const NOTCH = 80; // wheel movement that counts as one click of a mouse wheel
const NOTCH_REST = 150; // ms before another click of the wheel counts
const CARRY = 120; // ms that a thrown nameplate or a flicked ring keeps going

const canTurn = (stage) => stage.current.openSlot === null && !stage.card.isOpen;
const limit = (value, most) => Math.min(most, Math.max(-most, value));

function wheel(stage) {
  let lastNotch = 0;
  let settle;
  stage.el.addEventListener('wheel', (event) => {
    if (event.ctrlKey || !canTurn(stage)) return; // ctrl is pinch zoom
    event.preventDefault();
    const layer = stage.current;
    const raw = Math.abs(event.deltaY) >= Math.abs(event.deltaX) ? event.deltaY : event.deltaX;
    const delta = raw * (event.deltaMode ? 33 : 1);
    const now = performance.now();
    if (Math.abs(delta) >= NOTCH) {
      if (now - lastNotch > NOTCH_REST) {
        layer.rotate(Math.sign(delta));
        lastNotch = now;
      }
      return;
    }
    // Trackpads send many small steps: follow them, then settle on the nearest quadrant.
    layer.turnTarget += limit(delta, 50) / 260;
    stage.wake();
    clearTimeout(settle);
    settle = setTimeout(() => layer.rotate(0), 110);
  }, { passive: false });
}

function drag(stage) {
  let press = null;
  let swallowClick = false;

  stage.el.addEventListener('pointerdown', (event) => {
    if (!event.isPrimary || event.button !== 0 || !canTurn(stage)) return;
    if (event.target.closest('.back, .pause, .now-playing')) return;
    press = {
      id: event.pointerId,
      layer: stage.current,
      plate: Boolean(event.target.closest('.plate')),
      startX: event.clientX,
      startY: event.clientY,
      x: event.clientX,
      y: event.clientY,
      time: event.timeStamp,
      speedX: 0,
      speedY: 0,
      spin: 0,
      moved: false,
    };
  });

  addEventListener('pointermove', (event) => {
    if (!press || event.pointerId !== press.id) return;
    const { layer } = press;
    if (!press.moved) {
      if (Math.hypot(event.clientX - press.startX, event.clientY - press.startY) < DRAG_START) return;
      press.moved = true;
      stage.el.setPointerCapture(press.id);
      stage.el.classList.add('dragging');
    }
    const dx = event.clientX - press.x;
    const dy = event.clientY - press.y;
    const dt = Math.max(1, event.timeStamp - press.time);
    press.speedX = press.speedX * 0.6 + (dx / dt) * 0.4;
    press.speedY = press.speedY * 0.6 + (dy / dt) * 0.4;
    press.x = event.clientX;
    press.y = event.clientY;
    press.time = event.timeStamp;

    if (press.plate) {
      layer.dragPoint = { x: press.x, y: press.y };
    } else {
      // Like turning a wheel: only movement around the centre counts.
      const rx = press.x - layer.x.value;
      const ry = press.y - layer.y.value;
      const radius = Math.max(70, Math.hypot(rx, ry));
      const turned = (rx * dy - ry * dx) / radius / (Math.min(stage.size.w, stage.size.h) * 0.62);
      press.spin = press.spin * 0.6 + (turned / dt) * 0.4;
      layer.turnTarget += turned;
    }
    stage.wake();
  });

  const release = (event) => {
    if (!press || event.pointerId !== press.id) return;
    const { layer, plate, moved, x, y, speedX, speedY, spin, time } = press;
    press = null;
    if (!moved) return;
    stage.el.classList.remove('dragging');
    // The browser sends a click right after a drag.
    swallowClick = true;
    setTimeout(() => { swallowClick = false; }, 50);

    const held = event.type === 'pointercancel' || event.timeStamp - time > 80;
    if (!plate) {
      // A flick carries on to the next quadrant.
      layer.turnTarget = Math.round(layer.turnTarget + (held ? 0 : limit(spin * CARRY, 0.45)));
      stage.wake();
      return;
    }
    const carry = held ? 0 : CARRY;
    const slot = layer.release({ x: x + speedX * carry, y: y + speedY * carry });
    if (slot === null) return;
    if (slot === layer.back) {
      stage.router.back();
      return;
    }
    const tile = layer.tileAt(slot);
    if (tile) stage.router.visit(tile.node, tile);
  };
  addEventListener('pointerup', release);
  addEventListener('pointercancel', release);
  stage.el.addEventListener('click', (event) => {
    if (!swallowClick) return;
    swallowClick = false;
    event.preventDefault();
    event.stopPropagation();
  }, true);
}

function keys(stage) {
  const TURNS = { ArrowDown: 1, ArrowRight: 1, PageDown: 1, ArrowUp: -1, ArrowLeft: -1, PageUp: -1 };
  addEventListener('keydown', (event) => {
    if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
    if (event.key === 'Escape') {
      stage.router.back();
    } else if (event.key === ' ' && !event.target.closest('a, button, input, .body')) {
      event.preventDefault();
      stage.togglePause();
    } else if (TURNS[event.key] && canTurn(stage)) {
      event.preventDefault();
      stage.current.rotate(TURNS[event.key]);
    }
  });
}

export function listen(stage) {
  wheel(stage);
  drag(stage);
  keys(stage);
}
