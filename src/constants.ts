// Sync server base URL. Configurable at build time via the
// VITE_SYNC_SERVER_URL env var (e.g. in a .env file or on the build command);
// Vite bakes it into the bundle, so changing it requires a rebuild.
// Examples: http://localhost:8080 (local dev),
// https://now-tuned-sync-server.onrender.com (Render).
export const SYNC_SERVER_URL = (
  import.meta.env.VITE_SYNC_SERVER_URL ??
  "https://now-tuned-sync-server.rohitpatil.net"
).replace(/\/+$/, "");

// Key under which the sync server write token is kept in chrome.storage.local.
// Set it from the popup; never hardcode the token in source.
export const SYNC_TOKEN_STORAGE_KEY = "syncWriteToken";

export const apiEndpoints = {
  UPDATE_MEDIA_SESSION: SYNC_SERVER_URL + "/music-state",
  DELETE_MEDIA_SESSION: SYNC_SERVER_URL + "/music-state/delete",
};
