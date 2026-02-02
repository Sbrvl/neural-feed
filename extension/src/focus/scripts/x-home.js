// Marks the X home timeline on <html>, so the hide CSS can scope the For you tab to it: CSS
// cannot see the URL, and every X page has a tab list. Runs in the isolated world; reads only
// location.pathname and changes nothing else.
(() => {
  const mark = () => {
    document.documentElement.toggleAttribute('data-nf-x-home', location.pathname === '/home');
  };
  mark();
  addEventListener('popstate', mark);
  // X moves between pages with pushState, which the Navigation API reports to every world.
  globalThis.navigation?.addEventListener('currententrychange', mark);
})();
