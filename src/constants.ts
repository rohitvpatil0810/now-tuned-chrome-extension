// Sync server base URL (build-time default). This repo is distributed as
// source, so there is no built-in production instance: point it at your own
// deployed sync server via the VITE_SYNC_SERVER_URL env var (e.g. in a .env
// file or on the build command); Vite bakes it into the bundle, so changing
// it requires a rebuild. The fallback below is for a locally running server.
//
// At runtime the popup can override this (stored in chrome.storage.local
// under SYNC_SERVER_URL_STORAGE_KEY) with no rebuild; the stored value wins
// over this build-time default. See background.ts getSyncConfig.
export const normalizeSyncServerUrl = (url: string): string =>
  url.trim().replace(/\/+$/, "");

export const SYNC_SERVER_URL = normalizeSyncServerUrl(
  import.meta.env.VITE_SYNC_SERVER_URL ??
    "http://localhost:8080"
);

// Storage keys for the runtime sync settings set from the popup.
// Never hardcode the token in source.
export const SYNC_TOKEN_STORAGE_KEY = "syncWriteToken";
export const SYNC_SERVER_URL_STORAGE_KEY = "syncServerUrl";
export const PRIVATE_SESSION_STORAGE_KEY = "privateSession";
