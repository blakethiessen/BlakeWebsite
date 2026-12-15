/** Reads the nested <section>s of the page into a tree. Nesting in the HTML is the layers on screen. */
const own = (element, selector) => element.querySelector(`:scope > ${selector}`);
const sections = (element) => [...element.children].filter((child) => child.tagName === 'SECTION');

function readSection(element, parent, byId) {
  const source = element.dataset.sameAs ? document.getElementById(element.dataset.sameAs) : element;
  const { prints, media } = source.dataset;
  const heading = [...source.children].find((child) => /^H[2-6]$/.test(child.tagName));
  const node = {
    id: element.id,
    parent,
    title: heading.textContent.trim(),
    note: own(source, '.note')?.innerHTML ?? '',
    body: own(source, '.body'),
    media,
    prints: prints?.split(',').map((set) => set.trim().split(/\s+/)),
  };
  node.kids = sections(source).map((child) => readSection(child, node, byId));
  byId.set(node.id, node);
  return node;
}

export function readTree(main) {
  const byId = new Map();
  const hello = own(main, 'header');
  const home = { id: '', parent: null, title: own(hello, 'h1').textContent.trim() };
  home.kids = sections(main).map((child) => readSection(child, home, byId));
  byId.set(hello.id, {
    id: hello.id, parent: home, title: 'Hello', isCard: true, kids: [], body: own(hello, '.body'), media: hello.dataset.photo,
  });
  return { home, byId };
}

/** The way from home to a node, not including home. */
export function pathTo(node) {
  const path = [];
  for (let at = node; at?.parent; at = at.parent) path.unshift(at);
  return path;
}
