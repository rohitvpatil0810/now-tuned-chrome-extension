// Sync server base URL (build-time default). Configurable at build time via
// the VITE_SYNC_SERVER_URL env var (e.g. in a .env file or on the build
// command); Vite bakes it into the bundle, so changing it requires a rebuild.
// Examples: http://localhost:8080 (local dev),
// https://now-tuned-sync-server.onrender.com (Render).
//
// At runtime the popup can override this (stored in chrome.storage.local
// under SYNC_SERVER_URL_STORAGE_KEY) with no rebuild; the stored value wins
// over this build-time default. See background.ts getSyncConfig.
export const normalizeSyncServerUrl = (url: string): string =>
  url.trim().replace(/\/+$/, "");

export const SYNC_SERVER_URL = normalizeSyncServerUrl(
  import.meta.env.VITE_SYNC_SERVER_URL ??
    "https://now-tuned-sync-server.rohitpatil.net"
);

// Storage keys for the runtime sync settings set from the popup.
// Never hardcode the token in source.
export const SYNC_TOKEN_STORAGE_KEY = "syncWriteToken";
export const SYNC_SERVER_URL_STORAGE_KEY = "syncServerUrl";
