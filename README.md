[![MixRoom for YouTube Music. Mix your playlist. Listen together.](docs/share.jpg)](https://mrlordmax.github.io/mixroom/)

# MixRoom for YouTube Music

Beat-matched mixes of any YouTube Music playlist, heard together in a shared room.
Works best in the Brave browser, with fewer ads interrupting the mix.

**[Download MixRoom](https://mrlordmax.github.io/mixroom/)** · [How to install](https://mrlordmax.github.io/mixroom/#install) ·
[How to update](https://mrlordmax.github.io/mixroom/#update)

## Install

Everyone in the room needs the extension.

1. Download the ZIP from the [MixRoom page](https://mrlordmax.github.io/mixroom/) and unzip it.
2. Open `brave://extensions` (or `chrome://extensions`) and turn on **Developer mode**.
3. Click **Load unpacked** and choose the `MixRoom` folder.
4. Refresh any open YouTube Music tab.

MixRoom checks its download page for a newer version when YouTube Music opens, and shows a link if there is one.

## Mix

1. Open a playlist. Its songs appear in the **Playlist** window, beside the MixRoom panel.
2. Press **Start**, or click a song.
3. Songs are scanned in the background for BPM, key, and where they really start and end.

**Auto** picks the best match for the current song and mixes as it ends.
**Manual** leaves it to you: click a song to choose it, press **Cue**, wait for "Ready", then drag the crossfader.
You can also drag a song from the playlist onto the panel, which loads it on the free deck straight away.
Changed your mind after pressing Cue? Choose another song in the same way, and MixRoom cues that one instead. Once you have started to fade
over, or close to the end of the song, it comes after that mix.

Once a song is cued, the row of small buttons lights up. The first one (**|◀**) starts it again on the next bar, and **−8** to **+8**
move it by that many beats. It stays on the beat of the song that is playing.
**Mix now** then does the crossfade for you, starting on the next bar.
If you do nothing, a short fade runs just before the song ends. **Mix now** works in both modes.

The two **records** are the songs on deck A and deck B. The one you hear turns, with a yellow ring around it. Its needle moves inwards
as the song plays, and the lights between the records show how loud each one is.

The **waveforms** show both songs against the same clock, deck A above and deck B below. The red line is now, yellow is the bass,
and the white marks are the beats. When the beats of both songs meet in the middle, they are in time. Once a song is cued you can
drag the picture to move it by whole beats. Scroll over the picture, or use the two magnifying glasses, to zoom: from 4 seconds across up
to both songs from start to end. The small picture under each song's name is always the whole song, so you can see its quiet and loud
parts. MixRoom reads these ahead of time by playing the song silently at 4x speed, so the parts coming up next appear within seconds
and a whole song takes about a quarter of its length.

To add a song that isn't in the playlist, find it in search or on your home feed.
Drag it onto the panel to play it next, or onto the playlist to add it there. Or hover over it and click **Play next**.
YouTube links dragged from another tab work too. Press **Mix now** to bring it in straight away.

The **Playlist** button at the bottom of the panel closes the playlist's window and opens it again. Songs that have been played are
dimmed in it. **Clear played** takes them off and leaves the rest, along with the song that is playing and the next one. Once every song
has been played, Auto starts choosing from the whole list again, unless you clear it.

**Move a window** by dragging its top edge, to anywhere in the tab. The playlist and the chat come along with the panel, until you drag
them to a place of their own. Double-click the top edge to put a window back. MixRoom remembers where you left them.

The volume at the top, and the speaker button beside it, only change what you hear, even if you are the host. The clock shows how
long the room has been running, or how long you have been mixing on your own.

**Style** sets how one song gives way to the next:

| Style | What it does |
| --- | --- |
| Smooth | An even crossfade |
| Rise | The old song thins out as it leaves |
| Bass swap | Both songs play together, with one bassline at a time |
| Filter | The old song sinks away, muffled, while the new one opens up |
| Echo out | The old song stops on the beat and echoes away |
| Loop roll | The old song repeats in shorter and shorter loops, then the new one drops |
| Vinyl stop | The old song slows to a stop like a record, then the new one drops |
| Quick cut | A straight switch on the beat |
| Surprise me | A different one each time |

MixRoom scans up to 60 songs ahead, and more as those are played, so playlists of thousands of songs work too.

Songs are beat-matched when their tempos are within 8% (half and double time count). Otherwise you get a plain fade.

## Rooms

1. Enter your name, press **Create room** and share the code.
2. Friends enter their name, paste the code and press **Join**.

The room panel shows who is here, and everyone can change their name at any time.

The host controls the music, and can press **Make manager** beside anyone's name in the chat panel to let them control it too.
Managers can add songs, change the playlist, mix, pause and answer requests. **Remove manager** takes that back.
Both the host and the manager need version 1.8.0 or newer. Managers see the waveforms too, from 1.10.0, and can clear played songs
from 1.12.0.

Everyone else has a small panel with the song that is playing and the next one. Press **Next** to open the list of songs to come.
They can chat and request songs: drag any song onto the panel, or hover over it and click **Request**.

**Requests** are at the top of the playlist's window, apart from the other songs, each with the name of the person who asked. The host or a
manager answers with **Play next**, **Add to list** or **Decline**, there or in the chat. The chat then shows everyone where each request
has got to: in the list, up next, playing, or played, with a tick. While the playlist is closed, a yellow number on its button counts the
requests that are waiting for an answer.

The host's browser runs the room, and a small room server passes the messages on. Only timing, song details, names and chat are
sent. Each person's browser plays the songs itself.

If the host leaves, the next person who joined becomes the host. The code stays the same and the playlist carries on.
If the person who created the room comes back, on the same browser, they become the host again by themselves. After a refresh
the code is already filled in, so they only need to press **Join**.
A change of host takes about 2 seconds when the host presses **Leave**, and longer if their browser or connection drops.

Good to know:

- The room server runs on Cloudflare's free plan. The connection to it is encrypted, and it keeps no chat, names or songs. Its code
  is in `server/`. As with any chat server, whoever runs it could in principle read what passes through.
- If the room server can't be reached, or someone has a version before 1.9.0, browsers connect to the host directly, after PeerJS's
  free public service has introduced them. People connected that way could find out each other's IP address.
- When a network blocks both, messages go through a relay (Metered), encrypted from browser to browser. It has a small free monthly
  allowance.
- Anyone with the code can join. Share codes with people you trust.

## Publish a new version

1. Raise `version` in `extension/manifest.json`.
2. Run `python tools/release.py`. It makes `docs/MixRoom.zip` and `docs/version.json`, and copies `look.js`, which the page uses too.
3. Commit and push. GitHub Pages serves the `docs` folder.

## Tests

Run `node --test` in this folder.

## The room server

In `server/`, run `npm install` once. Then `npx wrangler dev --port 8799` runs a copy on your computer, and `node check.js` checks it.
`npx wrangler deploy` puts it online. The extension's address for it is `SERVER` in `extension/cloud.js`.

`extension/peerjs.min.js` is PeerJS 1.5.5 (MIT license, included).
