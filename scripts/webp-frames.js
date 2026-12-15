/**
 * Plays an animated WebP frame by frame onto a canvas.
 *
 * WebGL only ever sees the first frame of an animated image, so the file is split into its
 * frames here. Used only when a phone refuses to play video, as iPhones do in Low Power Mode.
 */
const ascii = (bytes, at) => String.fromCharCode(...bytes.subarray(at, at + 4));
const uint24 = (bytes, at) => bytes[at] | (bytes[at + 1] << 8) | (bytes[at + 2] << 16);

/** Wraps one frame's data as a still WebP file of its own. */
function asFile(data, width, height) {
  const hasAlpha = ascii(data, 0) === 'ALPH';
  const padded = data.length + (data.length & 1);
  const payload = 4 + (hasAlpha ? 18 : 0) + padded;
  const file = new Uint8Array(8 + payload);
  const view = new DataView(file.buffer);
  const text = (string, at) => [...string].forEach((c, i) => { file[at + i] = c.charCodeAt(0); });
  text('RIFF', 0);
  view.setUint32(4, payload, true);
  text('WEBP', 8);
  let at = 12;
  if (hasAlpha) {
    text('VP8X', at);
    view.setUint32(at + 4, 10, true);
    file[at + 8] = 0x10;
    for (const [value, to] of [[width - 1, at + 12], [height - 1, at + 15]]) {
      file[to] = value & 255;
      file[to + 1] = (value >> 8) & 255;
      file[to + 2] = (value >> 16) & 255;
    }
    at += 18;
  }
  file.set(data, at);
  return new Blob([file], { type: 'image/webp' });
}

export function splitWebp(bytes) {
  if (ascii(bytes, 0) !== 'RIFF' || ascii(bytes, 8) !== 'WEBP') return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const clip = { width: 0, height: 0, duration: 0, frames: [] };
  for (let at = 12; at + 8 <= bytes.length;) {
    const kind = ascii(bytes, at);
    const length = view.getUint32(at + 4, true);
    const body = at + 8;
    if (kind === 'VP8X') {
      clip.width = uint24(bytes, body + 4) + 1;
      clip.height = uint24(bytes, body + 7) + 1;
    } else if (kind === 'ANMF' && body + length <= bytes.length) {
      const width = uint24(bytes, body + 6) + 1;
      const height = uint24(bytes, body + 9) + 1;
      const flags = bytes[body + 15];
      clip.frames.push({
        x: uint24(bytes, body) * 2,
        y: uint24(bytes, body + 3) * 2,
        width,
        height,
        start: clip.duration,
        clears: (flags & 1) !== 0,
        replaces: (flags & 2) !== 0,
        file: asFile(bytes.subarray(body + 16, body + length), width, height),
      });
      clip.duration += uint24(bytes, body + 12) || 67;
    }
    at = body + length + (length & 1);
  }
  return clip.frames.length && clip.width ? clip : null;
}

export class WebpPlayer {
  ready = false;
  version = 0;

  constructor(url, onFrame) {
    this.onFrame = onFrame;
    this.element = document.createElement('canvas');
    this.paint = this.element.getContext('2d');
    this.abort = new AbortController();
    this.load(url).catch(() => {});
  }

  get width() { return this.element.width; }
  get height() { return this.element.height; }

  async load(url) {
    const reply = await fetch(url, { signal: this.abort.signal });
    this.clip = splitWebp(new Uint8Array(await reply.arrayBuffer()));
    if (!this.clip || this.disposed) return;
    this.element.width = this.clip.width;
    this.element.height = this.clip.height;
    this.index = 0;
    this.play();
  }

  play() {
    this.paused = false;
    if (this.clip && !this.running) this.run();
  }

  pause() {
    this.paused = true;
  }

  /** Frames build on each other, so they are always drawn in order. */
  async run() {
    this.running = true;
    const { frames, duration } = this.clip;
    while (!this.paused && !this.disposed) {
      const started = performance.now();
      const frame = frames[this.index];
      const bitmap = await createImageBitmap(frame.file);
      if (this.disposed) break;
      const before = frames[(this.index || frames.length) - 1];
      if (this.index === 0) this.paint.clearRect(0, 0, this.width, this.height);
      else if (before.clears) this.paint.clearRect(before.x, before.y, before.width, before.height);
      if (frame.replaces) this.paint.clearRect(frame.x, frame.y, frame.width, frame.height);
      this.paint.drawImage(bitmap, frame.x, frame.y);
      bitmap.close();
      this.ready = true;
      this.version++;
      this.onFrame();
      const end = frames[this.index + 1]?.start ?? duration;
      this.index = (this.index + 1) % frames.length;
      await new Promise((done) => setTimeout(done, Math.max(0, end - frame.start - (performance.now() - started))));
    }
    this.running = false;
  }

  dispose() {
    this.disposed = true;
    this.abort.abort();
  }
}
