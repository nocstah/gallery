import {
  ALBUM_PINS_METADATA_KEY,
  nextAlbumPinsValue,
  parseAlbumPinsMetadata,
  sortPinnedAssetIds,
} from './album-pins.svelte';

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
