import { useEffect, useState } from "react";
import {
  normalizeSyncServerUrl,
  PRIVATE_SESSION_STORAGE_KEY,
  SYNC_SERVER_URL,
  SYNC_SERVER_URL_STORAGE_KEY,
  SYNC_TOKEN_STORAGE_KEY,
} from "../../constants";

const Popup = () => {
  const [SongDetails, setSongDetails] = useState<{
    metadata: {
      title: string;
      artist: string;
      album: string;
      artwork: readonly MediaImage[];
    };
    playbackState: MediaSessionPlaybackState;
  } | null>(null);
  const [syncToken, setSyncToken] = useState("");
  // Effective server URL: stored runtime value if set, else the build-time
  // default (SYNC_SERVER_URL). Clearing the field + saving removes the
  // stored override and falls back to the build-time default.
  const [syncServerUrl, setSyncServerUrl] = useState(SYNC_SERVER_URL);
  const [settingsSaved, setSettingsSaved] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [syncStatus, setSyncStatus] = useState<string>("idle");
  const [privateSession, setPrivateSession] = useState(false);
  const [togglingPrivate, setTogglingPrivate] = useState(false);

  useEffect(() => {
    chrome.storage.local
      .get([
        SYNC_TOKEN_STORAGE_KEY,
        SYNC_SERVER_URL_STORAGE_KEY,
        PRIVATE_SESSION_STORAGE_KEY,
      ])
      .then((stored) => {
        const token = stored[SYNC_TOKEN_STORAGE_KEY] as string | undefined;
        if (token) setSyncToken(token);
        const url = stored[SYNC_SERVER_URL_STORAGE_KEY] as
          | string
          | undefined;
        if (url) setSyncServerUrl(url);
        if (stored[PRIVATE_SESSION_STORAGE_KEY] === true) {
          setPrivateSession(true);
        }
      })
      .catch(() => undefined);
  }, []);

  const saveSyncSettings = async () => {
    const token = syncToken.trim();
    const url = normalizeSyncServerUrl(syncServerUrl);
    const values: Record<string, string> = {};
    const removals: string[] = [];
    if (token) values[SYNC_TOKEN_STORAGE_KEY] = token;
    else removals.push(SYNC_TOKEN_STORAGE_KEY);
    if (url) values[SYNC_SERVER_URL_STORAGE_KEY] = url;
    else removals.push(SYNC_SERVER_URL_STORAGE_KEY);
    if (Object.keys(values).length > 0) {
      await chrome.storage.local.set(values);
    }
    if (removals.length > 0) {
      await chrome.storage.local.remove(removals);
    }
    setSyncServerUrl(url || SYNC_SERVER_URL);
    setSettingsSaved(true);
  };

  // Applies immediately (not via Save): enabling asks the background worker
  // to delete the current state from the sync server first; while enabling
  // is in flight the toggle is disabled so no post can slip through.
  const togglePrivateSession = async (enable: boolean) => {
    setPrivateSession(enable);
    setSettingsSaved(false);
    setTogglingPrivate(true);
    try {
      await chrome.runtime.sendMessage({
        type: enable ? "ENABLE_PRIVATE_SESSION" : "DISABLE_PRIVATE_SESSION",
      });
    } catch {
      // Background worker unreachable; the persisted setting is reconciled
      // on the next popup open from storage.
    } finally {
      setTogglingPrivate(false);
    }
  };

  useEffect(() => {
    chrome.runtime.sendMessage({ type: "GET_SONG" }, (response) => {
      if (response) {
        console.log(response);
        setSongDetails(response.state);
        setSyncStatus(response.syncStatus ?? "idle");
      }
    });

    chrome.runtime.onMessage.addListener((message) => {
      if (message.type === "SONG_UPDATE") {
        console.log("Song updated:", message.payload);
        setSongDetails(message.payload.state);
        setSyncStatus(message.payload.syncStatus ?? "idle");
      }
    });
  }, []);

  // Header reflects the sync state reported by the background worker;
  // sync problems take precedence over the playing/paused label.
  const syncStatusHeader =
    syncStatus === "private"
      ? { text: "🔒 Private session", className: "text-orange-web" }
      : syncStatus === "syncing"
      ? { text: "🔄 Syncing…", className: "text-orange-web" }
      : syncStatus === "failed"
        ? { text: "⚠️ Sync failed", className: "text-orange-web" }
        : syncStatus === "not-configured"
          ? { text: "🔒 Set sync token", className: "text-orange-web" }
          : SongDetails?.playbackState === "paused"
            ? { text: "💤 Offline", className: "text-gray-300" }
            : { text: "Synced", className: "text-light-green" };

  return (
    <div className={showSettings ? "relative w-96" : "relative"}>
      {!showSettings && (SongDetails ? (
    <div className="bg-charcoal-black text-white font-lexend-deca h-full w-full">
      <div className="bg-light-green bg-opacity-5 p-2 border-1s border-light-green rounded-md">
        <p
          className={`font-semibold py-2 text-xs ${syncStatusHeader.className}`}
        >
          {(syncStatus === "syncing" ||
            (syncStatus === "synced" &&
              SongDetails.playbackState !== "paused")) && (
            <span className="sync-dot" />
          )}
          {syncStatusHeader.text}
        </p>
        <div className="h-48 w-48 rounded-md overflow-clip">
          <img
            className={
              SongDetails.playbackState === "paused" ? "grayscale" : ""
            }
            src={
              SongDetails.metadata.artwork[
                SongDetails.metadata.artwork.length - 1
              ].src
            }
            alt="Album Art"
          />
        </div>
        <div className="flex w-full">
          <img
            className={`h-14 w-14 mt-4 ${
              SongDetails.playbackState === "playing" ? "" : "grayscale"
            }`}
            src={
              SongDetails.playbackState === "playing"
                ? "/headphones.gif"
                : "/still-headphones.png"
            }
            alt="headphones animation"
          />
          <div className="ml-2 w-32">
            <h1
              className={`${
                SongDetails.playbackState === "playing" ? "" : "grayscale"
              } text-base py-2 font-bold`}
            >
              {SongDetails.metadata.title}
            </h1>
            <p className="text-xs pb-1 text-gray-300">
              {SongDetails.metadata.artist}
            </p>
            <p className="text-xs pb-1 text-gray-300">
              {SongDetails.metadata.album}
            </p>
          </div>
        </div>
      </div>
    </div>
  ) : (
    <div className="bg-charcoal-black text-white font-lexend-deca h-max w-48 py-4">
      <img
        className="h-32 w-32 mx-auto grayscale"
        src="/offline-now-tuned.png"
        alt="Offline Now Tuned"
      />
      <p className="font-semibold py-2 text-lg text-gray-300 w-full text-center">
        💤 Now Tuned - is Offline
      </p>
    </div>
      ))}
      <button
        type="button"
        onClick={() => setShowSettings((v) => !v)}
        aria-label="Sync settings"
        title="Sync settings"
        className="absolute top-1 right-1 z-10 rounded-full bg-black bg-opacity-30 p-1 text-gray-300 hover:text-white"
      >
        <svg
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <circle cx="12" cy="12" r="3" />
          <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z" />
        </svg>
      </button>
      {showSettings && (
      <div className="bg-charcoal-black text-white font-lexend-deca w-full pt-8 pb-2 px-2">
        <label
          htmlFor="sync-server-url"
          className="block text-xs pb-1 text-gray-300"
        >
          Sync server URL
        </label>
        <input
          id="sync-server-url"
          type="text"
          value={syncServerUrl}
          onChange={(e) => {
            setSyncServerUrl(e.target.value);
            setSettingsSaved(false);
          }}
          placeholder={SYNC_SERVER_URL}
          className="w-full rounded bg-white bg-opacity-10 px-2 py-1 text-xs text-white placeholder-gray-400 outline-none"
        />
        <p className="pt-1 text-[10px] text-gray-400">
          Clear + Save to use the build-time default.
        </p>
        <label
          htmlFor="sync-token"
          className="block pt-2 pb-1 text-xs text-gray-300"
        >
          Sync token (required to send to sync server)
        </label>
        <div className="flex gap-1">
          <input
            id="sync-token"
            type="password"
            value={syncToken}
            onChange={(e) => {
              setSyncToken(e.target.value);
              setSettingsSaved(false);
            }}
            placeholder="Paste sync token"
            className="flex-1 min-w-0 rounded bg-white bg-opacity-10 px-2 py-1 text-xs text-white placeholder-gray-400 outline-none"
          />
          <button
            type="button"
            onClick={saveSyncSettings}
            className="rounded bg-light-green px-2 py-1 text-xs font-semibold text-black"
          >
            Save
          </button>
        </div>
        {settingsSaved && (
          <p className="pt-1 text-xs text-green-400">Saved</p>
        )}
        <label className="flex items-center gap-2 pt-3 pb-1 text-xs text-gray-300">
          <input
            type="checkbox"
            checked={privateSession}
            disabled={togglingPrivate}
            onChange={(e) => togglePrivateSession(e.target.checked)}
            className="h-4 w-4 accent-[#ACF39D]"
          />
          Private listening session
        </label>
        <p className="text-[10px] text-gray-400">
          {togglingPrivate
            ? "Deleting current state from sync server…"
            : "When on, nothing is synced. Turning this on deletes the current state from the sync server."}
        </p>
      </div>
      )}
    </div>
  );
};

export default Popup;
