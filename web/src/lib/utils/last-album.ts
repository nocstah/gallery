// Local Omarchy layer: the album photos went into last, in this browser. The Add to album picker (L) puts it first so
// that Enter adds to it again; every add a person makes counts (the picker, a drop on the sidebar, the album page's
// own Add), not an upload's, and not a special album's (To do, Villa and QR have keys of their own).
import { authManager } from '#lib/managers/auth-manager.svelte.ts';

const LEGACY_KEY = 'gallery.lastAlbum';
const KEY_PREFIX = 'gallery.lastAlbum.v2';

const storageKey = () =>
  authManager.authenticated && !authManager.isSharedLink ? `${KEY_PREFIX}.${authManager.user.id}` : undefined;

const clearLegacy = () => {
  try {
    localStorage.removeItem(LEGACY_KEY);
  } catch {
    // noop
  }
};

export const rememberLastAlbum = (albumId: string) => {
  clearLegacy();
  const key = storageKey();
  if (!key) {
    return;
  }
  try {
    localStorage.setItem(key, albumId);
  } catch {
    // storage blocked: the picker keeps its own order
  }
};

export const lastAlbumId = (): string | undefined => {
  clearLegacy();
  const key = storageKey();
  if (!key) {
    return undefined;
  }
  try {
    return localStorage.getItem(key) ?? undefined;
  } catch {
    return undefined;
  }
};
