# MixRoom for YouTube Music

Beat-matched mixes of any YouTube Music playlist, heard together in a shared room.
Works best in the Brave browser, with fewer ads interrupting the mix.

## Install

Everyone in the room needs the extension.

1. Download the ZIP from the [MixRoom page](https://mrlordmax.github.io/mixroom/) and unzip it.
2. Open `brave://extensions` (or `chrome://extensions`) and turn on **Developer mode**.
3. Click **Load unpacked** and choose the `MixRoom` folder.
4. Refresh any open YouTube Music tab.

MixRoom checks its download page for a newer version when YouTube Music opens, and shows a link if there is one.

## Mix

1. Open a playlist. Its songs appear in the MixRoom panel.
2. Press **Start**, or click a song.
3. Songs are scanned in the background for BPM, key, and where they really start and end.

**Auto** picks the best match for the current song and mixes as it ends.
**Manual** leaves it to you: click a song to choose it, press **Cue**, wait for "Ready", then drag the crossfader.
If you do nothing, a short fade runs just before the song ends. **Mix now** works in both modes.

To add a song that isn't in the playlist, find it in search or on your home feed.
Then drag it onto the panel, or hover over it and click **Play next**.
YouTube links dragged from another tab work too. Press **Mix now** to bring it in straight away.

**Your volume** and **Mute** only change what you hear, even if you are the host. The timer at the top shows how long the
room has been running, or how long you have been mixing on your own.

Songs are beat-matched when their tempos are within 8% (half and double time count). Otherwise you get a plain fade.

## Rooms

1. Enter your name, press **Create room** and share the code.
2. Friends enter their name, paste the code and press **Join**.

The room panel shows who is here, and everyone can change their name at any time.

Only the host controls the music. Guests can chat and request songs: drag any song onto the panel, or hover over it and
click **Request**. The host answers each request with **Play next**, **Add to list** or **Decline**.

There is no server to run: the host's browser is the server, and guests connect straight to it where they can. Only timing, song
details, names and chat are shared. Each person's browser plays the songs itself.

If the host leaves, the next person who joined becomes the host. The code stays the same and the playlist carries on.
This takes about 2 seconds when the host presses **Leave**, and longer if their browser or connection drops.

Good to know:

- PeerJS's free public service introduces the browsers to each other. If it is down, people can't create or join rooms.
- As with any direct connection, people in a room could find out each other's IP address. Share codes with people you trust.
- When a network blocks direct connections, as many offices do, messages go through a relay (Metered) instead. They are
  encrypted, and the music never goes through it. The relay has a free monthly allowance.

## Publish a new version

1. Raise `version` in `extension/manifest.json`.
2. Run `python tools/release.py`. It makes `docs/MixRoom.zip` and `docs/version.json`.
3. Commit and push. GitHub Pages serves the `docs` folder.

## Tests

Run `node --test` in this folder.

`extension/peerjs.min.js` is PeerJS 1.5.5 (MIT license, included).
