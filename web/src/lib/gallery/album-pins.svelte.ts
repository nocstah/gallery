// Local Omarchy layer: photos pinned to the top of an album.
// Stored in Gallery's built-in per-asset metadata (`asset_metadata` key `kioku-album-pins`,
// value `{ albums: { [albumId]: pinnedAtMs } }`), so pins persist on unmodified Gallery servers
// and sync natively to the Kioku Android app via AssetMetadataV1 / AssetMetadataDeleteV1.
// Reads go through Curator's indexed PK lookup (`GET /api/albums/{albumId}/pins`) when Curator
// is available, falling back to a once-per-session read of `POST /api/sync/stream` (`AssetMetadataV1`)
// and a user-scoped localStorage cache when Curator is absent (Vaults / family accounts).
import { authManager } from '#lib/managers/auth-manager.svelte.ts';
import { eventManager } from '#lib/managers/event-manager.svelte.ts';
import { undoManager } from '#lib/managers/undo-manager.svelte.ts';
import { curator, curatorIsMine } from '#lib/utils/curator.ts';
import { handleError } from '#lib/utils/handle-error.ts';
import { toastUndoable } from '#lib/utils/undoable.ts';
import {
  deleteBulkAssetMetadata,
  getAssetMetadata,
  getBaseUrl,
  updateBulkAssetMetadata,
  type AssetMetadataBulkUpsertItemDto,
} from '@immich/sdk';
import { t } from 'svelte-i18n';
import { get } from 'svelte/store';

export const ALBUM_PINS_METADATA_KEY = 'kioku-album-pins';
const LEGACY_STORAGE_KEY = 'kioku.albumAssetPins.v1';
const STORAGE_KEY_PREFIX = 'kioku.albumAssetPins.v2';
const AT_ONCE = 8;

type PinMap = Record<string, number>;
type AlbumPinStore = Record<string, PinMap>;

/** Extracts a clean `albumId -> pinnedAtMs` map from a Gallery asset_metadata value. */
export const parseAlbumPinsMetadata = (value: unknown): PinMap => {
  if (!value || typeof value !== 'object') {
    return {};
  }
  const albums = (value as { albums?: unknown }).albums;
  if (!albums || typeof albums !== 'object' || Array.isArray(albums)) {
    return {};
  }
  const out: PinMap = {};
  for (const [albumId, at] of Object.entries(albums as Record<string, unknown>)) {
    if (typeof at === 'number' && Number.isFinite(at) && at > 0) {
      out[albumId] = Math.trunc(at);
    }
  }
  return out;
};

/** Computes the next metadata value for an asset, or `null` when no albums remain pinned. */
export const nextAlbumPinsValue = (
  existing: Readonly<PinMap>,
  albumId: string,
  pinnedAt: number | null,
): { albums: PinMap } | null => {
  const next: PinMap = { ...existing };
  if (pinnedAt === null) {
    delete next[albumId];
  } else {
    next[albumId] = Math.trunc(pinnedAt);
  }
  return Object.keys(next).length > 0 ? { albums: next } : null;
};

/** Pinned asset IDs ordered newest-pinned first, tie-broken deterministically by ID. */
export const sortPinnedAssetIds = (pins: Readonly<PinMap> | undefined): string[] => {
  if (!pins) {
    return [];
  }
  return Object.entries(pins)
    .sort(([idA, atA], [idB, atB]) => atB - atA || idA.localeCompare(idB))
    .map(([id]) => id);
};

const storageKeyFor = (userId: string | undefined) => (userId ? `${STORAGE_KEY_PREFIX}.${userId}` : undefined);

const currentUserId = () => (authManager.authenticated && !authManager.isSharedLink ? authManager.user.id : undefined);

const readStorage = (userId: string | undefined): AlbumPinStore => {
  const key = storageKeyFor(userId);
  if (!key) {
    return {};
  }
  try {
    const raw = localStorage.getItem(key);
    if (!raw) {
      return {};
    }
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {};
    }
    const store: AlbumPinStore = {};
    for (const [albumId, map] of Object.entries(parsed as Record<string, unknown>)) {
      if (!map || typeof map !== 'object' || Array.isArray(map)) {
        continue;
      }
      const clean: PinMap = {};
      for (const [assetId, at] of Object.entries(map as Record<string, unknown>)) {
        if (typeof at === 'number' && Number.isFinite(at) && at > 0) {
          clean[assetId] = Math.trunc(at);
        }
      }
      if (Object.keys(clean).length > 0) {
        store[albumId] = clean;
      }
    }
    return store;
  } catch {
    return {};
  }
};

const writeStorage = (userId: string | undefined, store: AlbumPinStore) => {
  const key = storageKeyFor(userId);
  if (!key) {
    return;
  }
  try {
    localStorage.setItem(key, JSON.stringify(store));
  } catch {
    // storage blocked: pins still live on the server and in memory for this tab
  }
};

const clearLegacyStorage = () => {
  try {
    localStorage.removeItem(LEGACY_STORAGE_KEY);
  } catch {
    // noop
  }
};

/**
Reads existing `kioku-album-pins` values via `GET /api/assets/{id}/metadata` (HTTP 200 `[]` when absent),
avoiding `GET /api/assets/{id}/metadata/{key}` which Gallery answers with HTTP 400 when the key does not exist.
*/
const readExistingMetadata = async (assetIds: string[]): Promise<Map<string, PinMap>> => {
  // eslint-disable-next-line svelte/prefer-svelte-reactivity
  const result = new Map<string, PinMap>();
  for (let index = 0; index < assetIds.length; index += AT_ONCE) {
    const batch = assetIds.slice(index, index + AT_ONCE);
    const values = await Promise.all(
      batch.map(async (id) => {
        const entries = await getAssetMetadata({ id });
        const entry = entries.find((item) => item.key === ALBUM_PINS_METADATA_KEY);
        return entry ? parseAlbumPinsMetadata(entry.value) : {};
      }),
    );
    for (const [position, id] of batch.entries()) {
      result.set(id, values[position]);
    }
  }
  return result;
};

/**
Reads all `kioku-album-pins` entries for the signed-in user from Gallery's read-only sync stream
(without advancing or creating any session ack). Used only when Curator is unavailable (Vaults or
non-admin accounts).
*/
const loadFromSyncStream = async (): Promise<AlbumPinStore | undefined> => {
  const base = getBaseUrl() || '/api';
  const response = await fetch(`${base}/sync/stream`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ types: ['AssetMetadataV1'] }),
  });
  if (!response.ok) {
    return undefined;
  }
  const text = await response.text();
  const byAlbum: AlbumPinStore = {};
  for (const line of text.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) {
      continue;
    }
    try {
      const entry = JSON.parse(trimmed) as {
        type?: string;
        data?: { assetId?: string; key?: string; value?: unknown };
      };
      if (entry.type !== 'AssetMetadataV1' || entry.data?.key !== ALBUM_PINS_METADATA_KEY) {
        continue;
      }
      const assetId = entry.data.assetId;
      if (typeof assetId !== 'string' || !assetId) {
        continue;
      }
      const albums = parseAlbumPinsMetadata(entry.data.value);
      for (const [albumId, at] of Object.entries(albums)) {
        (byAlbum[albumId] ??= {})[assetId] = at;
      }
    } catch {
      // skip malformed NDJSON line
    }
  }
  return byAlbum;
};

export class AlbumPinsManager {
  /** Reactive map: `albumId -> (assetId -> pinnedAtMs)`. */
  byAlbum = $state<AlbumPinStore>({});
  #userId: string | undefined;
  #epoch = 0;
  // eslint-disable-next-line svelte/prefer-svelte-reactivity
  #inFlight = new Map<string, Promise<void>>();
  #streamLoadedFor: string | undefined;
  #streamPromise: Promise<AlbumPinStore | undefined> | undefined;
  // eslint-disable-next-line svelte/prefer-svelte-reactivity
  #versions = new Map<string, number>();
  // eslint-disable-next-line svelte/prefer-svelte-reactivity
  #queues = new Map<string, Promise<unknown>>();

  constructor() {
    clearLegacyStorage();
    this.#syncAccount(currentUserId());
    globalThis.addEventListener?.('storage', (event: StorageEvent) => {
      const activeKey = storageKeyFor(this.#userId);
      if (activeKey && event.key === activeKey) {
        this.byAlbum = readStorage(this.#userId);
      }
    });
    eventManager.on({
      AuthLogout: () => this.reset(),
      AuthUserLoaded: (user) => this.#syncAccount(user.id),
      AssetsDelete: (assetIds) => this.forgetAssetsEverywhere(assetIds),
      AlbumRemoveAssets: ({ albumIds, assetIds }) => {
        for (const albumId of albumIds) {
          this.forgetAssets(albumId, assetIds);
        }
      },
    });
  }

  reset() {
    this.#epoch++;
    this.#userId = undefined;
    this.byAlbum = {};
    this.#inFlight.clear();
    this.#streamLoadedFor = undefined;
    this.#streamPromise = undefined;
    this.#versions.clear();
    this.#queues.clear();
    clearLegacyStorage();
  }

  #syncAccount(userId: string | undefined) {
    if (userId === this.#userId) {
      return;
    }
    this.#epoch++;
    this.#userId = userId;
    this.#inFlight.clear();
    this.#streamLoadedFor = undefined;
    this.#streamPromise = undefined;
    this.#versions.clear();
    this.#queues.clear();
    this.byAlbum = readStorage(userId);
  }

  #ensureAccount() {
    const userId = currentUserId();
    if (userId !== this.#userId) {
      this.#syncAccount(userId);
    }
    return userId;
  }

  #bumpVersion(albumId: string): number {
    const next = (this.#versions.get(albumId) ?? 0) + 1;
    this.#versions.set(albumId, next);
    return next;
  }

  #enqueue<T>(albumId: string, work: () => Promise<T>): Promise<T> {
    const previous = this.#queues.get(albumId) ?? Promise.resolve();
    const run = previous.catch(() => undefined).then(work);
    const tail = run.then(() => undefined).catch(() => undefined);
    this.#queues.set(albumId, tail);
    void tail.finally(() => {
      if (this.#queues.get(albumId) === tail) {
        this.#queues.delete(albumId);
      }
    });
    return run;
  }

  has(albumId: string | null | undefined, assetId: string): boolean {
    if (!albumId) {
      return false;
    }
    const map = this.byAlbum[albumId];
    return !!map && Object.hasOwn(map, assetId);
  }

  areAllPinned(albumId: string, assetIds: string[]): boolean {
    if (assetIds.length === 0) {
      return false;
    }
    return assetIds.every((id) => this.has(albumId, id));
  }

  idsFor(albumId: string): string[] {
    return sortPinnedAssetIds(this.byAlbum[albumId]);
  }

  /** Loads pinned photos for an album from Curator (fast PK lookup) or sync-stream fallback. */
  async load(albumId: string): Promise<void> {
    const userId = this.#ensureAccount();
    if (!userId) {
      return;
    }
    const existing = this.#inFlight.get(albumId);
    if (existing) {
      return existing;
    }
    const epoch = this.#epoch;
    const task = this.#loadAlbum(albumId, userId, epoch).finally(() => {
      if (this.#inFlight.get(albumId) === task) {
        this.#inFlight.delete(albumId);
      }
    });
    this.#inFlight.set(albumId, task);
    return task;
  }

  async #loadAlbum(albumId: string, userId: string, epoch: number): Promise<void> {
    const startVersion = this.#versions.get(albumId) ?? 0;
    if (curatorIsMine()) {
      try {
        const { pins } = await curator.albumPins(albumId);
        if (epoch !== this.#epoch || (this.#versions.get(albumId) ?? 0) !== startVersion) {
          return;
        }
        this.#setAlbumPins(albumId, pins);
        return;
      } catch {
        // Curator unreachable: keep cached pins and fall through below only if needed
      }
    }
    if (epoch !== this.#epoch || this.#streamLoadedFor === userId) {
      return;
    }
    try {
      this.#streamPromise ??= loadFromSyncStream().finally(() => {
        if (epoch === this.#epoch) {
          this.#streamPromise = undefined;
        }
      });
      const streamed = await this.#streamPromise;
      if (epoch !== this.#epoch || !streamed) {
        return;
      }
      this.#streamLoadedFor = userId;
      const merged: AlbumPinStore = {};
      // eslint-disable-next-line svelte/prefer-svelte-reactivity
      const allAlbumIds = new Set([...Object.keys(streamed), ...Object.keys(this.byAlbum)]);
      for (const id of allAlbumIds) {
        // Preserve any album mutated locally while the stream was in flight.
        const nextMap = (this.#versions.get(id) ?? 0) > 0 ? this.byAlbum[id] : streamed[id];
        if (nextMap && Object.keys(nextMap).length > 0) {
          merged[id] = nextMap;
        }
      }
      this.byAlbum = merged;
      writeStorage(this.#userId, this.byAlbum);
    } catch {
      // keep cached localStorage state on offline / error
    }
  }

  /** Removes deleted or removed-from-album assets from local state. */
  forgetAssets(albumId: string, assetIds: string[]) {
    const current = this.byAlbum[albumId];
    if (!current || assetIds.length === 0) {
      return;
    }
    const next: PinMap = { ...current };
    let changed = false;
    for (const id of assetIds) {
      if (!Object.hasOwn(next, id)) {
        continue;
      }
      delete next[id];
      changed = true;
    }
    if (changed) {
      this.#bumpVersion(albumId);
      this.#setAlbumPins(albumId, next);
    }
  }

  /** Removes deleted assets from every cached album's pin list. */
  forgetAssetsEverywhere(assetIds: string[]) {
    if (assetIds.length === 0) {
      return;
    }
    for (const albumId of Object.keys(this.byAlbum)) {
      this.forgetAssets(albumId, assetIds);
    }
  }

  /** Pins one or more photos to the top of `albumId`, preserving pins in other albums. */
  async pin(albumId: string, assetIds: string[], options: { notify?: boolean } = {}): Promise<boolean> {
    const unique = assetIds.filter((id, index) => assetIds.indexOf(id) === index);
    if (unique.length === 0 || !this.#ensureAccount()) {
      return false;
    }
    const epoch = this.#epoch;
    this.#bumpVersion(albumId);

    const base = Date.now();
    const timestamps: PinMap = {};
    const prevByAsset: Record<string, number | undefined> = {};
    const currentBefore = this.byAlbum[albumId] ?? {};
    const optimistic: PinMap = { ...currentBefore };

    for (const [index, id] of unique.entries()) {
      prevByAsset[id] = Object.hasOwn(currentBefore, id) ? currentBefore[id] : undefined;
      // Preserve selection order: first selected gets the highest timestamp so it sits first at top.
      const at = base + (unique.length - 1 - index);
      timestamps[id] = at;
      optimistic[id] = at;
    }
    this.#setAlbumPins(albumId, optimistic);

    return this.#enqueue(albumId, async () => {
      if (epoch !== this.#epoch) {
        return false;
      }
      try {
        const existingByAsset = await readExistingMetadata(unique);
        if (epoch !== this.#epoch) {
          return false;
        }
        const items: AssetMetadataBulkUpsertItemDto[] = unique.map((assetId) => ({
          assetId,
          key: ALBUM_PINS_METADATA_KEY,
          value: nextAlbumPinsValue(existingByAsset.get(assetId) ?? {}, albumId, timestamps[assetId])!,
        }));
        await updateBulkAssetMetadata({ assetMetadataBulkUpsertDto: { items } });

        if (epoch === this.#epoch && options.notify !== false) {
          const translate = get(t);
          const label = translate('album_photo_pinned_count', { values: { count: unique.length } });
          toastUndoable(
            label,
            undoManager.record(
              label,
              async () => {
                await this.#restoreAlbumState(albumId, unique, prevByAsset);
              },
              translate('album_photo_pin_failed'),
            ),
          );
        }
        return true;
      } catch (error) {
        if (epoch === this.#epoch) {
          this.#rollbackDelta(albumId, unique, timestamps, prevByAsset);
        }
        handleError(error, get(t)('album_photo_pin_failed'));
        return false;
      }
    });
  }

  /** Unpins one or more photos from `albumId`, preserving pins in any other albums. */
  async unpin(albumId: string, assetIds: string[], options: { notify?: boolean } = {}): Promise<boolean> {
    const unique = assetIds.filter((id, index) => assetIds.indexOf(id) === index);
    if (unique.length === 0 || !this.#ensureAccount()) {
      return false;
    }
    const epoch = this.#epoch;
    this.#bumpVersion(albumId);

    const currentBefore = this.byAlbum[albumId] ?? {};
    const prevByAsset: Record<string, number | undefined> = {};
    const optimistic: PinMap = { ...currentBefore };
    for (const id of unique) {
      prevByAsset[id] = Object.hasOwn(currentBefore, id) ? currentBefore[id] : undefined;
      delete optimistic[id];
    }
    this.#setAlbumPins(albumId, optimistic);

    return this.#enqueue(albumId, async () => {
      if (epoch !== this.#epoch) {
        return false;
      }
      try {
        const existingByAsset = await readExistingMetadata(unique);
        if (epoch !== this.#epoch) {
          return false;
        }
        const toUpdate: AssetMetadataBulkUpsertItemDto[] = [];
        const toDelete: Array<{ assetId: string; key: string }> = [];
        for (const assetId of unique) {
          const nextValue = nextAlbumPinsValue(existingByAsset.get(assetId) ?? {}, albumId, null);
          if (nextValue) {
            toUpdate.push({ assetId, key: ALBUM_PINS_METADATA_KEY, value: nextValue });
          } else {
            toDelete.push({ assetId, key: ALBUM_PINS_METADATA_KEY });
          }
        }
        if (toUpdate.length > 0) {
          await updateBulkAssetMetadata({ assetMetadataBulkUpsertDto: { items: toUpdate } });
        }
        if (toDelete.length > 0) {
          await deleteBulkAssetMetadata({ assetMetadataBulkDeleteDto: { items: toDelete } });
        }

        if (epoch === this.#epoch && options.notify !== false) {
          const translate = get(t);
          const label = translate('album_photo_unpinned_count', { values: { count: unique.length } });
          toastUndoable(
            label,
            undoManager.record(
              label,
              async () => {
                await this.#restoreAlbumState(albumId, unique, prevByAsset);
              },
              translate('album_photo_pin_failed'),
            ),
          );
        }
        return true;
      } catch (error) {
        if (epoch === this.#epoch) {
          this.#rollbackDelta(albumId, unique, undefined, prevByAsset);
        }
        handleError(error, get(t)('album_photo_pin_failed'));
        return false;
      }
    });
  }

  async toggle(albumId: string, assetIds: string[]): Promise<boolean> {
    if (this.areAllPinned(albumId, assetIds)) {
      return this.unpin(albumId, assetIds);
    }
    return this.pin(albumId, assetIds);
  }

  /**
  Restores only the affected asset IDs whose current value still matches our failed optimistic write,
  never clobbering concurrent pins/unpins made on other assets in the same album.
  */
  #rollbackDelta(
    albumId: string,
    assetIds: string[],
    expectedAfter: PinMap | undefined,
    prevByAsset: Record<string, number | undefined>,
  ) {
    const current: PinMap = { ...this.byAlbum[albumId] };
    for (const id of assetIds) {
      const stillMatchesOptimistic = expectedAfter ? current[id] === expectedAfter[id] : !Object.hasOwn(current, id);
      if (!stillMatchesOptimistic) {
        continue;
      }
      const prev = prevByAsset[id];
      if (prev === undefined) {
        delete current[id];
      } else {
        current[id] = prev;
      }
    }
    this.#bumpVersion(albumId);
    this.#setAlbumPins(albumId, current);
  }

  async #restoreAlbumState(albumId: string, assetIds: string[], targetByAsset: Record<string, number | undefined>) {
    if (!this.#ensureAccount()) {
      return;
    }
    const epoch = this.#epoch;
    return this.#enqueue(albumId, async () => {
      if (epoch !== this.#epoch) {
        return;
      }
      const existingByAsset = await readExistingMetadata(assetIds);
      if (epoch !== this.#epoch) {
        return;
      }
      const toUpdate: AssetMetadataBulkUpsertItemDto[] = [];
      const toDelete: Array<{ assetId: string; key: string }> = [];
      const current: PinMap = { ...this.byAlbum[albumId] };

      for (const assetId of assetIds) {
        const restoredAt = targetByAsset[assetId] ?? null;
        if (restoredAt === null) {
          delete current[assetId];
        } else {
          current[assetId] = restoredAt;
        }
        const nextValue = nextAlbumPinsValue(existingByAsset.get(assetId) ?? {}, albumId, restoredAt);
        if (nextValue) {
          toUpdate.push({ assetId, key: ALBUM_PINS_METADATA_KEY, value: nextValue });
        } else {
          toDelete.push({ assetId, key: ALBUM_PINS_METADATA_KEY });
        }
      }
      if (toUpdate.length > 0) {
        await updateBulkAssetMetadata({ assetMetadataBulkUpsertDto: { items: toUpdate } });
      }
      if (toDelete.length > 0) {
        await deleteBulkAssetMetadata({ assetMetadataBulkDeleteDto: { items: toDelete } });
      }
      if (epoch === this.#epoch) {
        this.#bumpVersion(albumId);
        this.#setAlbumPins(albumId, current);
      }
    });
  }

  #setAlbumPins(albumId: string, pins: PinMap) {
    const next = { ...this.byAlbum };
    if (Object.keys(pins).length === 0) {
      delete next[albumId];
    } else {
      next[albumId] = pins;
    }
    this.byAlbum = next;
    writeStorage(this.#userId, this.byAlbum);
  }
}

export const albumPins = new AlbumPinsManager();
