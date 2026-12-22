chrome.action.onClicked.addListener(async (tab) => {
  try {
    await chrome.tabs.sendMessage(tab.id, 'toggle');
  } catch {
    // Not a YouTube Music tab, or it was open before the extension was installed.
    chrome.tabs.create({ url: 'https://music.youtube.com/' });
  }
});

// Looks up the newest version on MixRoom's download page. Answers { version, page } if it is newer than this one.
async function findUpdate() {
  const { version, homepage_url: page } = chrome.runtime.getManifest();
  if (!page) return null;
  const answer = await fetch(new URL('version.json', page), { cache: 'no-cache' });
  const latest = String((await answer.json()).version);
  if (!/^\d+(\.\d+){1,3}$/.test(latest)) return null;
  const [a, b] = [latest, version].map((v) => v.split('.').map(Number));
  for (let i = 0; i < 4; i++) {
    const gap = (a[i] ?? 0) - (b[i] ?? 0);
    if (gap) return gap > 0 ? { version: latest, page: new URL('#update', page).href } : null;
  }
  return null;
}

chrome.runtime.onMessage.addListener((m, sender, reply) => {
  if (m !== 'update?') return;
  findUpdate().catch(() => null).then(reply);
  return true; // the answer comes later
});
