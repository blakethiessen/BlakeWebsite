/** Keeps the address and the screen in step, so links, the back button and the back gesture all work. */
export class Router {
  constructor(tree) {
    this.tree = tree;
    this.siteTitle = document.title;
  }

  start(stage) {
    this.stage = stage;
    addEventListener('popstate', (event) => this.show(this.nodeInAddress(), { instant: event.hasUAVisualTransition }));
    const node = this.nodeInAddress();
    if (node !== this.tree.home) this.show(node, { instant: true });
    return node;
  }

  nodeInAddress() {
    return this.tree.byId.get(location.hash.slice(1)) ?? this.tree.home;
  }

  address(node) {
    return node.id ? `#${node.id}` : location.pathname + location.search;
  }

  visit(node, tile) {
    history.pushState({ inside: true }, '', this.address(node));
    this.show(node, { tile });
  }

  back() {
    const node = this.nodeInAddress();
    if (!node.parent) return;
    if (history.state?.inside) {
      history.back();
    } else {
      // Arrived by a direct link: there is nothing of ours to go back to.
      history.replaceState(null, '', this.address(node.parent));
      this.show(node.parent);
    }
  }

  show(node, options) {
    document.title = node.id ? `${node.title} | ${this.siteTitle}` : this.siteTitle;
    this.stage.goTo(node, options);
  }
}
