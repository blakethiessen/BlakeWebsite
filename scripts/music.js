/** Plays the tracks. The music carries on while the visitor looks around. */
const clock = (seconds) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;

export class MusicPlayer {
  track = null;
  queue = [];
  lists = new Set();

  /** @param changed called when a track starts, pauses or ends */
  constructor(changed) {
    this.changed = changed;
    this.audio = new Audio();
    this.audio.preload = 'none';
    for (const type of ['play', 'pause']) this.audio.addEventListener(type, () => this.show());
    this.audio.addEventListener('timeupdate', () => this.showTime());
    this.audio.addEventListener('ended', () => this.next());
  }

  get isPlaying() {
    return !this.audio.paused;
  }

  /** Turns a plain list of links into a player. */
  attach(list) {
    const tracks = [...list.children].map((item) => {
      const link = item.querySelector('a');
      link.setAttribute('role', 'button');
      return { url: link.href, title: link.textContent, artist: item.querySelector('span').textContent, item, link };
    });

    const bar = document.createElement('div');
    bar.className = 'seek';
    bar.innerHTML = '<input type="range" min="0" max="1" step="0.001" aria-label="Position in the track"><span></span>';
    const [seek, time] = bar.children;
    list.after(bar);
    this.lists.add({ list, tracks, bar, seek, time });

    for (const track of tracks) {
      track.item.addEventListener('click', (event) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey) return;
        event.preventDefault();
        if (this.track?.url === track.url) this.toggle();
        else this.play(track, tracks);
      });
      track.link.addEventListener('keydown', (event) => {
        if (event.key !== ' ') return;
        event.preventDefault();
        track.link.click();
      });
    }
    seek.addEventListener('input', () => {
      if (this.audio.duration) this.audio.currentTime = seek.value * this.audio.duration;
    });
    this.show();
  }

  /** Forgets the lists on a page that is closing. The music itself plays on. */
  leave(page) {
    for (const entry of this.lists) if (page.contains(entry.list)) this.lists.delete(entry);
  }

  play(track, tracks) {
    this.track = track;
    this.queue = tracks;
    this.audio.src = track.url;
    this.audio.play().catch(() => this.show());
    if ('mediaSession' in navigator) {
      navigator.mediaSession.metadata = new MediaMetadata({ title: track.title, artist: track.artist });
      navigator.mediaSession.setActionHandler('nexttrack', tracks.length > 1 ? () => this.next() : null);
    }
    this.show();
  }

  next() {
    const track = this.queue[this.queue.indexOf(this.track) + 1];
    if (track) this.play(track, this.queue);
    else this.show();
  }

  toggle() {
    if (this.isPlaying) this.audio.pause();
    else this.audio.play().catch(() => {});
  }

  pause() {
    this.audio.pause();
  }

  show() {
    for (const { tracks, bar } of this.lists) {
      for (const { url, item, link } of tracks) {
        const chosen = this.track?.url === url;
        item.classList.toggle('chosen', chosen);
        item.classList.toggle('is-playing', chosen && this.isPlaying);
        link.setAttribute('aria-pressed', chosen && this.isPlaying);
      }
      bar.hidden = !tracks.some(({ url }) => url === this.track?.url);
    }
    this.showTime();
    this.changed();
  }

  showTime() {
    const { currentTime, duration } = this.audio;
    for (const { seek, time } of this.lists) {
      seek.value = duration ? currentTime / duration : 0;
      time.textContent = duration ? `${clock(currentTime)} / ${clock(duration)}` : '';
    }
  }
}
