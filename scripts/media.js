/**
 * Clips and photos, and deciding which of them play.
 *
 * While a frame is drawn, the layers say which clips they need with want(). settle() then plays
 * the biggest of them and unloads the rest, so a covered layer never holds on to a video.
 */
import { WebpPlayer } from './webp-frames.js';

const FOLDER = 'media/loops/';
const MOST_AT_ONCE = matchMedia('(max-width: 700px), (max-height: 500px)').matches ? 4 : 6;
const HAS_FRAME_EVENTS = 'requestVideoFrameCallback' in HTMLVideoElement.prototype;

class VideoPlayer {
  ready = false;
  version = 0;

  constructor(url, { startAt = 0, onFrame, onBlocked }) {
    const video = document.createElement('video');
    this.element = video;
    this.onFrame = onFrame;
    this.onBlocked = onBlocked;
    video.muted = true;
    video.loop = true;
    video.playsInline = true;
    video.setAttribute('muted', '');
    video.setAttribute('playsinline', '');
    video.disableRemotePlayback = true;
    video.preload = 'auto';
    video.addEventListener('loadedmetadata', () => {
      if (startAt) video.currentTime = startAt % video.duration;
    }, { once: true });
    video.src = url;
    this.watch();
    this.play();
  }

  get width() { return this.element.videoWidth; }
  get height() { return this.element.videoHeight; }

  watch() {
    const video = this.element;
    const seen = () => {
      if (this.disposed) return;
      this.ready = true;
      this.version++;
      this.onFrame();
    };
    if (HAS_FRAME_EVENTS) {
      const next = () => video.requestVideoFrameCallback(() => {
        if (this.disposed) return;
        seen();
        next();
      });
      next();
    } else {
      this.timer = setInterval(() => {
        if (!video.paused && video.readyState >= 2) seen();
      }, 1000 / 30);
    }
  }

  play() {
    this.element.play().catch((error) => {
      if (!this.disposed && error.name !== 'AbortError') this.onBlocked();
    });
  }

  pause() {
    this.element.pause();
  }

  dispose() {
    this.disposed = true;
    clearInterval(this.timer);
    this.element.pause();
    this.element.removeAttribute('src');
    this.element.load();
  }
}

class StillImage {
  ready = false;
  version = 'still';

  constructor(url, onFrame) {
    this.element = new Image();
    this.element.onload = () => {
      this.ready = true;
      onFrame();
    };
    this.element.src = url;
  }

  get width() { return this.element.naturalWidth; }
  get height() { return this.element.naturalHeight; }
}

export class Clip {
  constructor(library, name, entry) {
    this.library = library;
    this.name = name;
    this.isPhoto = Boolean(entry.photo);
    [this.width, this.height] = entry.size;
    this.tall = this.height > this.width;
    this.whole = Boolean(entry.whole);
    this.focus = entry.focus ?? [0.5, 0.5];
    this.focusTall = entry.focusTall ?? this.focus;
    this.levels = entry.ink ?? [0.05, 0.7];
  }

  url(suffix) {
    return FOLDER + this.name + suffix;
  }

  /** The best picture there is right now, or null while nothing has loaded. */
  get picture() {
    return [this.large, this.small, this.webp, this.largeStill, this.still].find((p) => p?.ready) ?? null;
  }

  loadStill(large) {
    const { changed } = this.library;
    this.still ??= new StillImage(this.url('.jpg'), changed);
    if (large && this.isPhoto) this.largeStill ??= new StillImage(this.url('-large.jpg'), changed);
  }

  play(large) {
    const { library } = this;
    const handlers = { onFrame: library.changed, onBlocked: library.block };
    if (library.blocked) {
      this.webp ??= new WebpPlayer(this.url('.webp'), library.changed);
      this.webp.play();
      return;
    }
    if (large && !this.large) {
      const startAt = this.small?.element.currentTime ?? 0;
      this.large = new VideoPlayer(this.url('-large.mp4'), {
        ...handlers,
        startAt,
        onFrame: () => {
          if (this.small) {
            this.small.dispose();
            this.small = null;
          }
          library.changed();
        },
      });
    } else if (!this.large && !this.small) {
      this.small = new VideoPlayer(this.url('.mp4'), handlers);
    }
    for (const player of [this.small, this.large]) if (player?.element.paused) player.play();
  }

  pause() {
    for (const player of [this.small, this.large, this.webp]) player?.pause();
  }

  unload() {
    for (const kind of ['small', 'large', 'webp']) {
      this[kind]?.dispose();
      this[kind] = null;
    }
  }
}

export class Library {
  blocked = false;
  wanted = new Map();
  clips = new Map();

  /** @param changed called whenever there is a new picture to draw */
  constructor(entries, changed) {
    this.changed = changed;
    for (const [name, entry] of Object.entries(entries)) this.clips.set(name, new Clip(this, name, entry));
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    this.paused = reduced.matches;
    reduced.addEventListener('change', () => this.setPaused(reduced.matches));
    document.addEventListener('visibilitychange', () => this.settle(false));
    // A tap is allowed to start video even when the phone blocks it otherwise.
    for (const type of ['click', 'touchend', 'keydown']) addEventListener(type, () => this.retry(), { passive: true });
  }

  clip(name) {
    const clip = this.clips.get(name);
    if (!clip) throw new Error(`"${name}" is not in media/loops.json`);
    return clip;
  }

  /** The browser refused to play video: use the WebP copies until a tap lets video through. */
  block = () => {
    if (this.blocked) return;
    this.blocked = true;
    for (const clip of this.clips.values()) clip.unload();
    this.changed();
  };

  retry() {
    if (!this.blocked || this.paused || this.retried >= 3) return;
    this.retried = (this.retried ?? 0) + 1;
    const test = document.createElement('video');
    test.muted = true;
    test.playsInline = true;
    test.src = FOLDER + [...this.clips.values()].find((clip) => !clip.isPhoto).name + '.mp4';
    test.play().then(() => {
      this.blocked = false;
      for (const clip of this.clips.values()) clip.unload();
      this.changed();
    }, () => {}).finally(() => test.removeAttribute('src'));
  }

  setPaused(paused) {
    this.paused = paused;
    this.settle(false);
    this.changed();
  }

  /**
   * @param height the height in CSS pixels the whole picture would be drawn at
   * @param area   how much of the screen it covers, to choose between clips when there are many
   */
  want(clip, height, area) {
    const before = this.wanted.get(clip);
    this.wanted.set(clip, {
      height: Math.max(height, before?.height ?? 0),
      area: area + (before?.area ?? 0),
    });
  }

  /** Call after drawing. `fresh` means the layers have just said what they want. */
  settle(fresh = true) {
    if (fresh) {
      this.current = this.wanted;
      this.wanted = new Map();
    }
    const wanted = [...(this.current ?? [])].sort((a, b) => b[1].area - a[1].area);
    let playing = 0;
    for (const [clip, { height }] of wanted) {
      // Phones are judged less strictly: their pixels are small and their data is not free.
      const density = Math.min(devicePixelRatio, innerWidth < 700 || innerHeight < 500 ? 1.25 : 2);
      const large = height * density > clip.height * 1.3 && !navigator.connection?.saveData;
      clip.loadStill(large);
      if (clip.isPhoto) continue;
      if (playing < MOST_AT_ONCE && !this.paused && !document.hidden) {
        playing++;
        clip.play(large);
      } else {
        clip.pause();
      }
    }
    for (const clip of this.clips.values()) if (!this.current?.has(clip)) clip.unload();
  }
}
