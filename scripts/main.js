import { listen } from './input.js';
import { Router } from './router.js';
import { Stage } from './stage.js';
import { readTree } from './tree.js';

const page = document.documentElement;

async function start() {
  const tree = readTree(document.getElementById('content'));
  const [clips] = await Promise.all([
    fetch('media/loops.json').then((reply) => reply.json()),
    document.fonts.load('100px "Rita Smith"'), // titles are measured before they are placed
  ]);
  page.classList.add('quadrants'); // a very slow connection may have fallen back to the plain page
  const stage = new Stage(document.getElementById('app'), tree, clips);
  const router = new Router(tree);
  stage.router = router;
  listen(stage);
  const arrivedAt = router.start(stage);
  if (arrivedAt === tree.home && !stage.still) stage.home.intro = 0;
  stage.wake();
  window.quadrantsReady = true;
  return stage;
}

export const ready = start().catch((error) => {
  // No WebGL, or something went wrong: show the plain page instead.
  page.classList.remove('quadrants');
  throw error;
});
