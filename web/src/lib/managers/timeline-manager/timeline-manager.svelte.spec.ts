import { sdkMock } from '#lib/gallery/__mocks__/sdk.mock.ts';
import { scrollTimelineToTemporalAnchor } from '#lib/gallery/timeline/timeline-anchor.ts';
import { eventManager } from '#lib/managers/event-manager.svelte.ts';
import { getTimelineMonthByDate } from '#lib/managers/timeline-manager/internal/search-support.svelte.ts';
import { websocketEvents } from '#lib/stores/websocket.ts';
import { fromISODateTimeUTCToObject } from '#lib/utils/timeline-util.ts';
import { assetFactory, timelineAssetFactory, toResponseDto } from '#test/kioku/factories/asset-factory.ts';
import {
  AssetOrderBy,
  AssetVisibility,
  TimeBucketSize,
  type AssetResponseDto,
  type TimeBucketAssetResponseDto,
  type TimeBucketsResponseDto,
} from '@immich/sdk';
import { Settings } from 'luxon';
import { tick } from 'svelte';
import { TimelineManager } from './timeline-manager.svelte';
import type { TimelineAsset } from './types';

// Local Omarchy layer: the overviews' faces are managers/period-faces' (its own tests); here the server's covers pass
// through, so these tests keep reading the timeline's own requests
vi.mock('#lib/managers/period-faces.ts', () => ({
  periodFaces: {
    covers: (_scope: unknown, _periods: unknown, server: () => Promise<unknown>) => server(),
  },
}));

async function getAssets(timelineManager: TimelineManager) {
  const assets = [];
  for await (const asset of timelineManager.assetsIterator()) {
    assets.push(asset);
  }
  return assets;
}

function deriveLocalDateTimeFromFileCreatedAt(arg: TimelineAsset): TimelineAsset {
  return {
    ...arg,
    localDateTime: arg.fileCreatedAt,
  };
}

describe('TimelineManager', () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  describe('init', () => {
    let timelineManager: TimelineManager;
    const bucketAssets: Record<string, TimelineAsset[]> = {
      '2024-03-01': timelineAssetFactory.buildList(1).map((asset) =>
        deriveLocalDateTimeFromFileCreatedAt({
          ...asset,
          fileCreatedAt: fromISODateTimeUTCToObject('2024-03-01T00:00:00.000Z'),
        }),
      ),
      '2024-02-01': timelineAssetFactory.buildList(100).map((asset) =>
        deriveLocalDateTimeFromFileCreatedAt({
          ...asset,
          fileCreatedAt: fromISODateTimeUTCToObject('2024-02-01T00:00:00.000Z'),
        }),
      ),
      '2024-01-01': timelineAssetFactory.buildList(3).map((asset) =>
        deriveLocalDateTimeFromFileCreatedAt({
          ...asset,
          fileCreatedAt: fromISODateTimeUTCToObject('2024-01-01T00:00:00.000Z'),
        }),
      ),
    };

    const bucketAssetsResponse: Record<string, TimeBucketAssetResponseDto> = Object.fromEntries(
      Object.entries(bucketAssets).map(([key, assets]) => [key, toResponseDto(...assets)]),
    );

    beforeEach(async () => {
      timelineManager = new TimelineManager();
      sdkMock.getTimeBuckets.mockResolvedValue([
        { count: 1, timeBucket: '2024-03-01' },
        { count: 100, timeBucket: '2024-02-01' },
        { count: 3, timeBucket: '2024-01-01' },
      ]);

      sdkMock.getTimeBucket.mockImplementation(({ timeBucket }) => Promise.resolve(bucketAssetsResponse[timeBucket]));
      await timelineManager.updateViewport({ width: 1588, height: 1000 });
      await tick();
    });

    it('should load months in viewport', () => {
      expect(sdkMock.getTimeBuckets).toHaveBeenCalledOnce();
      expect(sdkMock.getTimeBucket).toHaveBeenCalledTimes(2);
    });

    it('connects websocket events for main timeline', async () => {
      const freshManager = new TimelineManager();
      const connectSpy = vi.spyOn(freshManager, 'connect');
      sdkMock.getTimeBuckets.mockResolvedValue([]);
      await freshManager.updateViewport({ width: 1588, height: 1000 });
      expect(connectSpy).toHaveBeenCalled();
    });

    it('calculates month height', () => {
      const plainMonths = timelineManager.months.map((month) => ({
        year: month.yearMonth.year,
        month: month.yearMonth.month,
        height: month.height,
      }));

      // Local Omarchy layer: the tiled layout (internal/layout-support, internal/row-cuts) cuts the photos into full-width
      // rows on whole pixels, each between MIN_SCALE and MAX_SCALE of the target height, and lets a short row grow to
      // MAX_SCALE, so these differ from upstream's packing (283 / 7711 / 283)
      expect(plainMonths).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ year: 2024, month: 3, height: 424 }),
          expect.objectContaining({ year: 2024, month: 2, height: 6916 }),
          expect.objectContaining({ year: 2024, month: 1, height: 283 }),
        ]),
      );
    });

    it('calculates timeline height', () => {
      // Local Omarchy layer: the tiled layout's total (upstream's packing gives 8337)
      expect(timelineManager.totalViewerHeight).toBe(7683);
    });
  });

  // Local Omarchy layer: each layout notes where a month starts (its first photo, its row, the gaps), for the month mark
  // and the hairline before it (components/timeline/Month.svelte)
  describe('month starts', () => {
    const month = (iso: string) =>
      timelineAssetFactory
        .buildList(2)
        .map((asset) =>
          deriveLocalDateTimeFromFileCreatedAt({ ...asset, ratio: 1, fileCreatedAt: fromISODateTimeUTCToObject(iso) }),
        );
    const buckets: Record<string, TimeBucketAssetResponseDto> = {
      '2024-03-01': toResponseDto(...month('2024-03-15T12:00:00.000Z')),
      '2024-02-01': toResponseDto(...month('2024-02-10T12:00:00.000Z')),
      '2024-01-01': toResponseDto(...month('2024-01-05T12:00:00.000Z')),
    };

    const load = async (headerHeight: number) => {
      const timelineManager = new TimelineManager();
      timelineManager.setLayoutOptions({ headerHeight, rowHeight: 235 });
      sdkMock.getTimeBuckets.mockResolvedValue([
        { count: 2, timeBucket: '2024-03-01' },
        { count: 2, timeBucket: '2024-02-01' },
        { count: 2, timeBucket: '2024-01-01' },
      ]);
      sdkMock.getTimeBucket.mockImplementation(({ timeBucket }) => Promise.resolve(buckets[timeBucket]));
      await timelineManager.updateViewport({ width: 1588, height: 1000 });
      await vi.waitFor(() => expect(timelineManager.months.every((m) => m.timelineDays.length > 0)).toBe(true));
      return timelineManager;
    };

    it('notes each month’s first photo and where its row has it, months sharing a row included', async () => {
      const { months } = await load(0);

      expect(months.map(({ monthStart }) => monthStart?.assetId)).toEqual(
        months.map(({ timelineDays }) => timelineDays[0].viewerAssets[0].id),
      );
      // three months of two photos fill one row: the first opens it, the others start along it
      expect(months.map(({ monthStart }) => (monthStart?.start ?? -1) > 0)).toEqual([false, true, true]);
      for (const { monthStart, timelineDays } of months) {
        expect(monthStart).toMatchObject({ start: timelineDays[0].start, top: timelineDays[0].top });
        expect(monthStart?.gap).toBe(monthStart?.rowGap);
      }
    });

    it('notes none while day labels date the days', async () => {
      const { months } = await load(48);

      expect(months.map(({ monthStart }) => monthStart)).toEqual([undefined, undefined, undefined]);
    });
  });

  describe('isEmptyForOptions', () => {
    it('reports empty only for the options it actually loaded', async () => {
      sdkMock.getTimeBuckets.mockResolvedValue([]);

      const timelineManager = new TimelineManager();
      const loadedOptions = { visibility: AssetVisibility.Timeline, personIds: ['person-1'] };
      await timelineManager.updateOptions(loadedOptions);
      await timelineManager.updateViewport({ width: 1588, height: 1000 });
      await tick();

      expect(timelineManager.isInitialized).toBe(true);
      expect(timelineManager.assetCount).toBe(0);

      // Empty for exactly the options it loaded...
      expect(timelineManager.isEmptyForOptions({ visibility: AssetVisibility.Timeline, personIds: ['person-1'] })).toBe(
        true,
      );

      // ...but NOT for different options it has not reloaded for yet. While a filter change is
      // pending, `assetCount` still reflects the previous query, so a bare `assetCount === 0`
      // would wrongly look "empty" — which on the photos/spaces pages hides+unmounts the filter
      // panel and steals focus from a text input mid-typing.
      expect(timelineManager.isEmptyForOptions({ visibility: AssetVisibility.Timeline, personIds: ['person-2'] })).toBe(
        false,
      );
    });

    it('is not empty before any options have loaded', () => {
      const timelineManager = new TimelineManager();
      expect(timelineManager.isEmptyForOptions({ visibility: AssetVisibility.Timeline })).toBe(false);
    });
  });

  describe('reloadToken', () => {
    it('increments on every reload so views can key+remount their bucket DOM', async () => {
      sdkMock.getTimeBuckets.mockResolvedValue([]);
      const timelineManager = new TimelineManager();
      const start = timelineManager.reloadToken;

      await timelineManager.updateOptions({ visibility: AssetVisibility.Timeline, personIds: ['person-1'] });
      const afterFirst = timelineManager.reloadToken;
      expect(afterFirst).toBeGreaterThan(start);

      await timelineManager.updateOptions({ visibility: AssetVisibility.Timeline, personIds: ['person-2'] });
      expect(timelineManager.reloadToken).toBeGreaterThan(afterFirst);
    });
  });

  describe('reload', () => {
    it('rebuilds the month objects on every reload, so views keyed on them remount their month DOM', async () => {
      sdkMock.getTimeBuckets.mockResolvedValue([{ timeBucket: '2024-01-01', count: 1 }]);
      const timelineManager = new TimelineManager();

      await timelineManager.updateOptions({ visibility: AssetVisibility.Timeline, personIds: ['person-1'] });
      const [first] = timelineManager.months;

      await timelineManager.updateOptions({ visibility: AssetVisibility.Timeline, personIds: ['person-2'] });
      const [second] = timelineManager.months;

      expect(second.viewId).toBe(first.viewId);
      expect(second).not.toBe(first);
    });
  });

  describe('loadTimelineMonth', () => {
    let timelineManager: TimelineManager;
    const bucketAssets: Record<string, TimelineAsset[]> = {
      '2024-01-03': timelineAssetFactory.buildList(1).map((asset) =>
        deriveLocalDateTimeFromFileCreatedAt({
          ...asset,
          fileCreatedAt: fromISODateTimeUTCToObject('2024-03-01T00:00:00.000Z'),
        }),
      ),
      '2024-01-01': timelineAssetFactory.buildList(3).map((asset) =>
        deriveLocalDateTimeFromFileCreatedAt({
          ...asset,
          fileCreatedAt: fromISODateTimeUTCToObject('2024-01-01T00:00:00.000Z'),
        }),
      ),
    };
    const bucketAssetsResponse: Record<string, TimeBucketAssetResponseDto> = Object.fromEntries(
      Object.entries(bucketAssets).map(([key, assets]) => [key, toResponseDto(...assets)]),
    );
    beforeEach(async () => {
      timelineManager = new TimelineManager();
      sdkMock.getTimeBuckets.mockResolvedValue([
        { count: 1, timeBucket: '2024-03-01' },
        { count: 3, timeBucket: '2024-01-01' },
      ]);
      sdkMock.getTimeBucket.mockImplementation(async ({ timeBucket }, { signal } = {}) => {
        await new Promise((resolve) => setTimeout(resolve, 0));
        if (signal?.aborted) {
          throw new DOMException('The operation was aborted.', 'AbortError');
        }
        return bucketAssetsResponse[timeBucket];
      });
      await timelineManager.updateViewport({ width: 1588, height: 0 });
    });

    it('loads a month', async () => {
      expect(getTimelineMonthByDate(timelineManager, { year: 2024, month: 1 })?.getAssets().length).toEqual(0);
      await timelineManager.loadTimelineMonth({ year: 2024, month: 1 });
      expect(sdkMock.getTimeBucket).toHaveBeenCalledOnce();
      expect(getTimelineMonthByDate(timelineManager, { year: 2024, month: 1 })?.getAssets().length).toEqual(3);
    });

    it('ignores invalid months', async () => {
      await timelineManager.loadTimelineMonth({ year: 2023, month: 1 });
      expect(sdkMock.getTimeBucket).not.toHaveBeenCalled();
    });

    it('cancels month loading', async () => {
      const month = getTimelineMonthByDate(timelineManager, { year: 2024, month: 1 })!;
      void timelineManager.loadTimelineMonth({ year: 2024, month: 1 });
      const abortSpy = vi.spyOn(month!.loader!.cancelToken!, 'abort');
      month?.cancel();
      expect(abortSpy).toHaveBeenCalledOnce();
      await timelineManager.loadTimelineMonth({ year: 2024, month: 1 });
      expect(getTimelineMonthByDate(timelineManager, { year: 2024, month: 1 })?.getAssets().length).toEqual(3);
    });

    it('prevents loading months multiple times', async () => {
      await Promise.all([
        timelineManager.loadTimelineMonth({ year: 2024, month: 1 }),
        timelineManager.loadTimelineMonth({ year: 2024, month: 1 }),
      ]);
      expect(sdkMock.getTimeBucket).toHaveBeenCalledOnce();

      await timelineManager.loadTimelineMonth({ year: 2024, month: 1 });
      expect(sdkMock.getTimeBucket).toHaveBeenCalledOnce();
    });

    it('allows loading a canceled month', async () => {
      const month = getTimelineMonthByDate(timelineManager, { year: 2024, month: 1 })!;
      const loadPromise = timelineManager.loadTimelineMonth({ year: 2024, month: 1 });

      month.cancel();
      await loadPromise;
      expect(month?.getAssets().length).toEqual(0);

      await timelineManager.loadTimelineMonth({ year: 2024, month: 1 });
      expect(month!.getAssets().length).toEqual(3);
    });
  });

  describe('concurrent timelines', () => {
    const [first, second] = ['2024-01-05T00:00:00.000Z', '2024-01-06T00:00:00.000Z'].map((date) =>
      deriveLocalDateTimeFromFileCreatedAt(
        timelineAssetFactory.build({ isFavorite: true, fileCreatedAt: fromISODateTimeUTCToObject(date) }),
      ),
    );

    beforeEach(() => {
      sdkMock.getTimeBuckets.mockImplementation((params = {}) =>
        Promise.resolve(
          params.isFavorite
            ? [{ count: 1, timeBucket: '2024-01-01T00:00:00.000Z' }]
            : [
                { count: 1, timeBucket: '2024-02-01T00:00:00.000Z' },
                { count: 2, timeBucket: '2024-01-01T00:00:00.000Z' },
              ],
        ),
      );
      sdkMock.getTimeBucket.mockImplementation((params) =>
        Promise.resolve(params.isFavorite ? toResponseDto(first) : toResponseDto(first, second)),
      );
    });

    it('loads months for each timeline options', async () => {
      const [all, favorites] = [new TimelineManager(), new TimelineManager()];

      await Promise.all([all.updateOptions({}), favorites.updateOptions({ isFavorite: true })]);

      expect(all.months).toHaveLength(2);
      expect(favorites.months).toHaveLength(1);
    });

    it('loads month assets for each timeline options', async () => {
      const [all, favorites] = [new TimelineManager(), new TimelineManager()];
      await Promise.all([all.updateOptions({}), favorites.updateOptions({ isFavorite: true })]);

      await Promise.all([
        all.loadTimelineMonth({ year: 2024, month: 1 }),
        favorites.loadTimelineMonth({ year: 2024, month: 1 }),
      ]);

      expect(getTimelineMonthByDate(all, { year: 2024, month: 1 })?.getAssets()).toHaveLength(2);
      expect(getTimelineMonthByDate(favorites, { year: 2024, month: 1 })?.getAssets()).toHaveLength(1);
    });
  });

  describe('loadTimelineMonth ordered by upload date', () => {
    afterEach(() => {
      Settings.defaultZone = 'system';
    });

    // Gallery: createdAt stays UTC to match the server's month buckets (see timeline-month.svelte.ts).
    it.skip('groups recently added assets by the local upload day', async () => {
      Settings.defaultZone = 'Pacific/Auckland';
      const asset = timelineAssetFactory.build({
        fileCreatedAt: fromISODateTimeUTCToObject('2024-01-05T12:00:00.000Z'),
      });
      sdkMock.getTimeBuckets.mockResolvedValue([{ count: 1, timeBucket: '2024-01-01T00:00:00.000Z' }]);
      sdkMock.getTimeBucket.mockResolvedValue({ ...toResponseDto(asset), createdAt: ['2024-01-10T23:30:00.000Z'] });
      const timelineManager = new TimelineManager();
      await timelineManager.updateOptions({ orderBy: AssetOrderBy.CreatedAt });

      await timelineManager.loadTimelineMonth({ year: 2024, month: 1 });

      const month = getTimelineMonthByDate(timelineManager, { year: 2024, month: 1 });
      expect(month?.timelineDays.map(({ day }) => day)).toEqual([11]);
    });
  });

  describe('upsertAssets', () => {
    let timelineManager: TimelineManager;

    beforeEach(async () => {
      timelineManager = new TimelineManager();
      sdkMock.getTimeBuckets.mockResolvedValue([]);

      await timelineManager.updateViewport({ width: 1588, height: 1000 });
    });

    it('is empty initially', () => {
      expect(timelineManager.months.length).toEqual(0);
      expect(timelineManager.assetCount).toEqual(0);
    });

    it('adds assets to new month', () => {
      const asset = deriveLocalDateTimeFromFileCreatedAt(
        timelineAssetFactory.build({
          fileCreatedAt: fromISODateTimeUTCToObject('2024-01-20T12:00:00.000Z'),
        }),
      );
      timelineManager.upsertAssets([asset]);

      expect(timelineManager.months.length).toEqual(1);
      expect(timelineManager.assetCount).toEqual(1);
      expect(timelineManager.months[0].getAssets().length).toEqual(1);
      expect(timelineManager.months[0].yearMonth.year).toEqual(2024);
      expect(timelineManager.months[0].yearMonth.month).toEqual(1);
      expect(timelineManager.months[0].getFirstAsset().id).toEqual(asset.id);
    });

    it('adds assets to existing month', () => {
      const [assetOne, assetTwo] = timelineAssetFactory
        .buildList(2, {
          fileCreatedAt: fromISODateTimeUTCToObject('2024-01-20T12:00:00.000Z'),
        })
        .map((asset) => deriveLocalDateTimeFromFileCreatedAt(asset));
      timelineManager.upsertAssets([assetOne]);
      timelineManager.upsertAssets([assetTwo]);

      expect(timelineManager.months.length).toEqual(1);
      expect(timelineManager.assetCount).toEqual(2);
      expect(timelineManager.months[0].getAssets().length).toEqual(2);
      expect(timelineManager.months[0].yearMonth.year).toEqual(2024);
      expect(timelineManager.months[0].yearMonth.month).toEqual(1);
    });

    it('orders assets in months by descending date', () => {
      const assetOne = deriveLocalDateTimeFromFileCreatedAt(
        timelineAssetFactory.build({
          fileCreatedAt: fromISODateTimeUTCToObject('2024-01-20T12:00:00.000Z'),
        }),
      );
      const assetTwo = deriveLocalDateTimeFromFileCreatedAt(
        timelineAssetFactory.build({
          fileCreatedAt: fromISODateTimeUTCToObject('2024-01-15T12:00:00.000Z'),
        }),
      );
      const assetThree = deriveLocalDateTimeFromFileCreatedAt(
        timelineAssetFactory.build({
          fileCreatedAt: fromISODateTimeUTCToObject('2024-01-16T12:00:00.000Z'),
        }),
      );
      timelineManager.upsertAssets([assetOne, assetTwo, assetThree]);

      const month = getTimelineMonthByDate(timelineManager, { year: 2024, month: 1 });
      expect(month).not.toBeNull();
      expect(month?.getAssets().length).toEqual(3);
      expect(month?.getAssets()[0].id).toEqual(assetOne.id);
      expect(month?.getAssets()[1].id).toEqual(assetThree.id);
      expect(month?.getAssets()[2].id).toEqual(assetTwo.id);
    });

    it('orders months by descending date', () => {
      const assetOne = deriveLocalDateTimeFromFileCreatedAt(
        timelineAssetFactory.build({
          fileCreatedAt: fromISODateTimeUTCToObject('2024-01-20T12:00:00.000Z'),
        }),
      );
      const assetTwo = deriveLocalDateTimeFromFileCreatedAt(
        timelineAssetFactory.build({
          fileCreatedAt: fromISODateTimeUTCToObject('2024-04-20T12:00:00.000Z'),
        }),
      );
      const assetThree = deriveLocalDateTimeFromFileCreatedAt(
        timelineAssetFactory.build({
          fileCreatedAt: fromISODateTimeUTCToObject('2023-01-20T12:00:00.000Z'),
        }),
      );
      timelineManager.upsertAssets([assetOne, assetTwo, assetThree]);

      expect(timelineManager.months.length).toEqual(3);
      expect(timelineManager.months[0].yearMonth.year).toEqual(2024);
      expect(timelineManager.months[0].yearMonth.month).toEqual(4);

      expect(timelineManager.months[1].yearMonth.year).toEqual(2024);
      expect(timelineManager.months[1].yearMonth.month).toEqual(1);

      expect(timelineManager.months[2].yearMonth.year).toEqual(2023);
      expect(timelineManager.months[2].yearMonth.month).toEqual(1);
    });

    it('updates existing asset', () => {
      const updateAssetsSpy = vi.spyOn(timelineManager, 'upsertAssets');
      const asset = deriveLocalDateTimeFromFileCreatedAt(timelineAssetFactory.build());
      timelineManager.upsertAssets([asset]);

      expect(updateAssetsSpy).toHaveBeenCalledWith([asset]);
      expect(timelineManager.assetCount).toEqual(1);
    });

    it('ignores new assets that do not match the tag filter', async () => {
      await timelineManager.updateOptions({ tagId: 'tag-1' });

      const matching = deriveLocalDateTimeFromFileCreatedAt(timelineAssetFactory.build({ tags: ['tag-1'] }));
      const unrelated = deriveLocalDateTimeFromFileCreatedAt(timelineAssetFactory.build({ tags: ['tag-2'] }));

      timelineManager.upsertAssets([matching, unrelated]);

      expect(await getAssets(timelineManager)).toEqual([matching]);
    });

    // disabled due to the wasm Justified Layout import
    it('ignores trashed assets when isTrashed is true', async () => {
      const asset = deriveLocalDateTimeFromFileCreatedAt(timelineAssetFactory.build({ isTrashed: false }));
      const trashedAsset = deriveLocalDateTimeFromFileCreatedAt(timelineAssetFactory.build({ isTrashed: true }));

      const timelineManager = new TimelineManager();
      await timelineManager.updateOptions({ isTrashed: true });
      timelineManager.upsertAssets([asset, trashedAsset]);
      expect(await getAssets(timelineManager)).toEqual([trashedAsset]);
    });
  });

  describe('upsertAssets - updating existing', () => {
    let timelineManager: TimelineManager;

    beforeEach(async () => {
      timelineManager = new TimelineManager();
      sdkMock.getTimeBuckets.mockResolvedValue([]);

      await timelineManager.updateViewport({ width: 1588, height: 1000 });
    });

    it('updates an asset', () => {
      const asset = deriveLocalDateTimeFromFileCreatedAt(timelineAssetFactory.build({ isFavorite: false }));
      const updatedAsset = { ...asset, isFavorite: true };

      timelineManager.upsertAssets([asset]);
      expect(timelineManager.assetCount).toEqual(1);
      expect(timelineManager.months[0].getFirstAsset().isFavorite).toEqual(false);

      timelineManager.upsertAssets([updatedAsset]);
      expect(timelineManager.assetCount).toEqual(1);
      expect(timelineManager.months[0].getFirstAsset().isFavorite).toEqual(true);
    });

    it('asset moves months when asset date changes', () => {
      const asset = deriveLocalDateTimeFromFileCreatedAt(
        timelineAssetFactory.build({
          fileCreatedAt: fromISODateTimeUTCToObject('2024-01-20T12:00:00.000Z'),
        }),
      );
      const updatedAsset = deriveLocalDateTimeFromFileCreatedAt({
        ...asset,
        fileCreatedAt: fromISODateTimeUTCToObject('2024-03-20T12:00:00.000Z'),
      });

      timelineManager.upsertAssets([asset]);
      expect(timelineManager.months.length).toEqual(1);
      expect(getTimelineMonthByDate(timelineManager, { year: 2024, month: 1 })).not.toBeUndefined();
      expect(getTimelineMonthByDate(timelineManager, { year: 2024, month: 1 })?.getAssets().length).toEqual(1);

      timelineManager.upsertAssets([updatedAsset]);
      expect(timelineManager.months.length).toEqual(2);
      expect(getTimelineMonthByDate(timelineManager, { year: 2024, month: 1 })).not.toBeUndefined();
      expect(getTimelineMonthByDate(timelineManager, { year: 2024, month: 1 })?.getAssets().length).toEqual(0);
      expect(getTimelineMonthByDate(timelineManager, { year: 2024, month: 3 })).not.toBeUndefined();
      expect(getTimelineMonthByDate(timelineManager, { year: 2024, month: 3 })?.getAssets().length).toEqual(1);
    });

    it('yearMonth is not a shared reference with asset.localDateTime (reference bug)', () => {
      const asset = deriveLocalDateTimeFromFileCreatedAt(
        timelineAssetFactory.build({
          fileCreatedAt: fromISODateTimeUTCToObject('2024-01-20T12:00:00.000Z'),
        }),
      );

      timelineManager.upsertAssets([asset]);
      const januaryMonth = getTimelineMonthByDate(timelineManager, { year: 2024, month: 1 })!;
      const monthYearMonth = januaryMonth.yearMonth;

      const originalMonth = monthYearMonth.month;
      expect(originalMonth).toEqual(1);

      // Simulating updateObject
      asset.localDateTime.month = 3;
      asset.localDateTime.day = 20;

      expect(monthYearMonth.month).toEqual(originalMonth);
      expect(monthYearMonth.month).toEqual(1);
    });

    it('asset is removed during upsert when TimelineManager if visibility changes', async () => {
      await timelineManager.updateOptions({
        visibility: AssetVisibility.Archive,
      });
      const fixture = deriveLocalDateTimeFromFileCreatedAt(
        timelineAssetFactory.build({
          visibility: AssetVisibility.Archive,
        }),
      );

      timelineManager.upsertAssets([fixture]);
      expect(timelineManager.assetCount).toEqual(1);

      const updated = Object.freeze({ ...fixture, visibility: AssetVisibility.Timeline });
      timelineManager.upsertAssets([updated]);
      expect(timelineManager.assetCount).toEqual(0);

      timelineManager.upsertAssets([{ ...fixture, visibility: AssetVisibility.Archive }]);
      expect(timelineManager.assetCount).toEqual(1);
    });

    it('asset is removed during upsert when TimelineManager if isFavorite changes', async () => {
      await timelineManager.updateOptions({
        isFavorite: true,
      });
      const fixture = deriveLocalDateTimeFromFileCreatedAt(
        timelineAssetFactory.build({
          isFavorite: true,
        }),
      );

      timelineManager.upsertAssets([fixture]);
      expect(timelineManager.assetCount).toEqual(1);

      const updated = Object.freeze({ ...fixture, isFavorite: false });
      timelineManager.upsertAssets([updated]);
      expect(timelineManager.assetCount).toEqual(0);

      timelineManager.upsertAssets([{ ...fixture, isFavorite: true }]);
      expect(timelineManager.assetCount).toEqual(1);
    });

    it('asset is removed during upsert when TimelineManager if isTrashed changes', async () => {
      await timelineManager.updateOptions({
        isTrashed: true,
      });
      const fixture = deriveLocalDateTimeFromFileCreatedAt(
        timelineAssetFactory.build({
          isTrashed: true,
        }),
      );

      timelineManager.upsertAssets([fixture]);
      expect(timelineManager.assetCount).toEqual(1);

      const updated = Object.freeze({ ...fixture, isTrashed: false });
      timelineManager.upsertAssets([updated]);
      expect(timelineManager.assetCount).toEqual(0);

      timelineManager.upsertAssets([{ ...fixture, isTrashed: true }]);
      expect(timelineManager.assetCount).toEqual(1);
    });
  });

  describe('destroy', () => {
    it('does not subscribe to live events when destroyed while the timeline is still loading', async () => {
      const requested = Promise.withResolvers<void>();
      const response = Promise.withResolvers<TimeBucketsResponseDto[]>();
      sdkMock.getTimeBuckets.mockImplementation(() => {
        requested.resolve();
        return response.promise;
      });
      const subscribe = vi.spyOn(websocketEvents, 'on');
      const sut = new TimelineManager();
      const loading = sut.updateOptions({});
      await requested.promise;

      sut.destroy();

      response.resolve([]);
      await loading;
      expect(subscribe).not.toHaveBeenCalled();
      expect(sut.isInitialized).toBe(false);
    });
  });

  describe('AssetUpdate events', () => {
    let timelineManager: TimelineManager;

    beforeEach(async () => {
      timelineManager = new TimelineManager();
      sdkMock.getTimeBuckets.mockResolvedValue([]);

      await timelineManager.updateViewport({ width: 1588, height: 1000 });
      await timelineManager.updateOptions({ albumId: 'album-id' });
    });

    afterEach(() => {
      timelineManager.destroy();
    });

    it('ignores unknown assets for album timelines', () => {
      eventManager.emit('AssetUpdate', assetFactory.build());

      expect(timelineManager.assetCount).toEqual(0);
      expect(timelineManager.months).toHaveLength(0);
    });

    it('updates existing assets in the timeline', () => {
      const existing = deriveLocalDateTimeFromFileCreatedAt(timelineAssetFactory.build({ isFavorite: false }));

      timelineManager.upsertAssets([existing]);
      eventManager.emit(
        'AssetUpdate',
        assetFactory.build({
          id: existing.id,
          ownerId: existing.ownerId,
          isFavorite: true,
          isTrashed: existing.isTrashed,
          visibility: existing.visibility,
        }),
      );

      expect(timelineManager.assetCount).toEqual(1);
      expect(timelineManager.months[0].getFirstAsset().isFavorite).toEqual(true);
    });
  });

  describe('album events', () => {
    let timelineManager: TimelineManager;

    beforeEach(async () => {
      timelineManager = new TimelineManager();
      sdkMock.getTimeBuckets.mockResolvedValue([]);
      sdkMock.getAssetInfo.mockReset();

      await timelineManager.updateViewport({ width: 1588, height: 1000 });
      await timelineManager.updateOptions({ albumId: 'album-id' });
    });

    afterEach(() => {
      timelineManager.destroy();
    });

    it('puts photos added back to its album on screen (the undo of a removal)', async () => {
      const asset = assetFactory.build();
      sdkMock.getAssetInfo.mockResolvedValue(asset);

      eventManager.emit('AlbumAddAssets', { assetIds: [asset.id], albumIds: ['album-id'] });

      await vi.waitFor(() => expect(timelineManager.assetCount).toEqual(1));
      expect(sdkMock.getAssetInfo).toHaveBeenCalledWith(expect.objectContaining({ id: asset.id }));
    });

    it('leaves photos added to another album alone', async () => {
      eventManager.emit('AlbumAddAssets', { assetIds: ['other-asset'], albumIds: ['other-album'] });
      await tick();

      expect(sdkMock.getAssetInfo).not.toHaveBeenCalled();
      expect(timelineManager.assetCount).toEqual(0);
    });
  });

  describe('live event asset insertion', () => {
    let timelineManager: TimelineManager;

    beforeEach(async () => {
      timelineManager = new TimelineManager();
      sdkMock.getTimeBuckets.mockResolvedValue([]);

      await timelineManager.updateViewport({ width: 1588, height: 1000 });
    });

    afterEach(() => {
      timelineManager.destroy();
    });

    it('does not insert live event assets with a different owner into a user-scoped timeline', async () => {
      await timelineManager.updateOptions({ userId: 'partner-id', visibility: AssetVisibility.Timeline });

      const asset = deriveLocalDateTimeFromFileCreatedAt(
        timelineAssetFactory.build({
          ownerId: 'current-user-id',
          visibility: AssetVisibility.Timeline,
        }),
      );

      timelineManager.upsertAssetsFromLiveEvent([asset]);

      expect(timelineManager.assetCount).toEqual(0);
    });

    it('inserts live event assets for the matching owner into a user-scoped timeline', async () => {
      await timelineManager.updateOptions({ userId: 'partner-id', visibility: AssetVisibility.Timeline });

      const asset = deriveLocalDateTimeFromFileCreatedAt(
        timelineAssetFactory.build({
          ownerId: 'partner-id',
          visibility: AssetVisibility.Timeline,
        }),
      );

      timelineManager.upsertAssetsFromLiveEvent([asset]);

      expect(timelineManager.assetCount).toEqual(1);
    });

    it('does not insert unknown live event assets into album timelines', async () => {
      await timelineManager.updateOptions({ albumId: 'album-id' });

      const asset = deriveLocalDateTimeFromFileCreatedAt(timelineAssetFactory.build());

      timelineManager.upsertAssetsFromLiveEvent([asset]);

      expect(timelineManager.assetCount).toEqual(0);
    });

    // Gallery: Space-scoped timelines are scoped like upstream's album/person ones. Upstream's
    // guard enumerates only its own scope options, so these two cases pin the fork's scopes.
    it('does not insert unknown live event assets into Space timelines', async () => {
      await timelineManager.updateOptions({ spaceId: 'space-id' });

      const asset = deriveLocalDateTimeFromFileCreatedAt(timelineAssetFactory.build());

      timelineManager.upsertAssetsFromLiveEvent([asset]);

      expect(timelineManager.assetCount).toEqual(0);
    });

    it('does not insert unknown live event assets into Space album timelines', async () => {
      await timelineManager.updateOptions({ timelineSpaceId: 'space-id' });

      const asset = deriveLocalDateTimeFromFileCreatedAt(timelineAssetFactory.build());

      timelineManager.upsertAssetsFromLiveEvent([asset]);

      expect(timelineManager.assetCount).toEqual(0);
    });

    it('updates existing live event assets in scoped timelines', async () => {
      await timelineManager.updateOptions({ albumId: 'album-id' });

      const asset = deriveLocalDateTimeFromFileCreatedAt(
        timelineAssetFactory.build({
          isFavorite: false,
        }),
      );

      timelineManager.upsertAssets([asset]);
      expect(timelineManager.assetCount).toEqual(1);
      expect(timelineManager.months[0].getFirstAsset().isFavorite).toEqual(false);

      timelineManager.upsertAssetsFromLiveEvent([
        {
          ...asset,
          isFavorite: true,
        },
      ]);

      expect(timelineManager.assetCount).toEqual(1);
      expect(timelineManager.months[0].getFirstAsset().isFavorite).toEqual(true);
    });

    it('keeps months in place while the timeline is hidden', async () => {
      sdkMock.getTimeBuckets.mockResolvedValue([
        { count: 1, timeBucket: '2024-03-01' },
        { count: 100, timeBucket: '2024-02-01' },
        { count: 3, timeBucket: '2024-01-01' },
      ]);
      sdkMock.getTimeBucket.mockReturnValue(new Promise(() => {}));
      await timelineManager.updateOptions({ visibility: AssetVisibility.Timeline });
      const asset = deriveLocalDateTimeFromFileCreatedAt(
        timelineAssetFactory.build({
          visibility: AssetVisibility.Timeline,
          fileCreatedAt: fromISODateTimeUTCToObject('2024-02-15T12:00:00.000Z'),
        }),
      );

      timelineManager.viewportHeight = 0;
      timelineManager.viewportWidth = 0;
      timelineManager.upsertAssetsFromLiveEvent([asset]);
      timelineManager.viewportHeight = 1000;
      timelineManager.viewportWidth = 1588;

      expect(timelineManager.months.map(({ top }) => top)).toEqual([0, 283, 4091]);
    });
  });

  describe('removeAssets', () => {
    let timelineManager: TimelineManager;

    beforeEach(async () => {
      timelineManager = new TimelineManager();
      sdkMock.getTimeBuckets.mockResolvedValue([]);

      await timelineManager.updateViewport({ width: 1588, height: 1000 });
    });

    it('ignores invalid IDs', () => {
      timelineManager.upsertAssets(
        timelineAssetFactory
          .buildList(2, {
            fileCreatedAt: fromISODateTimeUTCToObject('2024-01-20T12:00:00.000Z'),
          })
          .map((asset) => deriveLocalDateTimeFromFileCreatedAt(asset)),
      );
      timelineManager.removeAssets(['', 'invalid', '4c7d9acc']);

      expect(timelineManager.assetCount).toEqual(2);
      expect(timelineManager.months.length).toEqual(1);
      expect(timelineManager.months[0].getAssets().length).toEqual(2);
    });

    it('removes asset from month', () => {
      const [assetOne, assetTwo] = timelineAssetFactory
        .buildList(2, {
          fileCreatedAt: fromISODateTimeUTCToObject('2024-01-20T12:00:00.000Z'),
        })
        .map((asset) => deriveLocalDateTimeFromFileCreatedAt(asset));
      timelineManager.upsertAssets([assetOne, assetTwo]);
      timelineManager.removeAssets([assetOne.id]);

      expect(timelineManager.assetCount).toEqual(1);
      expect(timelineManager.months.length).toEqual(1);
      expect(timelineManager.months[0].getAssets().length).toEqual(1);
    });

    it('does not remove month when empty', () => {
      const assets = timelineAssetFactory
        .buildList(2, {
          fileCreatedAt: fromISODateTimeUTCToObject('2024-01-20T12:00:00.000Z'),
        })
        .map((asset) => deriveLocalDateTimeFromFileCreatedAt(asset));
      timelineManager.upsertAssets(assets);
      timelineManager.removeAssets(assets.map((asset) => asset.id));

      expect(timelineManager.assetCount).toEqual(0);
      expect(timelineManager.months.length).toEqual(1);
    });
  });

  describe('firstAsset', () => {
    let timelineManager: TimelineManager;

    beforeEach(async () => {
      timelineManager = new TimelineManager();
      sdkMock.getTimeBuckets.mockResolvedValue([]);
      await timelineManager.updateViewport({ width: 0, height: 0 });
    });

    it('empty store returns null', () => {
      expect(timelineManager.getFirstAsset()).toBeUndefined();
    });

    it('populated store returns first asset', () => {
      const assetOne = deriveLocalDateTimeFromFileCreatedAt(
        timelineAssetFactory.build({
          fileCreatedAt: fromISODateTimeUTCToObject('2024-01-20T12:00:00.000Z'),
        }),
      );
      const assetTwo = deriveLocalDateTimeFromFileCreatedAt(
        timelineAssetFactory.build({
          fileCreatedAt: fromISODateTimeUTCToObject('2024-01-15T12:00:00.000Z'),
        }),
      );
      timelineManager.upsertAssets([assetOne, assetTwo]);
      expect(timelineManager.getFirstAsset()).toEqual(assetOne);
    });
  });

  describe('getLaterAsset', () => {
    let timelineManager: TimelineManager;
    const bucketAssets: Record<string, TimelineAsset[]> = {
      '2024-03-01': timelineAssetFactory.buildList(1).map((asset) =>
        deriveLocalDateTimeFromFileCreatedAt({
          ...asset,
          fileCreatedAt: fromISODateTimeUTCToObject('2024-03-01T00:00:00.000Z'),
        }),
      ),
      '2024-02-01': timelineAssetFactory.buildList(6).map((asset) =>
        deriveLocalDateTimeFromFileCreatedAt({
          ...asset,
          fileCreatedAt: fromISODateTimeUTCToObject('2024-02-01T00:00:00.000Z'),
        }),
      ),
      '2024-01-01': timelineAssetFactory.buildList(3).map((asset) =>
        deriveLocalDateTimeFromFileCreatedAt({
          ...asset,
          fileCreatedAt: fromISODateTimeUTCToObject('2024-01-01T00:00:00.000Z'),
        }),
      ),
    };
    const bucketAssetsResponse: Record<string, TimeBucketAssetResponseDto> = Object.fromEntries(
      Object.entries(bucketAssets).map(([key, assets]) => [key, toResponseDto(...assets)]),
    );

    beforeEach(async () => {
      timelineManager = new TimelineManager();
      sdkMock.getTimeBuckets.mockResolvedValue([
        { count: 1, timeBucket: '2024-03-01' },
        { count: 6, timeBucket: '2024-02-01' },
        { count: 3, timeBucket: '2024-01-01' },
      ]);
      sdkMock.getTimeBucket.mockImplementation(({ timeBucket }) => Promise.resolve(bucketAssetsResponse[timeBucket]));
      sdkMock.getAssetInfo.mockRejectedValue(new Error('Asset not found'));
      await timelineManager.updateViewport({ width: 1588, height: 1000 });
    });

    it('returns null for invalid assetId', async () => {
      expect(() => timelineManager.getLaterAsset({ id: 'invalid' } as AssetResponseDto)).not.toThrow();
      expect(await timelineManager.getLaterAsset({ id: 'invalid' } as AssetResponseDto)).toBeUndefined();
    });

    it('returns previous assetId', async () => {
      await timelineManager.loadTimelineMonth({ year: 2024, month: 1 });
      const month = getTimelineMonthByDate(timelineManager, { year: 2024, month: 1 });

      const a = month!.getAssets()[0];
      const b = month!.getAssets()[1];
      const previous = await timelineManager.getLaterAsset(b);
      expect(previous).toEqual(a);
    });

    it('returns previous assetId spanning multiple months', async () => {
      await timelineManager.loadTimelineMonth({ year: 2024, month: 2 });
      await timelineManager.loadTimelineMonth({ year: 2024, month: 3 });

      const month = getTimelineMonthByDate(timelineManager, { year: 2024, month: 2 });
      const previousMonth = getTimelineMonthByDate(timelineManager, { year: 2024, month: 3 });
      const a = month!.getAssets()[0];
      const b = previousMonth!.getAssets()[0];
      const previous = await timelineManager.getLaterAsset(a);
      expect(previous).toEqual(b);
    });

    it('loads previous month', async () => {
      await timelineManager.loadTimelineMonth({ year: 2024, month: 2 });
      const month = getTimelineMonthByDate(timelineManager, { year: 2024, month: 2 });
      const previousMonth = getTimelineMonthByDate(timelineManager, { year: 2024, month: 3 });
      const a = month!.getFirstAsset();
      const b = previousMonth!.getFirstAsset();
      const loadTimelineMonthSpy = vi.spyOn(month!.loader!, 'execute');
      const previousMonthSpy = vi.spyOn(previousMonth!.loader!, 'execute');
      const previous = await timelineManager.getLaterAsset(a);
      expect(previous).toEqual(b);
      expect(loadTimelineMonthSpy).not.toHaveBeenCalled();
      expect(previousMonthSpy).not.toHaveBeenCalled();
    });

    it('skips removed assets', async () => {
      await timelineManager.loadTimelineMonth({ year: 2024, month: 1 });
      await timelineManager.loadTimelineMonth({ year: 2024, month: 2 });
      await timelineManager.loadTimelineMonth({ year: 2024, month: 3 });

      const [assetOne, assetTwo, assetThree] = await getAssets(timelineManager);
      timelineManager.removeAssets([assetTwo.id]);
      expect(await timelineManager.getLaterAsset(assetThree)).toEqual(assetOne);
    });

    it('returns null when no more assets', async () => {
      await timelineManager.loadTimelineMonth({ year: 2024, month: 3 });
      expect(await timelineManager.getLaterAsset(timelineManager.months[0].getFirstAsset())).toBeUndefined();
    });
  });

  describe('getTimelineMonthIndexByAssetId', () => {
    let timelineManager: TimelineManager;

    beforeEach(async () => {
      timelineManager = new TimelineManager();
      sdkMock.getTimeBuckets.mockResolvedValue([]);

      await timelineManager.updateViewport({ width: 0, height: 0 });
    });

    it('returns null for invalid months', () => {
      expect(getTimelineMonthByDate(timelineManager, { year: -1, month: -1 })).toBeUndefined();
      expect(getTimelineMonthByDate(timelineManager, { year: 2024, month: 3 })).toBeUndefined();
    });

    it('returns the month index', () => {
      const assetOne = deriveLocalDateTimeFromFileCreatedAt(
        timelineAssetFactory.build({
          fileCreatedAt: fromISODateTimeUTCToObject('2024-01-20T12:00:00.000Z'),
        }),
      );
      const assetTwo = deriveLocalDateTimeFromFileCreatedAt(
        timelineAssetFactory.build({
          fileCreatedAt: fromISODateTimeUTCToObject('2024-02-15T12:00:00.000Z'),
        }),
      );
      timelineManager.upsertAssets([assetOne, assetTwo]);

      expect(timelineManager.getTimelineMonthByAssetId(assetTwo.id)?.yearMonth.year).toEqual(2024);
      expect(timelineManager.getTimelineMonthByAssetId(assetTwo.id)?.yearMonth.month).toEqual(2);
      expect(timelineManager.getTimelineMonthByAssetId(assetOne.id)?.yearMonth.year).toEqual(2024);
      expect(timelineManager.getTimelineMonthByAssetId(assetOne.id)?.yearMonth.month).toEqual(1);
    });

    it('ignores removed months', () => {
      const assetOne = deriveLocalDateTimeFromFileCreatedAt(
        timelineAssetFactory.build({
          fileCreatedAt: fromISODateTimeUTCToObject('2024-01-20T12:00:00.000Z'),
        }),
      );
      const assetTwo = deriveLocalDateTimeFromFileCreatedAt(
        timelineAssetFactory.build({
          fileCreatedAt: fromISODateTimeUTCToObject('2024-02-15T12:00:00.000Z'),
        }),
      );
      timelineManager.upsertAssets([assetOne, assetTwo]);

      timelineManager.removeAssets([assetTwo.id]);
      expect(timelineManager.getTimelineMonthByAssetId(assetOne.id)?.yearMonth.year).toEqual(2024);
      expect(timelineManager.getTimelineMonthByAssetId(assetOne.id)?.yearMonth.month).toEqual(1);
    });
  });

  describe('getRandomAsset', () => {
    let timelineManager: TimelineManager;
    const bucketAssets: Record<string, TimelineAsset[]> = {
      '2024-03-01': timelineAssetFactory.buildList(1).map((asset) =>
        deriveLocalDateTimeFromFileCreatedAt({
          ...asset,
          fileCreatedAt: fromISODateTimeUTCToObject('2024-03-01T00:00:00.000Z'),
        }),
      ),
      '2024-02-01': timelineAssetFactory.buildList(10).map((asset, idx) =>
        deriveLocalDateTimeFromFileCreatedAt({
          ...asset,
          // here we make sure that not all assets are on the first day of the month
          fileCreatedAt: fromISODateTimeUTCToObject(`2024-02-0${idx < 7 ? 1 : 2}T00:00:00.000Z`),
        }),
      ),
      '2024-01-01': timelineAssetFactory.buildList(3).map((asset) =>
        deriveLocalDateTimeFromFileCreatedAt({
          ...asset,
          fileCreatedAt: fromISODateTimeUTCToObject('2024-01-01T00:00:00.000Z'),
        }),
      ),
    };

    const bucketAssetsResponse: Record<string, TimeBucketAssetResponseDto> = Object.fromEntries(
      Object.entries(bucketAssets).map(([key, assets]) => [key, toResponseDto(...assets)]),
    );

    beforeEach(async () => {
      timelineManager = new TimelineManager();
      sdkMock.getTimeBuckets.mockResolvedValue([
        { count: 1, timeBucket: '2024-03-01' },
        { count: 10, timeBucket: '2024-02-01' },
        { count: 3, timeBucket: '2024-01-01' },
      ]);

      sdkMock.getTimeBucket.mockImplementation(({ timeBucket }) => Promise.resolve(bucketAssetsResponse[timeBucket]));
      await timelineManager.updateViewport({ width: 1588, height: 0 });
    });

    it('gets all assets once', async () => {
      const assetCount = timelineManager.assetCount;
      expect(assetCount).toBe(14);
      const discoveredAssets: Set<string> = new Set();
      for (let idx = 0; idx < assetCount; idx++) {
        const asset = await timelineManager.getRandomAsset(idx);
        expect(asset).toBeDefined();
        const id = asset!.id;
        expect(discoveredAssets.has(id)).toBeFalsy();
        discoveredAssets.add(id);
      }

      expect(discoveredAssets.size).toBe(assetCount);
    });
  });

  describe('bucketLayout.loadCovers', () => {
    it('fetches only requested buckets, dedupes, and applies covers', async () => {
      sdkMock.getTimeBuckets.mockResolvedValue([
        { timeBucket: '2024-01-01', count: 3 },
        { timeBucket: '2023-01-01', count: 5 },
      ]);
      sdkMock.getTimeBucketCovers.mockResolvedValue([
        {
          timeBucket: '2024-01-01',
          representativeAssetId: 'a-2024',
          representativeThumbhash: 'h',
          representativeRatio: 1.5,
        },
      ]);
      const timelineManager = new TimelineManager();
      await timelineManager.updateOptions({ grouping: 'year' });

      await timelineManager.bucketLayout.loadCovers(['2024-01-01']);
      await timelineManager.bucketLayout.loadCovers(['2024-01-01']); // deduped — no second request

      expect(sdkMock.getTimeBucketCovers).toHaveBeenCalledTimes(1);
      expect(sdkMock.getTimeBucketCovers).toHaveBeenCalledWith(
        expect.objectContaining({ bucketSize: TimeBucketSize.Year, timeBuckets: ['2024-01-01'] }),
      );
      const bucket = timelineManager.timelineBuckets.find((b) => b.timeBucket === '2024-01-01')!;
      expect(bucket.representativeAssetId).toBe('a-2024');
      expect(bucket.representativeThumbhash).toBe('h');
      expect(bucket.representativeRatio).toBe(1.5);
    });

    it('does nothing for day grouping', async () => {
      sdkMock.getTimeBuckets.mockResolvedValue([{ timeBucket: '2024-01-01', count: 3 }]);
      const timelineManager = new TimelineManager();
      await timelineManager.updateOptions({ grouping: 'day' });

      await timelineManager.bucketLayout.loadCovers(['2024-01-01']);

      expect(sdkMock.getTimeBucketCovers).not.toHaveBeenCalled();
    });

    it('allows retry after a failed request by un-marking the bucket keys', async () => {
      sdkMock.getTimeBuckets.mockResolvedValue([{ timeBucket: '2024-01-01', count: 3 }]);
      const timelineManager = new TimelineManager();
      await timelineManager.updateOptions({ grouping: 'year' });

      // First call: reject — cover should remain null and keys should be un-marked
      sdkMock.getTimeBucketCovers.mockRejectedValueOnce(new Error('network error'));
      await timelineManager.bucketLayout.loadCovers(['2024-01-01']);

      const bucket = timelineManager.timelineBuckets.find((b) => b.timeBucket === '2024-01-01')!;
      expect(bucket.representativeAssetId).toBeNull();
      expect(sdkMock.getTimeBucketCovers).toHaveBeenCalledTimes(1);

      // Second call: resolve — key was un-marked so a new request is made and cover is applied
      sdkMock.getTimeBucketCovers.mockResolvedValueOnce([
        {
          timeBucket: '2024-01-01',
          representativeAssetId: 'retry-asset',
          representativeThumbhash: null,
          representativeRatio: null,
        },
      ]);
      await timelineManager.bucketLayout.loadCovers(['2024-01-01']);

      expect(sdkMock.getTimeBucketCovers).toHaveBeenCalledTimes(2);
      expect(bucket.representativeAssetId).toBe('retry-asset');
    });

    it('discards a cover response that arrives after re-initialization (stale-sequence guard)', async () => {
      sdkMock.getTimeBuckets.mockResolvedValue([{ timeBucket: '2024-01-01', count: 3 }]);
      const timelineManager = new TimelineManager();
      await timelineManager.updateOptions({ grouping: 'year' });

      // Hold the first cover response so we can resolve it after re-init
      let resolveCovers!: (v: import('@immich/sdk').TimeBucketCoverResponseDto[]) => void;
      sdkMock.getTimeBucketCovers.mockReturnValueOnce(new Promise((r) => (resolveCovers = r)));

      const p = timelineManager.bucketLayout.loadCovers(['2024-01-01']); // starts request at sequence N

      // Re-init bumps #initSequence and rebuilds timelineBuckets
      sdkMock.getTimeBucketCovers.mockResolvedValue([]);
      await timelineManager.updateOptions({ grouping: 'year', personIds: ['person-1'] });

      // Resolve the stale response from before re-init
      resolveCovers([
        {
          timeBucket: '2024-01-01',
          representativeAssetId: 'stale-cover',
          representativeThumbhash: null,
          representativeRatio: null,
        },
      ]);
      await p;

      // The stale cover must NOT have been applied to the re-initialized bucket
      const bucket = timelineManager.timelineBuckets.find((b) => b.timeBucket === '2024-01-01')!;
      expect(bucket.representativeAssetId).toBeNull();
    });

    it('clears the dedup set when buckets reinitialize', async () => {
      sdkMock.getTimeBuckets.mockResolvedValue([{ timeBucket: '2024-01-01', count: 3 }]);
      sdkMock.getTimeBucketCovers.mockResolvedValue([
        {
          timeBucket: '2024-01-01',
          representativeAssetId: 'asset-1',
          representativeThumbhash: null,
          representativeRatio: null,
        },
      ]);
      const timelineManager = new TimelineManager();
      await timelineManager.updateOptions({ grouping: 'year' });
      await timelineManager.bucketLayout.loadCovers(['2024-01-01']);
      expect(sdkMock.getTimeBucketCovers).toHaveBeenCalledTimes(1);

      // Re-init triggers clear of #coverRequested
      await timelineManager.updateOptions({ grouping: 'year', personIds: ['person-1'] });
      await timelineManager.bucketLayout.loadCovers(['2024-01-01']);
      expect(sdkMock.getTimeBucketCovers).toHaveBeenCalledTimes(2);
    });

    it('prefers the album cover for overlay buckets when timelineAlbumId is set', async () => {
      sdkMock.getTimeBuckets.mockResolvedValue([{ timeBucket: '2024-01-01', count: 3 }]);
      // album-scoped request carries albumId; main request does not
      sdkMock.getTimeBucketCovers.mockImplementation(({ albumId }: { albumId?: string }) =>
        Promise.resolve([
          {
            timeBucket: '2024-01-01',
            representativeAssetId: albumId ? 'album-asset' : 'main-asset',
            representativeThumbhash: null,
            representativeRatio: null,
          },
        ]),
      );
      const timelineManager = new TimelineManager();
      await timelineManager.updateOptions({ grouping: 'year', timelineAlbumId: 'album-1' });

      await timelineManager.bucketLayout.loadCovers(['2024-01-01']);

      // Both main and album cover requests are made
      expect(sdkMock.getTimeBucketCovers).toHaveBeenCalledTimes(2);
      expect(sdkMock.getTimeBucketCovers).toHaveBeenCalledWith(
        expect.not.objectContaining({ albumId: expect.anything() }),
      );
      expect(sdkMock.getTimeBucketCovers).toHaveBeenCalledWith(expect.objectContaining({ albumId: 'album-1' }));
      // Album cover wins
      const bucket = timelineManager.timelineBuckets.find((b) => b.timeBucket === '2024-01-01')!;
      expect(bucket.representativeAssetId).toBe('album-asset');
    });
  });

  describe('showAssetOwners', () => {
    const LS_KEY = 'album-show-asset-owners';

    beforeEach(() => {
      // ensure clean state
      globalThis.localStorage?.removeItem(LS_KEY);
    });

    it('defaults to false', () => {
      const timelineManager = new TimelineManager();
      expect(timelineManager.showAssetOwners).toBe(false);
    });

    it('setShowAssetOwners updates value', () => {
      const timelineManager = new TimelineManager();
      timelineManager.setShowAssetOwners(true);
      expect(timelineManager.showAssetOwners).toBe(true);
      timelineManager.setShowAssetOwners(false);
      expect(timelineManager.showAssetOwners).toBe(false);
    });

    it('toggleShowAssetOwners flips value', () => {
      const timelineManager = new TimelineManager();
      expect(timelineManager.showAssetOwners).toBe(false);
      timelineManager.toggleShowAssetOwners();
      expect(timelineManager.showAssetOwners).toBe(true);
      timelineManager.toggleShowAssetOwners();
      expect(timelineManager.showAssetOwners).toBe(false);
    });

    it('persists across instances via localStorage', () => {
      const a = new TimelineManager();
      a.setShowAssetOwners(true);
      const b = new TimelineManager();
      expect(b.showAssetOwners).toBe(true);
    });
  });

  describe('retrieveRange', () => {
    it('uses createdAt ordering in the Recently Added view (orderBy=CreatedAt)', async () => {
      // Simulate the "Recently Added" bug: two assets whose localDateTime order is
      // the reverse of their createdAt (upload) order. Before the fix, retrieveRange
      // compared localDateTime and selected the wrong range direction.
      const timelineManager = new TimelineManager();
      sdkMock.getTimeBuckets.mockResolvedValue([]);
      await timelineManager.updateOptions({ orderBy: AssetOrderBy.CreatedAt });

      // assetA was taken recently (2024) but uploaded first (2025-01)
      const assetA = timelineAssetFactory.build({
        localDateTime: fromISODateTimeUTCToObject('2024-06-01T00:00:00.000Z'),
        createdAt: fromISODateTimeUTCToObject('2025-01-20T00:00:00.000Z'),
        fileCreatedAt: fromISODateTimeUTCToObject('2025-01-20T00:00:00.000Z'),
      });
      // assetB was taken long ago (2018) but uploaded second (2025-02)
      const assetB = timelineAssetFactory.build({
        localDateTime: fromISODateTimeUTCToObject('2018-03-15T00:00:00.000Z'),
        createdAt: fromISODateTimeUTCToObject('2025-02-10T00:00:00.000Z'),
        fileCreatedAt: fromISODateTimeUTCToObject('2025-02-10T00:00:00.000Z'),
      });
      // assetC is an unrelated asset that should not appear in the selection
      const assetC = timelineAssetFactory.build({
        localDateTime: fromISODateTimeUTCToObject('2022-01-01T00:00:00.000Z'),
        createdAt: fromISODateTimeUTCToObject('2025-03-01T00:00:00.000Z'),
        fileCreatedAt: fromISODateTimeUTCToObject('2025-03-01T00:00:00.000Z'),
      });

      timelineManager.upsertAssets([assetA, assetB, assetC]);

      // Shift-click from assetB (uploaded most recently) to assetA — the range
      // between them in the "Recently Added" timeline should contain only those two.
      const range = await timelineManager.retrieveRange({ id: assetB.id }, { id: assetA.id });
      const ids = range.map((a) => a.id);
      expect(ids).toContain(assetA.id);
      expect(ids).toContain(assetB.id);
      expect(ids).not.toContain(assetC.id);
    });
  });

  describe('album timeline with stacked photos', () => {
    let timelineManager: TimelineManager;
    // a stacked album's reload is queued as a microtask and its requests resolve at once: a macrotask lets it finish
    const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
    const reloads = () => sdkMock.getTimeBuckets.mock.calls.length;
    const albumMember = () =>
      deriveLocalDateTimeFromFileCreatedAt(
        timelineAssetFactory.build({ fileCreatedAt: fromISODateTimeUTCToObject('2024-02-10T12:00:00.000Z') }),
      );
    const stackOf = (...assets: AssetResponseDto[]) => ({
      id: 'stack-1',
      primaryAssetId: assets[0].id,
      assets,
    });

    beforeEach(async () => {
      timelineManager = new TimelineManager();
      sdkMock.getTimeBuckets.mockResolvedValue([]);
      await timelineManager.updateViewport({ width: 1588, height: 1000 });
      await timelineManager.updateOptions({ albumId: 'album-1', withStacked: true });
    });

    afterEach(() => {
      timelineManager.destroy();
    });

    // The server picks which album member stands for a stack, so the album reloads rather than patching locally.
    it.each(['StackCreate', 'StackUpdate'] as const)('reloads the album on %s', async (event) => {
      const member = albumMember();
      timelineManager.upsertAssets([member]);
      const before = reloads();

      eventManager.emit(event, stackOf(assetFactory.build({ id: member.id }), assetFactory.build()));
      await settle();

      expect(reloads()).toBe(before + 1);
      expect(sdkMock.getTimeBuckets.mock.calls.at(-1)?.[0]).toEqual(
        expect.objectContaining({ albumId: 'album-1', withStacked: true }),
      );
    });

    it('does not insert stack members the album does not hold on StackDelete', async () => {
      const outsider = assetFactory.build();
      const before = reloads();

      eventManager.emit('StackDelete', { id: 'stack-1', assets: [outsider] });
      await settle();

      expect(reloads()).toBe(before + 1);
      expect(timelineManager.getTimelineMonthByAssetId(outsider.id)).toBeUndefined();
    });

    // Removing (from the album, or to the trash) the photo that stands for a stack: a stack-mate may take its place.
    it('reloads the album when a removed photo stood for a stack, and only then', async () => {
      // Local Omarchy layer: the photo that stands for a stack is its cover (the other photos stay folded under it)
      const member = albumMember();
      const stacked = { ...member, stack: { id: 'stack-1', primaryAssetId: member.id, assetCount: 3 } };
      const plain = albumMember();
      timelineManager.upsertAssets([stacked, plain]);
      const before = reloads();

      timelineManager.removeAssets([plain.id]);
      await settle();
      expect(reloads()).toBe(before);

      eventManager.emit('AlbumRemoveAssets', { assetIds: [stacked.id], albumIds: ['album-1'] });
      await settle();
      expect(reloads()).toBe(before + 1);
    });

    // The manager's own listener and the album page's AlbumStackEvents both fire for one event (Safari can miss the
    // former): one reload, and the page's options effect during it does not start another.
    it('runs one reload for triggers in the same task, and keeps its options while reloading', async () => {
      const before = reloads();

      expect(timelineManager.reloadAlbumStacks()).toBe(true);
      expect(timelineManager.reloadAlbumStacks()).toBe(true);
      eventManager.emit('AlbumAddAssets', { assetIds: ['a'], albumIds: ['album-1'] });
      await timelineManager.updateOptions({ albumId: 'album-1', withStacked: true });
      await settle();

      expect(reloads()).toBe(before + 1);
    });

    // Adding a photo (say the stack's primary, from the viewer's strip) can change which stack-mate shows.
    it('reloads the album when photos are added to it, not to another album', async () => {
      const before = reloads();

      eventManager.emit('AlbumAddAssets', { assetIds: ['a'], albumIds: ['other-album'] });
      await settle();
      expect(reloads()).toBe(before);

      eventManager.emit('AlbumAddAssets', { assetIds: ['a'], albumIds: ['album-1'] });
      await settle();
      expect(reloads()).toBe(before + 1);
      expect(sdkMock.getAssetInfo).not.toHaveBeenCalled();
    });
  });

  describe('space timeline with stacked photos', () => {
    let timelineManager: TimelineManager;
    const stackedAssets: Record<string, TimelineAsset[]> = {
      '2024-02-01': [
        deriveLocalDateTimeFromFileCreatedAt(
          timelineAssetFactory.build({
            fileCreatedAt: fromISODateTimeUTCToObject('2024-02-10T12:00:00.000Z'),
            stack: { id: 'stack-1', primaryAssetId: 'primary-1', assetCount: 3 },
          }),
        ),
        deriveLocalDateTimeFromFileCreatedAt(
          timelineAssetFactory.build({
            fileCreatedAt: fromISODateTimeUTCToObject('2024-02-05T12:00:00.000Z'),
            stack: null,
          }),
        ),
      ],
    };
    const stackedAssetsResponse: Record<string, TimeBucketAssetResponseDto> = Object.fromEntries(
      Object.entries(stackedAssets).map(([key, assets]) => [key, toResponseDto(...assets)]),
    );

    beforeEach(() => {
      timelineManager = new TimelineManager();
      sdkMock.getTimeBuckets.mockResolvedValue([{ count: 2, timeBucket: '2024-02-01' }]);
      sdkMock.getTimeBucket.mockImplementation(({ timeBucket }) => Promise.resolve(stackedAssetsResponse[timeBucket]));
    });

    it('passes spaceId and withStacked to getTimeBuckets', async () => {
      await timelineManager.updateOptions({ spaceId: 'space-1', withStacked: true });
      await timelineManager.updateViewport({ width: 1588, height: 0 });

      expect(sdkMock.getTimeBuckets).toHaveBeenCalledWith(
        expect.objectContaining({ bucketSize: TimeBucketSize.Day, spaceId: 'space-1', withStacked: true }),
        expect.anything(),
      );
    });

    it('passes spaceId and withStacked to getTimeBucket when loading a month', async () => {
      await timelineManager.updateOptions({ spaceId: 'space-1', withStacked: true });
      await timelineManager.updateViewport({ width: 1588, height: 0 });
      await timelineManager.loadTimelineMonth({ year: 2024, month: 2 });

      expect(sdkMock.getTimeBucket).toHaveBeenCalledWith(
        expect.objectContaining({ bucketSize: TimeBucketSize.Month, spaceId: 'space-1', withStacked: true }),
        expect.anything(),
      );
    });

    it('loads stacked assets with stack data preserved', async () => {
      await timelineManager.updateOptions({ spaceId: 'space-1', withStacked: true });
      await timelineManager.updateViewport({ width: 1588, height: 0 });
      await timelineManager.loadTimelineMonth({ year: 2024, month: 2 });

      const month = getTimelineMonthByDate(timelineManager, { year: 2024, month: 2 });
      expect(month).not.toBeUndefined();
      const assets = month!.getAssets();
      expect(assets.length).toEqual(2);

      const stackedAsset = assets.find((a: TimelineAsset) => a.stack !== null);
      expect(stackedAsset).toBeDefined();
      expect(stackedAsset!.stack!.assetCount).toEqual(3);

      const nonStackedAsset = assets.find((a: TimelineAsset) => a.stack === null);
      expect(nonStackedAsset).toBeDefined();
    });

    it('does not connect websocket events for space timelines', async () => {
      const connectSpy = vi.spyOn(timelineManager, 'connect');
      await timelineManager.updateOptions({ spaceId: 'space-1', withStacked: true });
      await timelineManager.updateViewport({ width: 1588, height: 1000 });

      expect(connectSpy).not.toHaveBeenCalled();
    });

    it('does not pass withStacked when it is not set in options', async () => {
      await timelineManager.updateOptions({ spaceId: 'space-1' });
      await timelineManager.updateViewport({ width: 1588, height: 0 });

      expect(sdkMock.getTimeBuckets).toHaveBeenCalledWith(
        expect.objectContaining({ bucketSize: TimeBucketSize.Day, spaceId: 'space-1' }),
        expect.anything(),
      );
      const calledWith = sdkMock.getTimeBuckets.mock.calls[0][0];
      expect(calledWith.withStacked).toBeUndefined();
    });
  });

  describe('album picker timeline', () => {
    let timelineManager: TimelineManager;
    const pickerOnlyAssets: Record<string, TimelineAsset[]> = {
      '2024-02-01': timelineAssetFactory.buildList(1).map((asset) =>
        deriveLocalDateTimeFromFileCreatedAt({
          ...asset,
          id: 'picker-asset',
          fileCreatedAt: fromISODateTimeUTCToObject('2024-02-10T12:00:00.000Z'),
        }),
      ),
    };
    const albumOnlyAssets: Record<string, TimelineAsset[]> = {
      '2024-04-01': timelineAssetFactory.buildList(1).map((asset) =>
        deriveLocalDateTimeFromFileCreatedAt({
          ...asset,
          id: 'album-asset',
          fileCreatedAt: fromISODateTimeUTCToObject('2024-04-10T12:00:00.000Z'),
        }),
      ),
    };
    const emptyBucket = toResponseDto();
    const pickerOnlyResponses: Record<string, TimeBucketAssetResponseDto> = {
      '2024-02-01': toResponseDto(...pickerOnlyAssets['2024-02-01']),
      '2024-04-01': emptyBucket,
    };
    const albumOnlyResponses: Record<string, TimeBucketAssetResponseDto> = {
      '2024-02-01': emptyBucket,
      '2024-04-01': toResponseDto(...albumOnlyAssets['2024-04-01']),
    };

    beforeEach(() => {
      timelineManager = new TimelineManager();
      sdkMock.getTimeBuckets.mockImplementation(({ albumId }) =>
        Promise.resolve(albumId ? [{ count: 1, timeBucket: '2024-04-01' }] : [{ count: 1, timeBucket: '2024-02-01' }]),
      );
      sdkMock.getTimeBucket.mockImplementation(({ albumId, timeBucket }) =>
        Promise.resolve(albumId ? albumOnlyResponses[timeBucket] : pickerOnlyResponses[timeBucket]),
      );
    });

    it('unions filtered album months into picker timelines and marks them disabled', async () => {
      await timelineManager.updateOptions({
        tagIds: ['tag-1'],
        timelineAlbumId: 'album-1',
        visibility: AssetVisibility.Timeline,
        withPartners: true,
      });
      await timelineManager.updateViewport({ width: 1588, height: 0 });

      expect(timelineManager.months.map((month) => month.viewId)).toEqual(['2024-4', '2024-2']);

      await timelineManager.loadTimelineMonth({ year: 2024, month: 4 });
      await timelineManager.loadTimelineMonth({ year: 2024, month: 2 });

      const loadedAssets = await getAssets(timelineManager);
      expect(loadedAssets.map((asset) => asset.id)).toEqual(['album-asset', 'picker-asset']);
      expect(timelineManager.albumAssets.has('album-asset')).toBe(true);
      expect(timelineManager.assetCount).toBe(2);
      expect(sdkMock.getTimeBuckets).toHaveBeenCalledWith(
        expect.objectContaining({
          albumId: 'album-1',
          bucketSize: TimeBucketSize.Day,
          tagIds: ['tag-1'],
          visibility: AssetVisibility.Timeline,
        }),
        expect.anything(),
      );
      expect(sdkMock.getTimeBucket).toHaveBeenCalledWith(
        expect.objectContaining({
          albumId: 'album-1',
          bucketSize: TimeBucketSize.Month,
          tagIds: ['tag-1'],
          timeBucket: '2024-04-01',
        }),
        expect.anything(),
      );
    });
  });

  describe('orderBy createdAt (recently-added)', () => {
    it('places assets into the createdAt month even when their localDateTime is a different month', async () => {
      const timelineManager = new TimelineManager();
      // "Recently added": assets created (added to Immich) in 2026-06 but TAKEN
      // (localDateTime) back in 2024-09 — exactly the staging /recently-added case.
      const assets = timelineAssetFactory.buildList(3).map((asset) => ({
        ...asset,
        createdAt: fromISODateTimeUTCToObject('2026-06-15T12:00:00.000Z'),
        localDateTime: fromISODateTimeUTCToObject('2024-09-23T18:00:00.000Z'),
        fileCreatedAt: fromISODateTimeUTCToObject('2024-09-23T18:00:00.000Z'),
      }));
      const response = toResponseDto(...assets);

      sdkMock.getTimeBuckets.mockResolvedValue([{ count: 3, timeBucket: '2026-06-01' }]);
      sdkMock.getTimeBucket.mockResolvedValue(response);

      await timelineManager.updateOptions({ orderBy: AssetOrderBy.CreatedAt });
      await timelineManager.updateViewport({ width: 1588, height: 1000 });

      const month = getTimelineMonthByDate(timelineManager, { year: 2026, month: 6 });
      await vi.waitFor(() => expect(month?.getAssets().length).toEqual(3));
    });

    it('buckets createdAt by its UTC month, not the browser-local month (boundary assets in a negative-offset timezone)', async () => {
      // The server groups time buckets by date_trunc('MONTH', createdAt AT TIME ZONE 'UTC')
      // and serializes createdAt as a naive-UTC string (e.g. a bulk import at
      // 2026-06-01T03:00). A viewer whose timezone is behind UTC must still see those
      // assets in the June bucket — otherwise the whole /recently-added page renders empty.
      // vite.config pins TZ=UTC for tests, so force a negative-offset zone here.
      const previousTz = process.env.TZ;
      process.env.TZ = 'America/Anchorage';
      Settings.resetCaches();
      try {
        const timelineManager = new TimelineManager();
        const assets = timelineAssetFactory.buildList(3).map((asset) => ({
          ...asset,
          localDateTime: fromISODateTimeUTCToObject('2024-09-23T18:00:00.000Z'),
          fileCreatedAt: fromISODateTimeUTCToObject('2024-09-23T18:00:00.000Z'),
        }));
        const response = toResponseDto(...assets);
        // Exactly the server's naive-UTC createdAt format (03:00 UTC on the 1st).
        response.createdAt = response.createdAt.map(() => '2026-06-01T03:00:00.000');

        sdkMock.getTimeBuckets.mockResolvedValue([{ count: 3, timeBucket: '2026-06-01' }]);
        sdkMock.getTimeBucket.mockResolvedValue(response);

        await timelineManager.updateOptions({ orderBy: AssetOrderBy.CreatedAt });
        await timelineManager.updateViewport({ width: 1588, height: 1000 });

        const month = getTimelineMonthByDate(timelineManager, { year: 2026, month: 6 });
        await vi.waitFor(() => expect(month?.getAssets().length).toEqual(3));
      } finally {
        process.env.TZ = previousTz;
        Settings.resetCaches();
      }
    });
  });
});

describe('TimelineManager scroll scaling', () => {
  let timelineManager: TimelineManager;
  let fakeEl: { scrollTop: number; scrollTo: (o: { top: number }) => void };

  function deriveLocalDateTime(arg: TimelineAsset): TimelineAsset {
    return { ...arg, localDateTime: arg.fileCreatedAt };
  }

  const bucketAssets: Record<string, TimelineAsset[]> = {
    '2024-03-01': timelineAssetFactory
      .buildList(1)
      .map((asset) =>
        deriveLocalDateTime({ ...asset, fileCreatedAt: fromISODateTimeUTCToObject('2024-03-01T00:00:00.000Z') }),
      ),
    '2024-02-01': timelineAssetFactory
      .buildList(100)
      .map((asset) =>
        deriveLocalDateTime({ ...asset, fileCreatedAt: fromISODateTimeUTCToObject('2024-02-01T00:00:00.000Z') }),
      ),
    '2024-01-01': timelineAssetFactory
      .buildList(3)
      .map((asset) =>
        deriveLocalDateTime({ ...asset, fileCreatedAt: fromISODateTimeUTCToObject('2024-01-01T00:00:00.000Z') }),
      ),
  };
  const bucketAssetsResponse: Record<string, TimeBucketAssetResponseDto> = Object.fromEntries(
    Object.entries(bucketAssets).map(([key, assets]) => [key, toResponseDto(...assets)]),
  );

  beforeEach(async () => {
    vi.resetAllMocks();
    timelineManager = new TimelineManager();
    sdkMock.getTimeBuckets.mockResolvedValue([
      { count: 1, timeBucket: '2024-03-01' },
      { count: 100, timeBucket: '2024-02-01' },
      { count: 3, timeBucket: '2024-01-01' },
    ]);
    sdkMock.getTimeBucket.mockImplementation(({ timeBucket }) => Promise.resolve(bucketAssetsResponse[timeBucket]));
    await timelineManager.updateViewport({ width: 1588, height: 1000 });
    await tick();

    fakeEl = {
      scrollTop: 0,
      scrollTo({ top }: { top: number }) {
        fakeEl.scrollTop = top; // manager already clamped; store verbatim
      },
    };
    timelineManager.scrollableElement = fakeEl as unknown as HTMLElement;
  });

  it('9. is inert below the cap', () => {
    // totalViewerHeight == 8337, viewport == 1000, default cap is huge
    expect(timelineManager.domHeight).toBe(timelineManager.totalViewerHeight);
    expect(timelineManager.scrollScale).toBe(1);
    timelineManager.scrollTo(1000);
    expect(fakeEl.scrollTop).toBe(1000);
    expect(timelineManager.scrollTop).toBe(1000);
    expect(timelineManager.renderOffset).toBe(0);
  });

  it('10. reaches the tail under forced scaling (symptom #1)', () => {
    timelineManager.maxScrollHeight = 4000; // domHeight 4000, domScrollMax 3000, logicalScrollMax 7337
    timelineManager.scrollTo(timelineManager.maxScroll); // 7337
    expect(fakeEl.scrollTop).toBeCloseTo(timelineManager.domScrollMax, 6); // 3000
    expect(timelineManager.scrollTop).toBeCloseTo(timelineManager.maxScroll, 6); // 7337
  });

  it('11. clamps scrollTo to [0, domScrollMax]', () => {
    timelineManager.maxScrollHeight = 4000;
    timelineManager.scrollTo(10 * timelineManager.totalViewerHeight);
    expect(fakeEl.scrollTop).toBeCloseTo(timelineManager.domScrollMax, 6); // clamped to bottom
    timelineManager.scrollTo(0); // top reachable (spec edge #11)
    expect(fakeEl.scrollTop).toBe(0);
    timelineManager.scrollTo(-5000); // negative clamped to 0
    expect(fakeEl.scrollTop).toBe(0);
  });

  it('12. scrollBy moves the logical position by the given delta', () => {
    timelineManager.maxScrollHeight = 4000;
    timelineManager.scrollTo(2000);
    timelineManager.scrollBy(1000);
    expect(timelineManager.scrollTop).toBeCloseTo(3000, 6);
  });

  it('13. exposes a logical scrollTop end-to-end', () => {
    timelineManager.maxScrollHeight = 4000;
    fakeEl.scrollTop = timelineManager.domScrollMax; // 3000 (raw DOM)
    timelineManager.updateSlidingWindow();
    expect(timelineManager.scrollTop).toBeCloseTo(timelineManager.maxScroll, 6); // 7337
    expect(timelineManager.visibleWindow.top).toBeCloseTo(timelineManager.maxScroll, 6);
  });

  it('14. scrollBy preserves the logical delta the height compensation relies on', () => {
    timelineManager.maxScrollHeight = 4000;
    timelineManager.scrollTo(1500);
    const before = timelineManager.scrollTop;
    timelineManager.scrollBy(500); // mirrors month.height setter compensation
    expect(timelineManager.scrollTop - before).toBeCloseTo(500, 6);
  });

  it('15. preserves a deep anchor across Years/Months → All (symptom #2)', () => {
    timelineManager.maxScrollHeight = 4000;
    const reached = scrollTimelineToTemporalAnchor(timelineManager, { year: 2024, month: 1 });
    expect(fakeEl.scrollTop).toBeCloseTo(timelineManager.domScrollMax, 6); // 3000, reachable — not clamped short
    expect(reached).toBe(true);
  });

  it('16. re-derives the DOM↔logical mapping on a geometry change so renderOffset never goes stale', () => {
    timelineManager.maxScrollHeight = 4000; // force scaling: domScrollMax 3000, logicalScrollMax 7337
    timelineManager.scrollTo(2000); // logical; DOM scrollTop is now well below the logical position
    // Invariant after any scroll: renderOffset === domScrollTop − logicalScrollTop.
    expect(timelineManager.renderOffset).toBeCloseTo(fakeEl.scrollTop - timelineManager.scrollTop, 6);

    // A viewport resize changes the scale WITHOUT a scroll event. The cached logical position must be
    // re-derived under the new scale, otherwise the next scroll teleports the timeline by the drift.
    timelineManager.viewportHeight = 500; // was 1000

    expect(timelineManager.renderOffset).toBeCloseTo(fakeEl.scrollTop - timelineManager.scrollTop, 6);
  });
});
