# now-tuned (Chrome extension)

A Chrome extension (Manifest V3) that shares what you are listening to on
YouTube Music with your own sync server, so widgets and other devices can
show it:

- Sync server: https://github.com/rohitvpatil0810/now-tuned-sync-server
- Android app: https://github.com/rohitvpatil0810/now-tuned-app

In a local checkout the three projects sit side by side:

```text
now-tuned/
  now-tuned-sync-server/   Go sync server
  now-tuned/               this repo (Chrome extension)
  now-tuned-app/           Android app
```

## How it works

- A content script on `music.youtube.com` reads the page MediaSession
  (title, artist, album, artwork, playback state) whenever it changes.
- The background service worker keeps one state per playing tab and picks
  a winner the same way the server does: a playing tab wins over paused
  ones. It posts the winner to the sync server only when it changes, with
  `Authorization: Bearer <token>`, and deletes its server state when the
  winning tab closes.
- The popup shows the current song with a live sync status in the header:
  `Syncing…`, `Synced`, `Sync failed`, `Set sync token`, `Private session`,
  or `Offline`. A pulsing glow dot marks the syncing and live-synced
  states. The gear button opens settings (server URL, sync token,
  private session); the music display hides while settings are open and
  the popup widens.

## Private listening session

In popup settings, turn on **Private listening session** to stop syncing.
Enabling it first deletes the current state from the sync server, then
nothing is posted while it stays on. Turning it off resumes syncing the
current song on the next tick.

## Build locally

Requires Node.js 18 or newer.

```bash
npm install
cp .env.example .env   # set VITE_SYNC_SERVER_URL to your sync server
npm run build          # outputs the loadable extension to dist/
```

`VITE_SYNC_SERVER_URL` is baked in at build time, so changing it requires
a rebuild. Omit it to default to `http://localhost:8080` (a locally
running sync server). The popup settings can also override the URL and
token at runtime, with no rebuild.

Load it in Chrome:

1. Open `chrome://extensions` and enable **Developer mode**.
2. Choose **Load unpacked** and select the `dist/` folder.
3. Pin the extension, play something on YouTube Music, then open the
   popup, click the gear icon, set your sync server URL and token, and
   click **Save**.

Other scripts: `npm run dev` (popup UI only in a browser tab),
`npm run watch` (rebuild on file changes), `npm run lint`.

## Setup order

1. Run or deploy the sync server and note its URL and tokens
   (see its README for local and Render deployment).
2. Build and load this extension.
3. In the popup settings, enter the server URL and the Chrome token.
