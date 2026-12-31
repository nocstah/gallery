// Local Omarchy layer: albums pinned to the sidebar, as the Mac's Photos pins what you visit most at the top of its
// sidebar. Pinned from an album's menus (its card's right-click and ⋮, the album page's ⋮, its row in the sidebar's
// tree) and shown in the order pinned, in a Pinned group above Library (components/sidebar/pinned-albums). Kept per
// browser: a blocked or broken storage only means nothing stays pinned after a reload. An album that no longer
// exists (deleted, or no longer shared with me) simply leaves the list.
import { authManager } from '#lib/managers/auth-manager.svelte.ts';
import { eventManager } from '#lib/managers/event-manager.svelte.ts';
import { getAlbumInfo, isHttpError, type AlbumResponseDto } from '@immich/sdk';

const LEGACY_KEY = 'gallery.pinnedAlbums';
const KEY_PREFIX = 'gallery.pinnedAlbums.v2';

const storageKeyFor = (userId: string | undefined) => (userId ? `${KEY_PREFIX}.${userId}` : undefined);
const currentUserId = () => (authManager.authenticated && !authManager.isSharedLink ? authManager.user.id : undefined);

const clearLegacyPins = () => {
  try {
    localStorage.removeItem(LEGACY_KEY);
  } catch {
    // noop
  }
};

/** The pinned album ids in storage for the signed-in account, in the order pinned; anything unreadable counts as none. */
export const readPins = (userId: string | undefined = currentUserId()): string[] => {
  const key = storageKeyFor(userId);
  if (!key) {
    return [];
  }
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key) ?? '[]');
    if (!Array.isArray(value)) {
      return [];
    }
    const ids = value.filter((id): id is string => typeof id === 'string');
    return ids.filter((id, index) => ids.indexOf(id) === index);
  } catch {
    return [];
  }
};

const writePins = (userId: string | undefined, ids: string[]) => {
  const key = storageKeyFor(userId);
  if (!key) {
    return;
  }
  try {
    localStorage.setItem(key, JSON.stringify(ids));
  } catch {
    // storage blocked: the pins last as long as the page
  }
};

/** Gallery's answer for an album that is gone or no longer mine to see, as opposed to a network hiccup. */
const isGone = (error: unknown) => isHttpError(error) && [400, 403, 404].includes(error.status);

class PinnedAlbums {
  /** the pinned album ids, in the order pinned */
  ids = $state<string[]>([]);
  /** what Gallery said of each pinned album (its name and cover), once asked */
  albums = $state.raw<Record<string, AlbumResponseDto>>({});
  #userId: string | undefined;
  #epoch = 0;
  // the albums being asked for (not state: nothing shows it)
  #asking: string[] = [];

  constructor() {
    clearLegacyPins();
    this.#syncAccount(currentUserId());
    // another tab pinned or unpinned one for the same account
    globalThis.addEventListener?.('storage', (event: StorageEvent) => {
      const activeKey = storageKeyFor(this.#userId);
      if (activeKey && event.key === activeKey) {
        this.ids = readPins(this.#userId);
      }
    });
    eventManager.on({
      AuthLogout: () => this.reset(),
      AuthUserLoaded: (user) => this.#syncAccount(authManager.isSharedLink ? undefined : user.id),
    });
  }

  reset() {
    this.#epoch++;
    this.#userId = undefined;
    this.ids = [];
    this.albums = {};
    this.#asking = [];
    clearLegacyPins();
  }

  #syncAccount(userId: string | undefined) {
    if (userId === this.#userId) {
      return;
    }
    this.#epoch++;
    this.#userId = userId;
    this.albums = {};
    this.#asking = [];
    this.ids = readPins(userId);
  }

  #ensureAccount() {
    const userId = currentUserId();
    if (userId !== this.#userId) {
      this.#syncAccount(userId);
    }
    return userId;
  }

  has(albumId: string) {
    const userId = currentUserId();
    return !!userId && userId === this.#userId && this.ids.includes(albumId);
  }

  pin(albumId: string) {
    const userId = this.#ensureAccount();
    if (!userId) {
      return;
    }
    if (!this.ids.includes(albumId)) {
      this.ids = [...this.ids, albumId];
      writePins(userId, this.ids);
    }
  }

  unpin(albumId: string) {
    const userId = this.#ensureAccount();
    if (!userId) {
      return;
    }
    if (this.ids.includes(albumId)) {
      this.ids = this.ids.filter((id) => id !== albumId);
      writePins(userId, this.ids);
    }
  }

  toggle(albumId: string) {
    const userId = this.#ensureAccount();
    if (!userId) {
      return;
    }
    if (this.ids.includes(albumId)) {
      this.unpin(albumId);
    } else {
      this.pin(albumId);
    }
  }

  /** The pinned albums Gallery has named, in the order pinned. */
  get shown() {
    const userId = currentUserId();
    if (!userId || userId !== this.#userId) {
      return [];
    }
    return this.ids.flatMap((id) => (Object.hasOwn(this.albums, id) ? [this.albums[id]] : []));
  }

  /** What the page already knows of an album (an edit, a rename), kept while it is pinned. */
  remember(album: AlbumResponseDto) {
    if (!this.#ensureAccount()) {
      return;
    }
    if (this.ids.includes(album.id)) {
      this.albums = { ...this.albums, [album.id]: album };
    }
  }

  /** An album that is gone leaves the list. */
  forget(albumId: string) {
    if (!this.#ensureAccount()) {
      return;
    }
    this.unpin(albumId);
    if (Object.hasOwn(this.albums, albumId)) {
      const { [albumId]: _, ...rest } = this.albums;
      this.albums = rest;
    }
  }

  /** Asks Gallery for each pinned album not known yet; one that is gone is unpinned, one it cannot reach waits. */
  async load() {
    const userId = this.#ensureAccount();
    if (!userId) {
      return;
    }
    const epoch = this.#epoch;
    const missing = this.ids.filter((id) => !Object.hasOwn(this.albums, id) && !this.#asking.includes(id));
    await Promise.all(
      missing.map(async (id) => {
        this.#asking.push(id);
        try {
          const album = await getAlbumInfo({ id });
          if (epoch !== this.#epoch || this.#userId !== userId || currentUserId() !== userId) {
            return;
          }
          this.remember(album);
        } catch (error) {
          if (epoch !== this.#epoch || this.#userId !== userId || currentUserId() !== userId) {
            return;
          }
          if (isGone(error)) {
            this.forget(id);
          }
        } finally {
          if (epoch === this.#epoch) {
            this.#asking = this.#asking.filter((asked) => asked !== id);
          }
        }
      }),
    );
  }
}

export const pinnedAlbums = new PinnedAlbums();
