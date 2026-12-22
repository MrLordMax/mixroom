// YouTube Music asks "Leave site?" whenever a page with music goes away, including MixRoom's own players.
// This runs before the page's code. Listeners run in the order they were added, so this one goes first
// and stops the question from being asked.
window.addEventListener('beforeunload', (e) => e.stopImmediatePropagation(), true);
