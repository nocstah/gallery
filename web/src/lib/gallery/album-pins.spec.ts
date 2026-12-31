import { authManager } from '#lib/managers/auth-manager.svelte.ts';
import { eventManager } from '#lib/managers/event-manager.svelte.ts';
import { curator } from '#lib/utils/curator.ts';
import * as sdk from '@immich/sdk';
import {
  ALBUM_PINS_METADATA_KEY,
  AlbumPinsManager,
  nextAlbumPinsValue,
  parseAlbumPinsMetadata,
  sortPinnedAssetIds,
} from './album-pins.svelte';

vi.mock('#lib/utils/handle-error.ts', () => ({ handleError: vi.fn() }));
vi.mock('#lib/utils/undoable.ts', () => ({ toastUndoable: vi.fn() }));
vi.mock('#lib/utils/curator.ts', () => ({
  curatorIsMine: vi.fn(() => false),
  curator: { albumPins: vi.fn() },
}));

describe('album-pins helpers', () => {
  it('parses valid album pin timestamps and ignores malformed entries', () => {
    expect(
      parseAlbumPinsMetadata({
        albums: {
          'album-a': 1_700_000_000_000,
          'album-b': 1_700_000_000_500.9,
          badZero: 0,
          badNeg: -5,
          badString: '1234',
          badNaN: Number('nope'),
        },
      }),
    ).toEqual({
      'album-a': 1_700_000_000_000,
      'album-b': 1_700_000_000_500,
    });
    expect(parseAlbumPinsMetadata(null)).toEqual({});
    expect(parseAlbumPinsMetadata({})).toEqual({});
    expect(parseAlbumPinsMetadata({ albums: [] })).toEqual({});
  });

  it('adds and removes album pins while preserving pins in other albums', () => {
    const withOne = nextAlbumPinsValue({}, 'album-1', 1000);
    expect(withOne).toEqual({ albums: { 'album-1': 1000 } });

    const withTwo = nextAlbumPinsValue(withOne!.albums, 'album-2', 2000);
    expect(withTwo).toEqual({ albums: { 'album-1': 1000, 'album-2': 2000 } });

    const afterRemoveOne = nextAlbumPinsValue(withTwo!.albums, 'album-1', null);
    expect(afterRemoveOne).toEqual({ albums: { 'album-2': 2000 } });

    // Removing the final album pin returns null so the metadata row can be deleted cleanly.
    const afterRemoveLast = nextAlbumPinsValue(afterRemoveOne!.albums, 'album-2', null);
    expect(afterRemoveLast).toBeNull();
  });

  it('sorts pinned asset IDs newest-pinned first with deterministic tie-breaking', () => {
    expect(
      sortPinnedAssetIds({
        'asset-old': 100,
        'asset-b': 300,
        'asset-a': 300,
        'asset-mid': 200,
      }),
    ).toEqual(['asset-a', 'asset-b', 'asset-mid', 'asset-old']);
    expect(sortPinnedAssetIds(undefined)).toEqual([]);
    expect(ALBUM_PINS_METADATA_KEY).toBe('kioku-album-pins');
  });
});

describe('AlbumPinsManager hardening', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
    vi.spyOn(authManager, 'authenticated', 'get').mockReturnValue(true);
    vi.spyOn(authManager, 'isSharedLink', 'get').mockReturnValue(false);
    vi.spyOn(authManager, 'user', 'get').mockReturnValue({ id: 'user-a', isAdmin: true } as never);
    vi.mocked(curator.albumPins).mockReset();
  });

  it('pins previously unpinned assets via getAssetMetadata returning [] without triggering 400', async () => {
    const getMeta = vi.spyOn(sdk, 'getAssetMetadata').mockResolvedValue([]);
    const upsert = vi.spyOn(sdk, 'updateBulkAssetMetadata').mockResolvedValue(undefined as never);

    const manager = new AlbumPinsManager();
    const ok = await manager.pin('album-1', ['asset-1'], { notify: false });

    expect(ok).toBe(true);
    expect(getMeta).toHaveBeenCalledWith({ id: 'asset-1' });
    expect(upsert).toHaveBeenCalledTimes(1);
    expect(manager.has('album-1', 'asset-1')).toBe(true);
    // Persisted under user-scoped key, never legacy unscoped key.
    expect(localStorage.getItem('kioku.albumAssetPins.v1')).toBeNull();
    expect(localStorage.getItem('kioku.albumAssetPins.v2.user-a')).toContain('asset-1');
  });

  it('rolls back only the failed asset without clobbering a concurrent pin in the same album', async () => {
    const getMeta = vi
      .spyOn(sdk, 'getAssetMetadata')
      .mockImplementation(({ id }) =>
        id === 'asset-fail' ? Promise.reject(new Error('network error')) : Promise.resolve([]),
      );
    vi.spyOn(sdk, 'updateBulkAssetMetadata').mockResolvedValue(undefined as never);

    const manager = new AlbumPinsManager();
    const first = manager.pin('album-1', ['asset-fail'], { notify: false });
    const second = manager.pin('album-1', ['asset-ok'], { notify: false });

    expect(await first).toBe(false);
    expect(await second).toBe(true);
    expect(getMeta).toHaveBeenCalledTimes(2);
    expect(manager.has('album-1', 'asset-fail')).toBe(false);
    expect(manager.has('album-1', 'asset-ok')).toBe(true);
  });

  it('clears pins on AuthLogout, AlbumRemoveAssets, and AssetsDelete', async () => {
    vi.spyOn(sdk, 'getAssetMetadata').mockResolvedValue([]);
    vi.spyOn(sdk, 'updateBulkAssetMetadata').mockResolvedValue(undefined as never);

    const manager = new AlbumPinsManager();
    await manager.pin('album-1', ['asset-1', 'asset-2'], { notify: false });
    await manager.pin('album-2', ['asset-2'], { notify: false });

    eventManager.emit('AlbumRemoveAssets', { albumIds: ['album-1'], assetIds: ['asset-1'] });
    expect(manager.has('album-1', 'asset-1')).toBe(false);
    expect(manager.has('album-1', 'asset-2')).toBe(true);

    eventManager.emit('AssetsDelete', ['asset-2']);
    expect(manager.has('album-1', 'asset-2')).toBe(false);
    expect(manager.has('album-2', 'asset-2')).toBe(false);

    await manager.pin('album-1', ['asset-3'], { notify: false });
    expect(manager.has('album-1', 'asset-3')).toBe(true);

    eventManager.emit('AuthLogout');
    expect(manager.byAlbum).toEqual({});
    expect(manager.has('album-1', 'asset-3')).toBe(false);
  });
});
