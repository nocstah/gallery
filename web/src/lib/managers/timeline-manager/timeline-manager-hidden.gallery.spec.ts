import { sdkMock } from '#lib/gallery/__mocks__/sdk.mock.ts';
import { eventManager } from '#lib/managers/event-manager.svelte.ts';
import { queryClient } from '#lib/queries/client.ts';
import { fromISODateTimeUTCToObject } from '#lib/utils/timeline-util.ts';
import { timelineAssetFactory, toResponseDto } from '#test/kioku/factories/asset-factory.ts';
import type { TimeBucketAssetResponseDto } from '@immich/sdk';
import { TimelineManager } from './timeline-manager.svelte';
import type { TimelineAsset } from './types';

vi.mock('#lib/managers/period-faces.ts', () => ({
  periodFaces: {
    covers: (_scope: unknown, _periods: unknown, server: () => Promise<unknown>) => server(),
  },
}));

const makeAsset = (id: string, iso: string): TimelineAsset => {
  const dateTime = fromISODateTimeUTCToObject(iso);
  return timelineAssetFactory.build({
    id,
    fileCreatedAt: dateTime,
    localDateTime: dateTime,
    isFavorite: false,
  });
};

const loadedIds = (manager: TimelineManager) =>
  manager.months.flatMap((month) => month.getAssets().map((asset) => asset.id));

describe('TimelineManager hidden assets (album pinned strip)', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    queryClient.clear();
  });

  it('omits already-hidden assets during initial month load and restores them when unhidden', async () => {
    const a1 = makeAsset('a1', '2025-03-10T10:00:00.000Z');
    const a2 = makeAsset('a2', '2025-03-09T10:00:00.000Z');
    const b1 = makeAsset('b1', '2025-02-05T10:00:00.000Z');
    const buckets: Record<string, TimeBucketAssetResponseDto> = {
      '2025-03-01': toResponseDto(a1, a2),
      '2025-02-01': toResponseDto(b1),
    };

    sdkMock.getTimeBuckets.mockResolvedValue([
      { count: 2, timeBucket: '2025-03-01' },
      { count: 1, timeBucket: '2025-02-01' },
    ]);
    sdkMock.getTimeBucket.mockImplementation(({ timeBucket }) => Promise.resolve(buckets[timeBucket]));

    const manager = new TimelineManager();
    manager.setHiddenAssets(['a1', 'b1']);
    await manager.updateOptions({ albumId: 'album-1' });
    await manager.updateViewport({ width: 1200, height: 1000 });
    await vi.waitFor(() => expect(manager.months.every((month) => month.isLoaded)).toBe(true));

    // Only unpinned a2 appears below; February's lone photo is pinned so February collapses to empty.
    expect(loadedIds(manager)).toEqual(['a2']);
    expect(manager.assetCount).toBe(1);
    expect(manager.hiddenLoadedCount).toBe(2);
    expect(manager.months[1].timelineDays).toHaveLength(0);
    expect(manager.months[1].height).toBe(0);

    // Unpinning restores both in place with zero extra server requests.
    const bucketCallsBefore = sdkMock.getTimeBucket.mock.calls.length;
    manager.setHiddenAssets([]);
    expect(loadedIds(manager)).toEqual(['a1', 'a2', 'b1']);
    expect(manager.assetCount).toBe(3);
    expect(manager.hiddenLoadedCount).toBe(0);
    expect(sdkMock.getTimeBucket.mock.calls.length).toBe(bucketCallsBefore);

    manager.destroy();
  });

  it('hides and restores loaded assets in place without reloading, preserving favorite updates made while hidden', async () => {
    const a1 = makeAsset('a1', '2025-03-10T10:00:00.000Z');
    const a2 = makeAsset('a2', '2025-03-09T10:00:00.000Z');

    sdkMock.getTimeBuckets.mockResolvedValue([{ count: 2, timeBucket: '2025-03-01' }]);
    sdkMock.getTimeBucket.mockResolvedValue(toResponseDto(a1, a2));

    const manager = new TimelineManager();
    await manager.updateOptions({ albumId: 'album-1' });
    await manager.updateViewport({ width: 1200, height: 1000 });
    await vi.waitFor(() => expect(manager.months[0]?.isLoaded).toBe(true));

    expect(loadedIds(manager)).toEqual(['a1', 'a2']);
    const reloadTokenBefore = manager.reloadToken;

    // Pin a1 -> removed below in place, stashed.
    manager.setHiddenAssets(['a1']);
    expect(loadedIds(manager)).toEqual(['a2']);
    expect(manager.assetCount).toBe(1);
    expect(manager.hiddenLoadedCount).toBe(1);
    expect(manager.getHiddenAsset('a1')?.id).toBe('a1');
    expect(manager.reloadToken).toBe(reloadTokenBefore);

    // Editing / favoriting a1 while hidden never re-inserts it below and updates the stashed copy.
    eventManager.emit('AssetsUpdate', { ids: ['a1'], isFavorite: true });
    manager.upsertAssets([{ ...a1, isFavorite: true }]);
    expect(loadedIds(manager)).toEqual(['a2']);

    // Unpinning restores the updated copy below.
    manager.setHiddenAssets([]);
    expect(loadedIds(manager)).toEqual(['a1', 'a2']);
    expect(manager.months[0].findAssetById({ id: 'a1' })?.isFavorite).toBe(true);
    expect(manager.getHiddenAsset('a1')).toBeUndefined();
    expect(manager.hiddenLoadedCount).toBe(0);

    manager.destroy();
  });

  it('does not resurrect a hidden asset after it is removed from the album or deleted', async () => {
    const a1 = makeAsset('a1', '2025-03-10T10:00:00.000Z');
    const a2 = makeAsset('a2', '2025-03-09T10:00:00.000Z');

    sdkMock.getTimeBuckets.mockResolvedValue([{ count: 2, timeBucket: '2025-03-01' }]);
    sdkMock.getTimeBucket.mockResolvedValue(toResponseDto(a1, a2));

    const manager = new TimelineManager();
    manager.setHiddenAssets(['a1']);
    await manager.updateOptions({ albumId: 'album-1' });
    await manager.updateViewport({ width: 1200, height: 1000 });
    await vi.waitFor(() => expect(manager.months[0]?.isLoaded).toBe(true));

    expect(manager.hiddenLoadedCount).toBe(1);

    eventManager.emit('AlbumRemoveAssets', { albumIds: ['album-1'], assetIds: ['a1'] });
    expect(manager.hiddenLoadedCount).toBe(0);

    manager.setHiddenAssets([]);
    expect(loadedIds(manager)).toEqual(['a2']);

    manager.destroy();
  });

  it('does not insert unhidden assets into an unloaded month or break its subsequent load', async () => {
    const recent = Array.from({ length: 60 }, (_, index) =>
      makeAsset(`recent-${index}`, `2025-03-${String((index % 28) + 1).padStart(2, '0')}T10:00:00.000Z`),
    );
    const old1 = makeAsset('old-1', '2020-01-10T10:00:00.000Z');
    const old2 = makeAsset('old-2', '2020-01-09T10:00:00.000Z');
    const buckets: Record<string, TimeBucketAssetResponseDto> = {
      '2025-03-01': toResponseDto(...recent),
      '2020-01-01': toResponseDto(old1, old2),
    };

    sdkMock.getTimeBuckets.mockResolvedValue([
      { count: recent.length, timeBucket: '2025-03-01' },
      { count: 2, timeBucket: '2020-01-01' },
    ]);
    sdkMock.getTimeBucket.mockImplementation(({ timeBucket }) => Promise.resolve(buckets[timeBucket]));

    const manager = new TimelineManager();
    manager.setHiddenAssets(['old-1']);
    await manager.updateOptions({ albumId: 'album-1' });
    await manager.updateViewport({ width: 800, height: 400 });
    await vi.waitFor(() => expect(manager.months[0]?.isLoaded).toBe(true));

    // 2020-01 is far below the viewport and remains unloaded.
    expect(manager.months[1].isLoaded).toBe(false);
    expect(manager.hiddenLoadedCount).toBe(0);

    // Unpinning old-1 while its month is unloaded leaves 2020-01 unloaded so loading it fetches all its photos.
    manager.setHiddenAssets([]);
    expect(manager.months[1].isLoaded).toBe(false);
    await manager.loadTimelineMonth({ year: 2020, month: 1 }, { cancelable: false });
    expect(manager.months[1].getAssets().map((asset) => asset.id)).toEqual(['old-1', 'old-2']);

    manager.destroy();
  });
});
