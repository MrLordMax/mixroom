// Runs before the page's own code. Listeners run in the order they were added, so these go first.

// YouTube Music asks "Leave site?" whenever a page with music goes away, including MixRoom's own players.
// This stops the question from being asked.
window.addEventListener('beforeunload', (e) => e.stopImmediatePropagation(), true);

// YouTube Music takes keys such as the space bar as shortcuts, even while someone types in MixRoom.
// Keys pressed in MixRoom's panel stop here. Typing still works, and ui.js is told about each key directly.
for (const type of ['keydown', 'keypress', 'keyup']) {
  window.addEventListener(type, (e) => {
    if (e.target.id !== 'mixroom') return;
    e.stopImmediatePropagation();
    if (type === 'keydown') globalThis.MixRoomKey?.(e);
  }, true);
}
