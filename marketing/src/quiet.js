// Heavy one-off work waits for a moment when nobody is scrolling, but never longer than `limit`.
let moved = 0;
addEventListener('scroll', () => { moved = performance.now(); }, { passive: true });
export async function quiet(limit = 2500) {
  const start = performance.now();
  do await new Promise((next) => { setTimeout(next, performance.now() - moved < 160 ? 60 : 0); });
  while (performance.now() - moved < 160 && performance.now() - start < limit);
}
