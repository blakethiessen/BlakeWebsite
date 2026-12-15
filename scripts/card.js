/** The nameplate opened up: a card with a few words about Blake. */
const OPEN = { duration: 420, easing: 'cubic-bezier(.2, .9, .25, 1)' };
const CLOSE = { duration: 240, easing: 'ease-in' };

export class Card {
  isOpen = false;

  constructor(stage) {
    this.stage = stage;
    this.el = document.createElement('div');
    this.el.className = 'card-holder';
    this.el.hidden = true;
    this.el.addEventListener('click', (event) => {
      if (event.target === this.el) stage.router.back();
    });
    stage.el.append(this.el);
  }

  build(node) {
    const { library, tree, router } = this.stage;
    const clip = library.clip(node.media);
    this.el.innerHTML = `
      <div class="card" role="dialog" aria-modal="true" aria-labelledby="card-title" tabindex="-1">
        <img alt="Blake grinning at the camera while people swing dance behind him">
        <div class="card-text">
          <h1 id="card-title"></h1>
          <div class="flow"></div>
          <button type="button" class="button">Close</button>
        </div>
      </div>`;
    const photo = this.el.querySelector('img');
    photo.src = clip.url('-large.jpg');
    photo.style.objectPosition = clip.focus.map((v) => `${v * 100}%`).join(' ');
    this.el.querySelector('h1').textContent = tree.home.title;
    this.el.querySelector('.flow').append(...node.body.cloneNode(true).childNodes);
    this.el.querySelector('button').addEventListener('click', () => router.back());
    this.card = this.el.firstElementChild;
  }

  /** The transform that squeezes the card into the nameplate's size and place. */
  asPlate() {
    const plate = this.stage.home.plate.getBoundingClientRect();
    const card = this.card.getBoundingClientRect();
    const x = plate.left + plate.width / 2 - card.left - card.width / 2;
    const y = plate.top + plate.height / 2 - card.top - card.height / 2;
    return `translate(${x}px, ${y}px) scale(${plate.width / card.width}, ${plate.height / card.height})`;
  }

  open(node) {
    this.isOpen = true;
    if (!this.card) this.build(node);
    this.el.hidden = false;
    if (!this.stage.still) {
      this.card.animate([{ transform: this.asPlate() }, { transform: 'none' }], OPEN);
      for (const part of this.card.children) {
        part.animate([{ opacity: 0 }, { opacity: 0, offset: 0.35 }, { opacity: 1 }], OPEN.duration);
      }
    }
    this.card.focus({ preventScroll: true });
  }

  async close() {
    this.isOpen = false;
    if (!this.stage.still) {
      await this.card.animate([{ transform: 'none' }, { transform: this.asPlate() }], CLOSE).finished;
    }
    if (this.isOpen) return; // opened again while it was closing
    this.el.hidden = true;
    if (this.stage.current === this.stage.home) this.stage.focusNext = this.stage.home.name;
    this.stage.wake();
  }
}
