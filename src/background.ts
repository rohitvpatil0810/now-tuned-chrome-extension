import axios from "axios";
import {
  normalizeSyncServerUrl,
  PRIVATE_SESSION_STORAGE_KEY,
  SYNC_SERVER_URL,
  SYNC_SERVER_URL_STORAGE_KEY,
  SYNC_TOKEN_STORAGE_KEY,
} from "./constants";

// Set synchronously the moment private mode is enabled (before the async
// delete of the current server state) so no interval tick can POST in
// between; cleared when private mode is disabled.
let privateSessionBlocking = false;

// Serializes every write to the sync server (state POSTs and DELETEs)
// through one promise chain, in the order they were queued. The flag above
// stops new ticks from posting once private mode is on, but it cannot stop
// a POST that is already in flight: without ordering, that POST could land
// on the server after the private-mode DELETE and resurrect the state that
// was just deleted. Queuing the DELETE behind the in-flight POST makes the
// server always apply them in POST-then-DELETE order.
let serverWriteQueue: Promise<void> = Promise.resolve();

const enqueueServerWrite = <T>(operation: () => Promise<T>): Promise<T> => {
  const run = serverWriteQueue.then(operation);
  // Keep the chain alive even when an operation fails.
  serverWriteQueue = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
};

// Runtime sync settings, set from the popup and kept in chrome.storage.local:
// - token: the server only accepts writes carrying
//   "Authorization: Bearer <token>", never hardcode it here.
// - serverUrl: overrides the build-time SYNC_SERVER_URL default, so the
//   server can be repointed (e.g. to http://localhost:8080) with no rebuild.
// - privateSession: when true, nothing is posted to the sync server.
const getSyncConfig = async (): Promise<{
  serverUrl: string;
  token?: string;
  privateSession: boolean;
}> => {
  const stored = await chrome.storage.local.get([
    SYNC_TOKEN_STORAGE_KEY,
    SYNC_SERVER_URL_STORAGE_KEY,
    PRIVATE_SESSION_STORAGE_KEY,
  ]);
  const token = stored[SYNC_TOKEN_STORAGE_KEY] as string | undefined;
  const storedUrl = stored[SYNC_SERVER_URL_STORAGE_KEY] as
    | string
    | undefined;
  const serverUrl = storedUrl
    ? normalizeSyncServerUrl(storedUrl) || SYNC_SERVER_URL
    : SYNC_SERVER_URL;
  const privateSession =
    privateSessionBlocking ||
    (stored[PRIVATE_SESSION_STORAGE_KEY] as boolean | undefined) === true;
  return { serverUrl, token, privateSession };
};

console.log("I am a background worker... clientId: ", chrome.runtime.id);

type ClientInfo = {
  clientId: string;
  clientType: string;
  deviceID: string;
  tabId?: number;
};

type TabMusicState = {
  metadata: {
    title: string;
    artist: string;
    album: string;
    artwork: readonly MediaImage[];
  };
  playbackState: MediaSessionPlaybackState;
} | null;

const YOUTUBE_MUSIC_URL = "music.youtube.com";

const areTabMusicStatesEqual = (
  a: TabMusicState,
  b: TabMusicState
): boolean => {
  if (a === b) return true;
  if (!a || !b) return false;

  return (
    a.playbackState === b.playbackState &&
    a.metadata.title === b.metadata.title &&
    a.metadata.artist === b.metadata.artist &&
    a.metadata.album === b.metadata.album &&
    JSON.stringify(a.metadata.artwork) === JSON.stringify(b.metadata.artwork)
  );
};

class PartitionedTabsQueue {
  tabsPlayingMusic: Map<number, TabMusicState>;
  tabsNotPlayingMusic: Map<number, TabMusicState>;
  constructor() {
    this.tabsPlayingMusic = new Map();
    this.tabsNotPlayingMusic = new Map();
  }

  updateTabState(tabId: number, tabMusicState: TabMusicState) {
    if (tabMusicState) {
      if (tabMusicState.playbackState === "playing") {
        if (this.tabsNotPlayingMusic.has(tabId)) {
          this.tabsNotPlayingMusic.delete(tabId);
        }
        this.tabsPlayingMusic.set(tabId, tabMusicState);
      } else {
        if (this.tabsPlayingMusic.has(tabId)) {
          this.tabsPlayingMusic.delete(tabId);
        }
        this.tabsNotPlayingMusic.set(tabId, tabMusicState);
      }
    }
  }

  removeTabState(tabId: number) {
    this.tabsPlayingMusic.delete(tabId);
    this.tabsNotPlayingMusic.delete(tabId);
  }

  // returns the TabMusicState of the highest priority tab and tabId
  getWinnerTabState(): { tabId: number; state: TabMusicState } | null {
    const playingTabIterator = this.tabsPlayingMusic.entries();
    const notPlayingTabIterator = this.tabsNotPlayingMusic.entries();

    if (this.tabsPlayingMusic.size > 0) {
      const entry = playingTabIterator.next()?.value;
      return entry ? { tabId: entry[0], state: entry[1] } : null;
    }

    if (this.tabsNotPlayingMusic.size > 0) {
      const entry = notPlayingTabIterator.next()?.value;
      return entry ? { tabId: entry[0], state: entry[1] } : null;
    }

    return null;
  }
}

const partitionedTabsQueue = new PartitionedTabsQueue();

// Also inject content script into already opened YT Music tabs
chrome.tabs.query({}, (tabs) => {
  tabs.forEach((tab) => {
    if (tab.url?.includes(YOUTUBE_MUSIC_URL) && tab.id) {
      console.log("Found existing YT Music tab: ", tab.id);
      console.log("Injecting content script");
      chrome.scripting.executeScript({
        target: { tabId: tab.id },
        files: ["content.js"],
      });
    }
  });
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (
    tab.url?.includes(YOUTUBE_MUSIC_URL) &&
    changeInfo.status === "complete"
  ) {
    console.log("Found YT Music tab: ", tabId);
    console.log("Injecting content script");
    chrome.scripting.executeScript({
      target: { tabId },
      files: ["content.js"],
    });
  }
});

chrome.tabs.onRemoved.addListener(async (tabId) => {
  console.log("Tab removed:", tabId);
  partitionedTabsQueue.removeTabState(tabId);

  // Send delete request to sync server
  const clientId = `${chrome.runtime.id}-tab-${tabId}`;
  try {
    const { serverUrl, token, privateSession } = await getSyncConfig();
    if (privateSession) return;
    if (!token) {
      console.error(
        "No sync token configured. Open the Now Tuned popup and save one."
      );
      return;
    }
    const response = await enqueueServerWrite(() =>
      axios.delete(`${serverUrl}/music-state/delete?clientId=${clientId}`, {
        headers: { Authorization: `Bearer ${token}` },
      }),
    );
    console.log(
      "Deleted media session from sync server for closed tab:",
      response.data,
    );
  } catch (error) {
    console.error("Error deleting media session from sync server:", error);
  }
});

let mediaSession: TabMusicState = null;

// What the popup shows instead of a generic status: the outcome of the last
// attempt to sync the winner state to the sync server.
type SyncStatus =
  | "idle"
  | "syncing"
  | "synced"
  | "failed"
  | "not-configured"
  | "private";
let syncStatus: SyncStatus = "idle";
// What the popup displays. Kept separate from mediaSession (the dedupe/retry
// base restored on sync failure) so a failed sync doesn't flicker the song.
let displayMediaSession: TabMusicState = null;

const broadcastSongUpdate = () => {
  chrome.runtime.sendMessage({
    type: "SONG_UPDATE",
    payload: { state: displayMediaSession, syncStatus },
  });
};

// Enabling private mode: block further posts immediately, then delete the
// current winner's state from the sync server before completing, so the
// server is left with nothing for this client.
const enablePrivateSession = async () => {
  privateSessionBlocking = true;
  await chrome.storage.local.set({ [PRIVATE_SESSION_STORAGE_KEY]: true });
  syncStatus = "private";
  try {
    const winner = partitionedTabsQueue.getWinnerTabState();
    if (winner) {
      const { serverUrl, token } = await getSyncConfig();
      if (token) {
        const clientId = `${chrome.runtime.id}-tab-${winner.tabId}`;
        // Queued behind any in-flight POST (see enqueueServerWrite), and
        // re-checked at execution time: if private mode was turned back off
        // while this delete waited in the queue, the state should stay.
        const response = await enqueueServerWrite(async () => {
          if (!privateSessionBlocking) return null;
          return axios.delete(
            `${serverUrl}/music-state/delete?clientId=${clientId}`,
            { headers: { Authorization: `Bearer ${token}` } },
          );
        });
        if (response) {
          console.log(
            "Private session enabled: deleted current state from sync server",
          );
        }
      } else {
        console.error(
          "Private session enabled, but no sync token configured: nothing deleted from sync server"
        );
      }
    }
  } catch (error) {
    console.error(
      "Private session enabled, but deleting current state from sync server failed:",
      error,
    );
  }
  syncStatus = "private";
  broadcastSongUpdate();
};

// Disabling private mode: clear the dedupe base so the next tick re-posts
// the current winner to the sync server.
const disablePrivateSession = async () => {
  privateSessionBlocking = false;
  await chrome.storage.local.remove(PRIVATE_SESSION_STORAGE_KEY);
  mediaSession = null;
  syncStatus = "idle";
  broadcastSongUpdate();
};

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === "TAB_SONG_STATE_UPDATE" && sender.tab?.id) {
    const tabMusicState = message.payload;
    console.log("Tab song state updated:", tabMusicState);
    partitionedTabsQueue.updateTabState(sender.tab?.id, tabMusicState);
  }

  if (message.type === "ENABLE_PRIVATE_SESSION") {
    enablePrivateSession().then(() => sendResponse({ ok: true }));
  }

  if (message.type === "DISABLE_PRIVATE_SESSION") {
    disablePrivateSession().then(() => sendResponse({ ok: true }));
  }

  if (message.type === "GET_SONG") {
    sendResponse({ state: displayMediaSession, syncStatus });
  }

  return true; // Keep the message channel open for async sendResponse
});

// Periodically check for the current winning tab and send its state to popup and sync server
const sendSongState = async () => {
  const currentTabMusicState = partitionedTabsQueue.getWinnerTabState();
  if (!currentTabMusicState) {
    if (mediaSession !== null) {
      console.log("No tabs playing music. Clearing media session.");
      return;
    }
  }

  const tabId = currentTabMusicState ? currentTabMusicState.tabId : undefined;
  const winnerTabState = currentTabMusicState
    ? currentTabMusicState.state
    : null;

  if (!areTabMusicStatesEqual(winnerTabState, mediaSession)) {
    console.log("Sending song state:", currentTabMusicState);
    const previousMediaSession = mediaSession;
    mediaSession = winnerTabState;
    displayMediaSession = winnerTabState;

    const { serverUrl, token, privateSession } = await getSyncConfig();
    if (privateSession) {
      // Private listening session: show the song locally, sync nothing.
      // mediaSession already holds the winner as the dedupe base.
      syncStatus = "private";
      broadcastSongUpdate();
      return;
    }
    if (!token) {
      console.error(
        "No sync token configured. Open the Now Tuned popup and save one."
      );
      // Retry on the next tick once a token is saved in the popup.
      syncStatus = "not-configured";
      mediaSession = previousMediaSession;
      broadcastSongUpdate();
      return;
    }
    const headers = { Authorization: `Bearer ${token}` };

    syncStatus = "syncing";
    broadcastSongUpdate();

    console.log("Posting to sync server...");
    console.log("Media Session:", mediaSession);
    // send mediaSession to sync server
    const client: ClientInfo = {
      clientId: `${chrome.runtime.id}-tab-${tabId}`,
      clientType: "chrome-extension",
      deviceID: self.navigator.userAgent,
      tabId: tabId,
    };
    try {
      const response = await enqueueServerWrite(() =>
        axios.post(
          `${serverUrl}/music-state`,
          {
            client,
            ...mediaSession,
          },
          { headers },
        ),
      );
      console.log("Sync server response:", response.data);
      // Private mode may have been enabled while this POST was queued or in
      // flight. Its DELETE is queued behind this POST and will clean the
      // server state; do not let this completion overwrite the status.
      syncStatus = privateSessionBlocking ? "private" : "synced";
      broadcastSongUpdate();
    } catch (error) {
      // Retry on the next tick (e.g. after fixing the popup sync settings).
      syncStatus = privateSessionBlocking ? "private" : "failed";
      mediaSession = previousMediaSession;
      broadcastSongUpdate();
      console.error("Error posting media session to sync server:", error);
    }
  }
};

setInterval(sendSongState, 1000);
