// Local Omarchy layer: photos pinned to the top of an album.
// Stored in Gallery's built-in per-asset metadata (`asset_metadata` key `kioku-album-pins`,
// value `{ albums: { [albumId]: pinnedAtMs } }`), so pins persist on unmodified Gallery servers
// and sync natively to the Kioku Android app via AssetMetadataV1 / AssetMetadataDeleteV1.
// Reads go through Curator's indexed PK lookup (`GET /api/albums/{albumId}/pins`) when Curator
// is available, falling back to a once-per-session read of `POST /api/sync/stream` (`AssetMetadataV1`)
// and a localStorage cache when Curator is absent (Vaults / family accounts).
import { authManager } from '#lib/managers/auth-manager.svelte.ts';
import { undoManager } from '#lib/managers/undo-manager.svelte.ts';
import { curator, curatorIsMine } from '#lib/utils/curator.ts';
import { handleError } from '#lib/utils/handle-error.ts';
import { toastUndoable } from '#lib/utils/undoable.ts';
import {
  deleteBulkAssetMetadata,
  getAssetMetadataByKey,
  getBaseUrl,
  isHttpError,
  updateBulkAssetMetadata,
  type AssetMetadataBulkUpsertItemDto,
} from '@immich/sdk';
import { t } from 'svelte-i18n';
import { get } from 'svelte/store';

export const ALBUM_PINS_METADATA_KEY = 'kioku-album-pins';
const STORAGE_KEY = 'kioku.albumAssetPins.v1';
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

const readStorage = (): AlbumPinStore => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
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

const writeStorage = (store: AlbumPinStore) => {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
  } catch {
    // storage blocked: pins still live on the server and in memory for this tab
  }
};

const readExistingMetadata = async (assetIds: string[]): Promise<Map<string, PinMap>> => {
  // eslint-disable-next-line svelte/prefer-svelte-reactivity
  const result = new Map<string, PinMap>();
  for (let index = 0; index < assetIds.length; index += AT_ONCE) {
    const batch = assetIds.slice(index, index + AT_ONCE);
    const values = await Promise.all(
      batch.map(async (id) => {
        try {
          const response = await getAssetMetadataByKey({ id, key: ALBUM_PINS_METADATA_KEY });
          return parseAlbumPinsMetadata(response.value);
        } catch (error) {
          if (isHttpError(error) && error.status === 404) {
            return {};
          }
          throw error;
        }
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

class AlbumPinsManager {
  /** Reactive map: `albumId -> (assetId -> pinnedAtMs)`. */
  byAlbum = $state<AlbumPinStore>(readStorage());
  #inFlight = new Map<string, Promise<void>>();
  #streamLoadedFor: string | undefined;

  constructor() {
    globalThis.addEventListener?.('storage', (event: StorageEvent) => {
      if (event.key === STORAGE_KEY) {
        this.byAlbum = readStorage();
      }
    });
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
    if (!authManager.authenticated || authManager.isSharedLink) {
      return;
    }
    const existing = this.#inFlight.get(albumId);
    if (existing) {
      return existing;
    }
    const task = this.#loadAlbum(albumId).finally(() => {
      this.#inFlight.delete(albumId);
    });
    this.#inFlight.set(albumId, task);
    return task;
  }

  async #loadAlbum(albumId: string): Promise<void> {
    if (curatorIsMine()) {
      try {
        const { pins } = await curator.albumPins(albumId);
        this.#setAlbumPins(albumId, pins);
        return;
      } catch {
        // Curator unreachable: keep cached pins and fall through below only if needed
      }
    }
    const userId = authManager.authenticated ? authManager.user.id : undefined;
    if (!userId || this.#streamLoadedFor === userId) {
      return;
    }
    try {
      const streamed = await loadFromSyncStream();
      if (streamed) {
        this.#streamLoadedFor = userId;
        this.byAlbum = streamed;
        writeStorage(this.byAlbum);
      }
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
      this.#setAlbumPins(albumId, next);
    }
  }

  /** Pins one or more photos to the top of `albumId`, preserving pins in other albums. */
  async pin(albumId: string, assetIds: string[], options: { notify?: boolean } = {}): Promise<boolean> {
    const unique = [...new Set(assetIds)];
    if (unique.length === 0) {
      return false;
    }
    const previous: PinMap = { ...this.byAlbum[albumId] };
    const base = Date.now();
    const timestamps: PinMap = {};
    for (const [index, id] of unique.entries()) {
      // Preserve selection order: first selected gets the highest timestamp so it sits first at top.
      timestamps[id] = base + (unique.length - 1 - index);
    }

    const optimistic: PinMap = { ...previous, ...timestamps };
    this.#setAlbumPins(albumId, optimistic);

    try {
      const existingByAsset = await readExistingMetadata(unique);
      const items: AssetMetadataBulkUpsertItemDto[] = unique.map((assetId) => ({
        assetId,
        key: ALBUM_PINS_METADATA_KEY,
        value: nextAlbumPinsValue(existingByAsset.get(assetId) ?? {}, albumId, timestamps[assetId])!,
      }));
      await updateBulkAssetMetadata({ assetMetadataBulkUpsertDto: { items } });

      if (options.notify !== false) {
        const translate = get(t);
        const label = translate('album_photo_pinned_count', { values: { count: unique.length } });
        toastUndoable(
          label,
          undoManager.record(
            label,
            async () => {
              await this.#restoreAlbumState(albumId, unique, previous);
            },
            translate('album_photo_pin_failed'),
          ),
        );
      }
      return true;
    } catch (error) {
      this.#setAlbumPins(albumId, previous);
      handleError(error, get(t)('album_photo_pin_failed'));
      return false;
    }
  }

  /** Unpins one or more photos from `albumId`, preserving pins in any other albums. */
  async unpin(albumId: string, assetIds: string[], options: { notify?: boolean } = {}): Promise<boolean> {
    const unique = [...new Set(assetIds)];
    if (unique.length === 0) {
      return false;
    }
    const previous: PinMap = { ...this.byAlbum[albumId] };
    const optimistic: PinMap = { ...previous };
    for (const id of unique) {
      delete optimistic[id];
    }
    this.#setAlbumPins(albumId, optimistic);

    try {
      const existingByAsset = await readExistingMetadata(unique);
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

      if (options.notify !== false) {
        const translate = get(t);
        const label = translate('album_photo_unpinned_count', { values: { count: unique.length } });
        toastUndoable(
          label,
          undoManager.record(
            label,
            async () => {
              await this.#restoreAlbumState(albumId, unique, previous);
            },
            translate('album_photo_pin_failed'),
          ),
        );
      }
      return true;
    } catch (error) {
      this.#setAlbumPins(albumId, previous);
      handleError(error, get(t)('album_photo_pin_failed'));
      return false;
    }
  }

  async toggle(albumId: string, assetIds: string[]): Promise<boolean> {
    if (this.areAllPinned(albumId, assetIds)) {
      return this.unpin(albumId, assetIds);
    }
    return this.pin(albumId, assetIds);
  }

  async #restoreAlbumState(albumId: string, assetIds: string[], targetAlbumMap: PinMap) {
    const existingByAsset = await readExistingMetadata(assetIds);
    const toUpdate: AssetMetadataBulkUpsertItemDto[] = [];
    const toDelete: Array<{ assetId: string; key: string }> = [];
    const current: PinMap = { ...this.byAlbum[albumId] };

    for (const assetId of assetIds) {
      const restoredAt = Object.hasOwn(targetAlbumMap, assetId) ? targetAlbumMap[assetId] : null;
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
    this.#setAlbumPins(albumId, current);
  }

  #setAlbumPins(albumId: string, pins: PinMap) {
    const next = { ...this.byAlbum };
    if (Object.keys(pins).length === 0) {
      delete next[albumId];
    } else {
      next[albumId] = pins;
    }
    this.byAlbum = next;
    writeStorage(this.byAlbum);
  }
}

export const albumPins = new AlbumPinsManager();
