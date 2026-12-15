/**
 * Where things go inside a quadrant: the clip, the paper beside it, the title and the note.
 * Type hugs the outer edges of the screen so the nameplate in the middle never covers it.
 */
import { clamp, isLeft, isTop, isWide, slotRect } from './geometry.js';

const LINE = 0.9;
const PLATE = 56; // room kept clear for the nameplate at the inner end of a title

/** The biggest font size (and number of lines) that fits `title` in the space. */
function fit(title, maxWidth, maxHeight) {
  let best = { size: 0, lines: 1 };
  for (const { lines, width } of title) {
    const size = Math.min(maxWidth / width, maxHeight / (lines === 1 ? 1 : lines * LINE));
    // One line wins unless two are clearly bigger.
    if (size > best.size * 1.15) best = { size, lines };
  }
  return { ...best, height: best.size * (best.lines === 1 ? 1 : best.lines * LINE) };
}

const inside = ([l, t, r, b], { w, h }, inset) =>
  [Math.max(l, inset.left), Math.max(t, inset.top), Math.min(r, w - inset.right), Math.min(b, h - inset.bottom)];

const noteHeight = (size) => 1.35 * clamp(size.w * 0.0125, 14, 20);

/** Splits a rect into a title bar on its outer (top or bottom) edge and the picture. */
function barAndPicture([l, t, r, b], barOnTop, bar) {
  return barOnTop
    ? { cell: [l, t, r, t + bar], pic: [l, t + bar, r, b] }
    : { cell: [l, b - bar, r, b], pic: [l, t, r, b - bar] };
}

/**
 * @param slot   the corner the tile is in
 * @param toward for a tile behind Back, the corner it is heading to or came from
 * @param view   { back, cross, size, inset }
 * @param tile   { tall, title }  title = [{ lines, width }] with widths at font size 1
 */
export function tileBoxes(slot, toward, view, tile) {
  const { back, cross, size, inset } = view;
  const rect = slotRect(slot, cross, size);

  if (slot === back) {
    // Hidden behind Back: borrow the neighbour's layout so the tile slides out fully formed.
    const boxes = tileBoxes(toward, toward, view, tile);
    const other = slotRect(toward, cross, size);
    const dx = rect[0] - other[0];
    const dy = rect[1] - other[1];
    const shift = ([l, t, r, b]) => [l + dx, t + dy, r + dx, b + dy];
    const { title, note } = boxes;
    return {
      pic: shift(boxes.pic),
      cell: shift(boxes.cell),
      title: { ...title, x: title.x + dx, y: title.y + dy },
      note: { ...note, x: note.x + dx, y: note.y + dy },
    };
  }

  const [l, t, r, b] = rect;
  const w = r - l;
  const h = b - t;
  const top = isTop(slot);
  const backLeft = isLeft(back);
  const backTop = isTop(back);
  const noNote = { x: l, y: t, w: 0, show: 0 };

  if (isWide(size)) {
    if (isLeft(slot) !== backLeft) {
      // Two wide tiles stacked beside Back's column: clip on the outside, paper on the inside.
      const picture = tile.tall ? Math.min(h * 0.8, w * 0.5) : w * 0.58;
      const pic = backLeft ? [r - picture, t, r, b] : [l, t, l + picture, b];
      const cell = backLeft ? [l, t, r - picture, b] : [l + picture, t, r, b];
      const room = inside(cell, size, inset);
      const width = room[2] - room[0];
      const pad = clamp(width * 0.07, 14, 44);
      const { size: font, lines, height } = fit(tile.title, width - 2 * pad, h * 0.34);
      const x = room[0] + pad;
      const y = top ? room[1] + pad * 0.8 + height / 2 : room[3] - pad * 0.7 - height / 2;
      const noteY = top ? y + height / 2 + font * 0.1 : y - height / 2 - font * 0.04 - noteHeight(size);
      return {
        pic, cell,
        title: { x, y, size: font, lines, turn: 0 },
        note: { x: x + 3, y: noteY, w: width - 2 * pad, show: 1 },
      };
    }
    // The tall tile sharing a column with Back: title bar on the far edge.
    const edge = backTop ? inset.bottom : inset.top;
    const bar = Math.max(h < 340 ? 56 : 84, h * 0.19);
    const { pic, cell } = barAndPicture(rect, !backTop, bar + edge);
    const room = inside(cell, size, inset);
    const pad = clamp(w * 0.05, 14, 44);
    const { size: font, lines } = fit(tile.title, room[2] - room[0] - 2 * pad, bar * 0.84);
    return { pic, cell, title: { x: room[0] + pad, y: (room[1] + room[3]) / 2, size: font, lines, turn: 0 }, note: noNote };
  }

  if (top === backTop) {
    if (tile.tall) {
      // Beside Back on a phone: upright clip outside, the title running up a strip next to it.
      const picture = Math.min(h * 0.6, w * 0.64);
      const pic = backLeft ? [r - picture, t, r, b] : [l, t, l + picture, b];
      const cell = backLeft ? [l, t, r - picture, b] : [l + picture, t, r, b];
      const room = inside(cell, size, inset);
      const strip = room[2] - room[0];
      const { size: font, lines } = fit(tile.title, room[3] - room[1] - 18 - PLATE, strip * 0.7);
      return { pic, cell, title: { x: (room[0] + room[2]) / 2, y: room[3] - (top ? PLATE : 18), size: font, lines, turn: -90 }, note: noNote };
    }
    const bar = clamp(h * 0.2, 52, 90);
    const { pic, cell } = barAndPicture(rect, top, bar + (top ? inset.top : inset.bottom));
    const room = inside(cell, size, inset);
    const { size: font, lines } = fit(tile.title, room[2] - room[0] - 28, bar * 0.76);
    return { pic, cell, title: { x: room[0] + 14, y: (room[1] + room[3]) / 2, size: font, lines, turn: 0 }, note: noNote };
  }

  const bar = clamp(h * 0.13, 52, 96);
  const { pic, cell } = barAndPicture(rect, !backTop, bar + (backTop ? inset.bottom : inset.top));
  const room = inside(cell, size, inset);
  const { size: font, lines } = fit(tile.title, room[2] - room[0] - 24, bar * 0.82);
  return { pic, cell, title: { x: room[0] + 12, y: (room[1] + room[3]) / 2, size: font, lines, turn: 0 }, note: noNote };
}

/** The Back button on a full page, in the corner the page grew from. */
export function chipRect(slot, size, inset) {
  const wide = isWide(size);
  const w = wide ? clamp(size.w * 0.11, 120, 180) : 104;
  const h = wide ? clamp(size.h * 0.1, 56, 96) : 60;
  const x = isLeft(slot) ? 0 : size.w - w - inset.right;
  const y = isTop(slot) ? 0 : size.h - h - inset.bottom;
  return [x, y, x + w + (isLeft(slot) ? inset.left : inset.right), y + h + (isTop(slot) ? inset.top : inset.bottom)];
}

/** A tile grown to fill the screen. `textHeight` is how tall its text wants to be. */
export function pageBoxes(slot, { size, inset }, tile, textHeight) {
  const { w, h } = size;
  const left = isLeft(slot);
  const top = isTop(slot);
  const chip = chipRect(slot, size, inset);

  if (isWide(size)) {
    const picture = tile.tall ? (h * 9) / 16 : w * 0.6;
    const pic = left ? [w - picture, 0, w, h] : [0, 0, picture, h];
    const cell = left ? [0, 0, w - picture, h] : [picture, 0, w, h];
    const room = inside(cell, size, inset);
    const width = room[2] - room[0];
    const pad = clamp(width * 0.08, 22, 90);
    const { size: font, lines, height } = fit(tile.title, width - 2 * pad, h * (h < 500 ? 0.18 : 0.26));
    const y = top ? Math.max(chip[3] + 16, h * 0.2) : Math.max(room[1] + 18, h * 0.1);
    const bodyY = y + height + (h < 500 ? 8 : 24);
    const end = top ? room[3] - 16 : chip[1] - 16;
    return {
      pic, cell,
      title: { x: room[0] + pad, y: y + height / 2, size: font, lines, turn: 0 },
      body: { x: room[0] + pad, y: bodyY, w: Math.min(620, width - 2 * pad), h: Math.min(textHeight, end - bodyY) },
    };
  }

  // On a phone the clip fills the screen and the text sits on a sheet at the end away from Back.
  const pad = 20;
  const width = w - inset.left - inset.right - 2 * pad;
  const { size: font, lines, height } = fit(tile.title, width, 84);
  const edge = top ? inset.bottom : inset.top;
  const body = Math.min(textHeight, h * 0.66 - height - 2 * pad);
  const sheet = pad + height + 10 + body + pad + edge;
  const y = top ? h - sheet : 0;
  const start = y + (top ? 0 : edge) + pad;
  return {
    pic: top ? [0, 0, w, h - sheet + 1] : [0, sheet - 1, w, h],
    cell: [0, y, w, y + sheet],
    title: { x: inset.left + pad, y: start + height / 2, size: font, lines, turn: 0 },
    body: { x: inset.left + pad, y: start + height + 10, w: width, h: body },
  };
}
