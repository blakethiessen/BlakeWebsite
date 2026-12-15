import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  centreCross, farCorner, movedCross, openness, paintOrder, place, restCross, restPoint, slotRect, tilesNeeded,
} from '../scripts/geometry.js';
import { homeScheme, innerScheme } from '../scripts/colors.js';

const SCREENS = [
  { w: 1920, h: 1080 }, { w: 1440, h: 900 }, { w: 1024, h: 768 }, { w: 768, h: 1024 },
  { w: 390, h: 844 }, { w: 320, h: 568 }, { w: 844, h: 390 }, { w: 1000, h: 1000 },
];
const BACKS = [null, 0, 1, 2, 3];
const area = ([l, t, r, b]) => (r - l) * (b - t);
const holds = ([l, t, r, b], x, y) => x >= l - 1e-6 && x <= r + 1e-6 && y >= t - 1e-6 && y <= b + 1e-6;
const label = (size, back) => `${size.w}x${size.h} back ${back}`;

test('Back is slim and the other three quadrants are equal', () => {
  for (const size of SCREENS) for (const back of [0, 1, 2, 3]) for (const inset of [0, 40]) {
    const cross = restCross(back, size, { top: inset, right: inset, bottom: inset, left: inset });
    const whole = size.w * size.h;
    const areas = [0, 1, 2, 3].map((slot) => area(slotRect(slot, cross, size)) / whole);
    const [bar] = areas.splice(back, 1);
    assert.ok(bar < (inset ? 0.2 : 0.12), `${label(size, back)}: Back is ${bar}`);
    assert.ok(Math.max(...areas) - Math.min(...areas) < 0.01, `${label(size, back)}: ${areas}`);
  }
});

test('the four quadrants always fill the screen exactly, wherever the cross is', () => {
  for (const size of SCREENS) for (const back of BACKS) {
    const rest = restPoint(back, size);
    for (let slot = 0; slot < 4; slot++) for (let t = 0; t <= 1; t += 0.1) {
      const [x, y] = farCorner(slot, size);
      const cross = movedCross({ x: rest.x + (x - rest.x) * t, y: rest.y + (y - rest.y) * t }, back, size);
      const total = [0, 1, 2, 3].reduce((sum, s) => sum + area(slotRect(s, cross, size)), 0);
      assert.ok(Math.abs(total - size.w * size.h) < 1, `${label(size, back)} slot ${slot} at ${t}`);
    }
  }
});

test('an open quadrant fills the screen', () => {
  for (const size of SCREENS) for (const back of BACKS) for (let slot = 0; slot < 4; slot++) {
    const [x, y] = farCorner(slot, size);
    const cross = movedCross({ x, y }, back, size);
    assert.ok(Math.abs(area(slotRect(slot, cross, size)) - size.w * size.h) < 1, `${label(size, back)} slot ${slot}`);
    assert.equal(openness(slot, { x, y }, back, size), 1);
    assert.equal(openness(slot, restPoint(back, size), back, size), 0);
  }
});

test('no gaps at any moment of a turn, in either direction', () => {
  for (const size of SCREENS) for (const back of BACKS) {
    const cross = back === null ? centreCross(size) : restCross(back, size);
    const count = back === null ? 8 : 5;
    const bar = back === null ? null : slotRect(back, cross, size);
    for (let turn = -2; turn <= 2; turn += 0.07) {
      const painted = paintOrder(count, turn, back, cross, size);
      for (let i = 0.5; i < 24; i++) for (let j = 0.5; j < 24; j++) {
        const x = (i / 24) * size.w;
        const y = (j / 24) * size.h;
        if (bar && holds(bar, x, y)) continue;
        assert.ok(painted.some(({ rect }) => holds(rect, x, y)), `${label(size, back)} turn ${turn.toFixed(2)} at ${x},${y}`);
      }
    }
  }
});

test('turning forward moves tiles clockwise and turning back reverses it', () => {
  for (const home of [true, false]) {
    const count = home ? 8 : 5;
    const visible = (turn) => Array.from({ length: count }, (_, i) => [place(i, turn, count, home), i])
      .filter(([at]) => (home ? at >= 0 : at >= 1) && at <= 3).sort(([a], [b]) => a - b).map(([, i]) => i);
    const before = visible(0);
    const after = visible(1);
    assert.deepEqual(after.slice(1), before.slice(0, -1));
    assert.deepEqual(visible(count), before);
    assert.deepEqual(visible(-1).slice(0, -1), before.slice(1));
    assert.ok(count >= tilesNeeded(home));
  }
});

test('no two quadrants share a colour', () => {
  for (let base = 0; base < 360; base++) {
    for (const scheme of [homeScheme(4, undefined, base), homeScheme(4, 2, base), innerScheme(6, base)]) {
      assert.equal(new Set(scheme.map((s) => s.css)).size, scheme.length, `base ${base}`);
    }
  }
});
