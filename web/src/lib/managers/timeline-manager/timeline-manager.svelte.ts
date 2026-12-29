import { AlbumStackReload } from '#lib/gallery/stack/album-stack-reload.ts';
import { TimelineBucket, TimelineBucketLayout } from '#lib/gallery/timeline/timeline-bucket.svelte.ts';
import { VirtualScrollManager } from '#lib/managers/VirtualScrollManager/VirtualScrollManager.svelte.ts';
import { authManager } from '#lib/managers/auth-manager.svelte.ts';
import { eventManager } from '#lib/managers/event-manager.svelte.ts';
import { GroupInsertionCache } from '#lib/managers/timeline-manager/group-insertion-cache.svelte.ts';
import { updateTimelineMonthViewportProximity } from '#lib/managers/timeline-manager/internal/intersection-support.svelte.ts';
import { updateGeometry } from '#lib/managers/timeline-manager/internal/layout-support.svelte.ts';
import { loadFromTimeBuckets } from '#lib/managers/timeline-manager/internal/load-support.svelte.ts';
import {
  findClosestTimelineMonthForDate,
  findTimelineMonthForAsset as findTimelineMonthForAssetUtil,
  findTimelineMonthForDate,
  getAssetWithOffset,
  getTimelineMonthByDate,
  retrieveRange as retrieveRangeUtil,
} from '#lib/managers/timeline-manager/internal/search-support.svelte.ts';
import { WebsocketSupport } from '#lib/managers/timeline-manager/internal/websocket-support.svelte.ts';
import { PersonPhotos } from '#lib/managers/timeline-manager/person-photos.ts';
import { PersonStackIndex } from '#lib/managers/timeline-manager/person-stacks.ts';
import { userPreferencesManager } from '#lib/managers/user-preferences-manager.svelte.ts';
import { getAssetInfoQuery } from '#lib/queries/asset.query.ts';
import { queryClient } from '#lib/queries/client.ts';
import { updateStackedAssetInTimeline } from '#lib/utils/actions.ts';
import { CancellableTask } from '#lib/utils/cancellable-task.ts';
import { curator } from '#lib/utils/curator.ts';
import type { PeriodGrid } from '#lib/utils/period-grid.ts';
import {
  getOrderingDate,
  isAssetResponseDto,
  setDifference,
  toISOYearMonthUTC,
  toTimelineAsset,
  type TimelineDateTime,
  type TimelineYearMonth,
} from '#lib/utils/timeline-util.ts';
import {
  AssetOrder,
  AssetOrderBy,
  AssetVisibility,
  TimeBucketSize,
  getAssetInfo,
  type AssetResponseDto,
} from '@immich/sdk';
import { clamp, isEqual } from 'lodash-es';
import { SvelteDate, SvelteSet } from 'svelte/reactivity';
import { isMismatched, updateObject } from './internal/utils.svelte';
import { TimelineDay } from './timeline-day.svelte';
import { TimelineMonth } from './timeline-month.svelte';
import {
  DEFAULT_TIMELINE_GROUPING,
  type AssetDescriptor,
  type Direction,
  type MoveAsset,
  type ScrubberMonth,
  type TimelineAsset,
  type TimelineGrouping,
  type TimelineManagerOptions,
  type Viewport,
} from './types';

type ViewportTopMonthIntersection = {
  month: TimelineMonth | undefined;
  // Where viewport top intersects month (0 = month top, 1 = month bottom)
  viewportTopRatioInMonth: number;
  // Where month bottom is in viewport (0 = viewport top, 1 = viewport bottom)
  monthBottomViewportRatio: number;
};

// Local Omarchy layer: photos put back into an album are fetched one by one, so only an undo-sized batch comes back
const PUT_BACK_AT_MOST = 200;
const PUT_BACK_AT_ONCE = 8;

export class TimelineManager extends VirtualScrollManager {
  override bottomSectionHeight = $state(60);

  override bodySectionHeight = $derived.by(() => {
    if (this.grouping !== 'day') {
      return this.bucketLayout.height;
    }
    let height = 0;
    for (const month of this.months) {
      height += month.height;
    }
    return height;
  });

  assetCount = $derived.by(() => {
    if (this.grouping !== 'day') {
      return this.bucketLayout.count;
    }
    let count = 0;
    for (const month of this.months) {
      count += month.assetsCount;
    }
    return count;
  });

  /** Local Omarchy layer: count of assets hidden from loaded months (e.g. pinned to the top of an album). */
  hiddenLoadedCount = $state(0);

  isInitialized = $state(false);
  /** All matching photos, including folded members, for actions such as Add all to album. */
  ungroupedAssetCount = $state(0);
  /** Local Omarchy layer: increments on every (re)load, so work started before one can tell it is stale (stack-expand). */
  reloadToken = $state(0);
  isScrollingOnLoad = false;
  grouping: TimelineGrouping = $state(DEFAULT_TIMELINE_GROUPING);
  timelineBuckets: TimelineBucket[] = $state([]);
  /** Local Omarchy layer: the Years and Months overviews' grid (utils/period-grid), for its gaps and its rows' names */
  periodGrid: PeriodGrid | undefined = $state();
  readonly bucketLayout = new TimelineBucketLayout(this);
  months: TimelineMonth[] = $state([]);
  albumAssets: Set<string> = new SvelteSet();
  scrubberMonths: ScrubberMonth[] = $state([]);
  scrubberTimelineHeight: number = $state(0);
  viewportTopMonthIntersection: ViewportTopMonthIntersection | undefined;
  limitedScroll = $derived(this.maxScrollPercent < 0.5);
  initTask = new CancellableTask(
    undefined,
    () => {
      this.disconnect();
      this.isInitialized = false;
    },
    () => void 0,
  );

  static #INIT_OPTIONS = {};
  #websocketSupport: WebsocketSupport | undefined;
  #options: TimelineManagerOptions = TimelineManager.#INIT_OPTIONS;
  #updatingViewportProximities = false;
  #scrollableElement: HTMLElement | undefined = $state.raw();
  #unsubscribes: Array<() => void> = [];
  #initSequence = 0;
  #destroyed = false;
  #personStacks: PersonStackIndex | undefined;
  #personPhotos: PersonPhotos | undefined;
  #personReload: ReturnType<typeof setTimeout> | undefined;
  // eslint-disable-next-line svelte/prefer-svelte-reactivity
  #hiddenAssetIds = new Set<string>();
  // eslint-disable-next-line svelte/prefer-svelte-reactivity
  #hiddenAssets = new Map<string, TimelineAsset>();
  readonly #albumStacks = new AlbumStackReload({
    options: () => this.#options,
    reload: () => this.#reload(this.#options),
    destroyed: () => this.#destroyed,
  });

  get showAssetOwners() {
    return userPreferencesManager.showAssetOwners;
  }

  setShowAssetOwners(value: boolean) {
    userPreferencesManager.showAssetOwners = value;
  }

  toggleShowAssetOwners() {
    userPreferencesManager.showAssetOwners = !userPreferencesManager.showAssetOwners;
  }

  constructor() {
    super();

    this.#unsubscribes.push(
      eventManager.on({
        AssetUpdate: (asset: AssetResponseDto) => {
          if (this.refreshPersonStacks()) {
            return;
          }
          const timelineAsset = toTimelineAsset(asset);
          if (this.#hiddenAssets.has(timelineAsset.id)) {
            this.#syncHiddenAsset(timelineAsset);
          }
          if (this.#options.albumId || this.#options.personId || this.#options.personIds?.length) {
            this.#updateAssets([timelineAsset]);
          } else {
            this.upsertAssets([timelineAsset]);
          }
        },
        AssetsUpdate: ({ ids, isFavorite }) => {
          if (isFavorite === undefined) {
            return;
          }

          if (isMismatched(this.#options.isFavorite, isFavorite)) {
            this.removeAssets(ids);
            return;
          }

          for (const id of ids) {
            const hidden = this.#hiddenAssets.get(id);
            if (hidden) {
              hidden.isFavorite = isFavorite;
            }
          }

          this.update(ids, (asset) => {
            asset.isFavorite = isFavorite;
          });
        },
        AssetsArchive: (assetIds) => {
          for (const id of assetIds) {
            const hidden = this.#hiddenAssets.get(id);
            if (!hidden) {
              continue;
            }
            hidden.visibility = AssetVisibility.Archive;
            if (!this.#isExcludedByOptions(hidden)) {
              continue;
            }
            this.#hiddenAssets.delete(id);
            this.hiddenLoadedCount = this.#hiddenAssets.size;
          }
          if (!this.refreshPersonStacks()) {
            this.update(assetIds, (asset) => (asset.visibility = AssetVisibility.Archive));
          }
        },
        AssetsUnarchive: (assets) => {
          if (this.refreshPersonStacks()) {
            return;
          }
          if (this.#options.visibility === AssetVisibility.Archive) {
            this.removeAssets(assets.map((asset) => asset.id));
          } else {
            this.upsertAssets(assets);
          }
        },
        AssetsChanged: (assets) => {
          if (!this.refreshPersonStacks()) {
            this.#reconcile(assets);
          }
        },
        AssetsDelete: (assetIds) => {
          this.removeAssets(assetIds);
          this.refreshPersonStacks();
        },
        PersonAssetDelete: () => this.refreshPersonStacks(),
        AlbumRemoveAssets: ({ assetIds, albumIds }) => {
          if (this.#options.albumId && albumIds.includes(this.#options.albumId)) {
            this.removeAssets(assetIds);
          }
        },
        AlbumAddAssets: ({ assetIds, albumIds }) => {
          if (!this.#options.albumId || !albumIds.includes(this.#options.albumId)) {
            return;
          }
          // A stacked album reloads instead (AlbumStackReload): an added photo can outrank the stack-mate it shows.
          if (this.reloadAlbumStacks()) {
            return;
          }
          // Local Omarchy layer: photos put back into this album (the Undo of a removal) come back on screen; a live
          // event can't say an asset joined an album, this one does
          void this.#putBack(assetIds);
        },
        StackCreate: (stack) => {
          if (this.refreshPersonStacks() || this.reloadAlbumStacks()) {
            return;
          }
          if (this.#options.withStacked) {
            updateStackedAssetInTimeline(this, stack);
          }
        },
        StackDelete: ({ assets }) => {
          if (this.refreshPersonStacks()) {
            return;
          }
          if (!this.#options.withStacked || this.reloadAlbumStacks()) {
            return;
          }
          this.update(
            assets.map((asset) => asset.id),
            (asset) => (asset.stack = null),
          );
          this.upsertAssets(assets.map((asset) => toTimelineAsset(asset)));
        },
        StackUpdate: (stack) => {
          if (this.refreshPersonStacks()) {
            return;
          }
          if (!this.#options.withStacked || this.reloadAlbumStacks()) {
            return;
          }
          // unstack and re-stack
          this.update(
            stack.assets.map((asset) => asset.id),
            (asset) => (asset.stack = null),
          );
          this.upsertAssets(stack.assets.map((asset) => toTimelineAsset(asset)));
          updateStackedAssetInTimeline(this, stack);
        },
      }),
    );
  }

  override get domScrollTop(): number {
    return this.#scrollableElement?.scrollTop ?? 0;
  }

  set scrollableElement(element: HTMLElement | undefined) {
    this.#scrollableElement = element;
  }

  scrollTo(top: number) {
    this.#scrollableElement?.scrollTo({ top: clamp(this.logicalToDom(top), 0, this.domScrollMax) });
    this.updateSlidingWindow();
  }

  scrollBy(y: number) {
    this.scrollTo(this.scrollTop + y);
  }

  async *assetsIterator(options?: {
    startTimelineMonth?: TimelineMonth;
    startTimelineDay?: TimelineDay;
    startAsset?: TimelineAsset;
    direction?: Direction;
  }) {
    const direction = options?.direction ?? 'earlier';
    let { startTimelineDay, startAsset } = options ?? {};
    for (const timelineMonth of this.timelineMonthIterator({
      direction,
      startTimelineMonth: options?.startTimelineMonth,
    })) {
      await this.loadTimelineMonth(timelineMonth.yearMonth, { cancelable: false });
      yield* timelineMonth.assetsIterator({ startTimelineDay, startAsset, direction });
      startTimelineDay = startAsset = undefined;
    }
  }

  *timelineMonthIterator(options?: { direction?: Direction; startTimelineMonth?: TimelineMonth }) {
    const isEarlier = options?.direction === 'earlier';
    let startIndex = options?.startTimelineMonth
      ? this.months.indexOf(options.startTimelineMonth)
      : isEarlier
        ? 0
        : this.months.length - 1;

    while (startIndex >= 0 && startIndex < this.months.length) {
      yield this.months[startIndex];
      startIndex += isEarlier ? 1 : -1;
    }
  }

  connect() {
    if (this.#websocketSupport) {
      throw new Error('TimelineManager already connected');
    }
    this.#websocketSupport = new WebsocketSupport(this);
    this.#websocketSupport.connectWebsocketEvents();
  }

  disconnect() {
    if (!this.#websocketSupport) {
      return;
    }
    this.#websocketSupport.disconnectWebsocketEvents();
    this.#websocketSupport = undefined;
  }

  #calculateMonthBottomViewportRatio(month: TimelineMonth | undefined) {
    if (!month) {
      return 0;
    }
    const windowHeight = this.visibleWindow.bottom - this.visibleWindow.top;
    const bottomOfMonth = month.top + month.height;
    const bottomOfMonthInViewport = bottomOfMonth - this.visibleWindow.top;
    return clamp(bottomOfMonthInViewport / windowHeight, 0, 1);
  }

  #calculateVewportTopRatioInMonth(month: TimelineMonth | undefined) {
    if (!month) {
      return 0;
    }
    // Local Omarchy layer: a month whose photos all share a row with the next month's has no height of its own
    // (layout-support)
    if (month.height <= 0) {
      return 0;
    }
    return clamp((this.visibleWindow.top - month.top) / month.height, 0, 1);
  }

  override updateViewportProximities() {
    if (
      this.#updatingViewportProximities ||
      !this.isInitialized ||
      this.grouping !== 'day' ||
      this.visibleWindow.bottom === this.visibleWindow.top
    ) {
      return;
    }
    this.#updatingViewportProximities = true;

    for (const month of this.months) {
      updateTimelineMonthViewportProximity(this, month);
      if (month.isInOrNearViewport && month.isLoaded) {
        for (const day of month.timelineDays) {
          day.updateAssetBoundaries();
        }
      }
    }

    const month = this.months.find((month) => month.isInViewport);
    const viewportTopRatioInMonth = this.#calculateVewportTopRatioInMonth(month);
    const monthBottomViewportRatio = this.#calculateMonthBottomViewportRatio(month);

    this.viewportTopMonthIntersection = {
      month,
      monthBottomViewportRatio,
      viewportTopRatioInMonth,
    };

    this.#updatingViewportProximities = false;
  }

  clearDeferredLayout(month: TimelineMonth) {
    const hasDeferred = month.timelineDays.some((group) => group.deferredLayout);
    if (hasDeferred) {
      updateGeometry(this, month, { invalidateHeight: true, noDefer: true });
      for (const group of month.timelineDays) {
        group.deferredLayout = false;
      }
    }
  }

  async #initializeTimelineMonths(signal: AbortSignal, sequence: number) {
    const grouping = this.grouping;
    const personId = this.#options.personIds?.length === 1 ? this.#options.personIds[0] : undefined;
    // A person's photos found by search stand in for the server's buckets (PersonPhotos)
    const personPhotosLoad =
      this.#options.personPhotoSearch && personId ? PersonPhotos.load(personId, signal) : undefined;
    const [timebuckets, personGroups, personPhotos] = await Promise.all([
      this.bucketLayout.fetch(
        this.#options,
        grouping,
        signal,
        personPhotosLoad?.then((photos) => photos.buckets(grouping)),
      ),
      this.#options.groupPersonStacks && personId
        ? curator
            .personStacks(personId, AbortSignal.any([signal, AbortSignal.timeout(10_000)]))
            // An unavailable Curator must never make photos disappear or prevent opening the person.
            .catch(() => undefined)
        : Promise.resolve(undefined),
      personPhotosLoad ?? Promise.resolve(undefined),
    ]);
    if (signal.aborted || this.#destroyed || sequence !== this.#initSequence) {
      return;
    }
    this.#personPhotos = personPhotos;
    this.ungroupedAssetCount = timebuckets.reduce((total, bucket) => total + bucket.count, 0);
    this.#personStacks = personGroups ? new PersonStackIndex(personGroups) : undefined;
    const visibleBuckets = this.#personStacks?.buckets(timebuckets, grouping) ?? timebuckets;

    const people = { photos: this.#personPhotos, stacks: this.#personStacks };
    this.months = this.bucketLayout.apply(this.#options, grouping, visibleBuckets, people).map((timeBucket) => {
      const date = new SvelteDate(timeBucket.timeBucket);
      return new TimelineMonth(
        this,
        { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1 },
        timeBucket.count,
        false,
        this.#options.order,
        this.#options.orderBy,
      );
    });
    this.albumAssets.clear();
    this.updateViewportGeometry(false);
  }

  /**
  True only when the timeline has finished loading results for exactly `options` (not a
  stale prior query) AND that result set is empty. Pages use this instead of reading
  `assetCount` directly: right after a filter changes, `assetCount` still reflects the
  previous query for a tick (the reload is async), so a naive `assetCount === 0` check can
  momentarily look "empty" and unmount the filter panel — stealing focus from an input the
  user is typing in. Gating on the loaded options closing that window.
  */
  isEmptyForOptions(options: TimelineManagerOptions): boolean {
    return (
      this.isInitialized &&
      this.assetCount === 0 &&
      this.#options !== TimelineManager.#INIT_OPTIONS &&
      isEqual(this.#options, options)
    );
  }

  async updateOptions(options: TimelineManagerOptions) {
    if (this.#destroyed) {
      return;
    }
    if (options.deferInit) {
      return;
    }
    if (this.#options !== TimelineManager.#INIT_OPTIONS && isEqual(this.#options, options)) {
      return;
    }
    await this.#reload(options);
  }

  async #reload(options: TimelineManagerOptions) {
    this.suspendTransitions = true;
    try {
      await this.initTask.reset();
      await this.#init(options);
      this.updateViewportGeometry(false);
      this.#createScrubberMonths();
    } finally {
      this.suspendTransitions = false;
    }
  }

  /** Gallery: reload a stacked album rather than patch it (AlbumStackReload). Returns whether it is one. */
  reloadAlbumStacks() {
    return this.#albumStacks.request();
  }

  async #init(options: TimelineManagerOptions) {
    const sequence = ++this.#initSequence;
    this.reloadToken++;
    this.isInitialized = false;
    this.#personStacks = undefined;
    this.#personPhotos = undefined;
    this.disconnect();
    this.initTask.cancel();
    this.grouping = options.grouping ?? DEFAULT_TIMELINE_GROUPING;
    this.months = [];
    this.bucketLayout.clear();
    this.albumAssets.clear();
    this.#hiddenAssets.clear();
    this.hiddenLoadedCount = 0;
    const status = await this.initTask.execute(async (signal) => {
      this.#options = options;
      await this.#initializeTimelineMonths(signal, sequence);
    }, true);
    if (sequence !== this.#initSequence) {
      return;
    }
    if (status !== 'LOADED' || this.#destroyed) {
      this.isInitialized = false;
      return;
    }
    this.isInitialized = true;
    if (this.#options.albumId || this.#options.personId || this.#options.personIds?.length || this.#options.spaceId) {
      return;
    }
    this.connect();
  }

  public override destroy() {
    this.#destroyed = true;
    clearTimeout(this.#personReload);
    this.#initSequence++;
    this.initTask.cancel();
    this.disconnect();
    this.isInitialized = false;
    this.months = [];
    this.bucketLayout.clear();
    this.#hiddenAssets.clear();
    this.hiddenLoadedCount = 0;

    for (const unsubscribe of this.#unsubscribes) {
      unsubscribe();
    }

    super.destroy();
  }

  async updateViewport(viewport: Viewport) {
    if (viewport.height === 0 && viewport.width === 0) {
      return;
    }

    if (this.viewportHeight === viewport.height && this.viewportWidth === viewport.width) {
      return;
    }

    if (!this.initTask.executed) {
      await (this.initTask.loading ? this.initTask.waitUntilCompletion() : this.#init(this.#options));
    }

    const changedWidth = viewport.width !== this.viewportWidth;
    this.viewportHeight = viewport.height;
    this.viewportWidth = viewport.width;
    this.updateViewportGeometry(changedWidth);
  }

  protected override updateViewportGeometry(changedWidth: boolean) {
    if (!this.isInitialized || this.hasEmptyViewport) {
      return;
    }
    if (this.grouping !== 'day') {
      this.bucketLayout.layout();
      this.resyncScrollMapping();
      return;
    }
    for (const month of this.months) {
      updateGeometry(this, month, { invalidateHeight: changedWidth });
    }
    // Geometry may have changed the scale (viewport resize / width reflow), so re-derive the
    // DOM↔logical mapping before recomputing proximities off the logical scrollTop.
    this.resyncScrollMapping();
    this.updateViewportProximities();
    if (changedWidth) {
      this.#createScrubberMonths();
    }
  }

  #createScrubberMonths() {
    this.scrubberMonths = this.months.map((month) => ({
      assetCount: month.assetsCount,
      year: month.yearMonth.year,
      month: month.yearMonth.month,
      title: month.title,
      height: month.height,
    }));
    this.scrubberTimelineHeight = this.totalViewerHeight;
  }

  async loadTimelineMonth(yearMonth: TimelineYearMonth, options?: { cancelable: boolean }): Promise<void> {
    if (this.grouping !== 'day') {
      return;
    }

    const cancelable = options?.cancelable ?? true;
    const timelineMonth = getTimelineMonthByDate(this, yearMonth);
    if (!timelineMonth) {
      return;
    }

    if (timelineMonth.loader?.executed) {
      return;
    }

    const executionStatus = await timelineMonth.loader?.execute(async (signal: AbortSignal) => {
      if (this.#personPhotos) {
        signal.throwIfAborted();
        timelineMonth.addAssets(this.#personPhotos.bucket(toISOYearMonthUTC(yearMonth), TimeBucketSize.Month), false);
      } else {
        await loadFromTimeBuckets(this, timelineMonth, this.#options, signal);
      }
    }, cancelable);
    if (executionStatus === 'LOADED') {
      updateGeometry(this, timelineMonth, { invalidateHeight: false });
      this.updateViewportProximities();
    }
  }

  upsertAssets(assets: TimelineAsset[]) {
    if (this.grouping !== 'day') {
      return;
    }

    const decorated = assets.map((asset) => this.decoratePersonStack(asset));
    for (const asset of decorated) {
      if (this.#hiddenAssetIds.has(asset.id)) {
        this.#syncHiddenAsset(asset);
      }
    }
    const notUpdated = this.#updateAssets(decorated);
    // Local Omarchy layer: nor a stack's other photos while stacks are folded (a change to one, made in the viewer or
    // by an undo, would lay it out beside its own stack)
    const notExcluded = notUpdated.filter((asset) => !this.isExcluded(asset) && !this.#folded(asset));
    this.addAssetsUpsertSegments([...notExcluded]);
  }

  /** Photos added to this album, fetched fresh a few at a time and laid out like any upsert (a big add is left to a reload). */
  async #putBack(ids: string[]) {
    if (ids.length > PUT_BACK_AT_MOST) {
      return;
    }
    const fresh: AssetResponseDto[] = [];
    for (let index = 0; index < ids.length; index += PUT_BACK_AT_ONCE) {
      const batch = await Promise.all(
        ids
          .slice(index, index + PUT_BACK_AT_ONCE)
          .map((id) => getAssetInfo({ ...authManager.params, id }).catch(() => undefined)),
      );
      fresh.push(...batch.filter((asset): asset is AssetResponseDto => !!asset));
    }
    this.upsertAssets(fresh.map((asset) => toTimelineAsset(asset)));
  }

  /** One of a stack's other photos, kept under its cover while the timeline shows stacks folded. */
  #folded(asset: TimelineAsset) {
    return !!this.#options.withStacked && !!asset.stack && asset.stack.primaryAssetId !== asset.id;
  }

  // Local Omarchy layer: assets an undo changed (lib/utils/asset-refresh), fetched fresh: what no longer belongs here
  // leaves (archived again, unfavourited on Favorites, back out of the trash on the trash page), the rest is updated in
  // place, and what now belongs comes in the way a live event would (a stack's other photos stay under its cover)
  #reconcile(assets: TimelineAsset[]) {
    if (this.grouping !== 'day') {
      return;
    }
    for (const asset of assets) {
      if (this.#hiddenAssetIds.has(asset.id)) {
        if (asset.isTrashed && !this.#options.isTrashed) {
          this.#hiddenAssets.delete(asset.id);
          this.hiddenLoadedCount = this.#hiddenAssets.size;
        } else {
          this.#syncHiddenAsset(asset);
        }
      }
    }
    // eslint-disable-next-line svelte/prefer-svelte-reactivity
    const leaving = new Set(
      assets
        .filter((asset) => this.isExcluded(asset) || (asset.isTrashed && !this.#options.isTrashed))
        .map(({ id }) => id),
    );
    this.removeAssets([...leaving]);
    const notUpdated = this.#updateAssets(assets.filter(({ id }) => !leaving.has(id)));
    this.addAssetsUpsertSegments(
      notUpdated.filter((asset) => this.canInsertAssetFromLiveEvent(asset) && !this.#folded(asset)),
    );
  }

  upsertAssetsFromLiveEvent(assets: TimelineAsset[]) {
    const notUpdated = this.#updateAssets(assets);
    const insertable = notUpdated.filter((asset) => this.canInsertAssetFromLiveEvent(asset));
    this.addAssetsUpsertSegments(insertable);
  }

  async findTimelineMonthForAsset(asset: AssetDescriptor | AssetResponseDto) {
    if (!this.isInitialized) {
      await this.initTask.waitUntilExecution();
    }

    const { id } = asset;
    let { timelineMonth } = findTimelineMonthForAssetUtil(this, id) ?? {};
    if (timelineMonth) {
      return timelineMonth;
    }

    const response = isAssetResponseDto(asset)
      ? asset
      : await queryClient.query(getAssetInfoQuery({ ...authManager.params, id })).catch(() => null);
    if (!response) {
      return;
    }

    const timelineAsset = toTimelineAsset(response);
    if (this.isExcluded(timelineAsset)) {
      return;
    }

    timelineMonth = await this.#loadTimelineMonthAtTime(
      getOrderingDate(timelineAsset, this.#options.orderBy || AssetOrderBy.TakenAt),
      { cancelable: false },
    );
    if (timelineMonth?.findAssetById({ id })) {
      return timelineMonth;
    }
  }

  async #loadTimelineMonthAtTime(yearMonth: TimelineYearMonth, options?: { cancelable: boolean }) {
    await this.loadTimelineMonth(yearMonth, options);
    return getTimelineMonthByDate(this, yearMonth);
  }

  getTimelineMonthByAssetId(assetId: string) {
    const timelineMonthInfo = findTimelineMonthForAssetUtil(this, assetId);
    return timelineMonthInfo?.timelineMonth;
  }

  // note: the `index` input is expected to be in the range [0, assetCount). This
  // value can be passed to make the method deterministic, which is mainly useful
  // for testing.
  async getRandomAsset(index?: number): Promise<TimelineAsset | undefined> {
    const randomAssetIndex = index ?? Math.floor(Math.random() * this.assetCount);

    let accumulatedCount = 0;

    let randomMonth: TimelineMonth | undefined = undefined;
    for (const month of this.months) {
      if (randomAssetIndex < accumulatedCount + month.assetsCount) {
        randomMonth = month;
        break;
      }

      accumulatedCount += month.assetsCount;
    }
    if (!randomMonth) {
      return;
    }
    await this.loadTimelineMonth(randomMonth.yearMonth, { cancelable: false });

    let randomDay: TimelineDay | undefined = undefined;
    for (const day of randomMonth.timelineDays) {
      if (randomAssetIndex < accumulatedCount + day.viewerAssets.length) {
        randomDay = day;
        break;
      }

      accumulatedCount += day.viewerAssets.length;
    }
    if (!randomDay) {
      return;
    }

    return randomDay.viewerAssets[randomAssetIndex - accumulatedCount].asset;
  }

  /** Executes callback on assets, handling moves between groups and removals due to filter criteria. */
  update(ids: string[], callback: (asset: TimelineAsset) => void) {
    if (this.grouping !== 'day') {
      // eslint-disable-next-line svelte/prefer-svelte-reactivity
      return { updated: new Set<string>(), notUpdated: new Set(ids), changedGeometry: false };
    }

    // eslint-disable-next-line svelte/prefer-svelte-reactivity
    return this.#runAssetCallback(new Set(ids), callback);
  }

  removeAssets(ids: string[]) {
    if (this.grouping !== 'day') {
      return ids;
    }

    for (const id of ids) {
      this.#hiddenAssets.delete(id);
    }
    this.hiddenLoadedCount = this.#hiddenAssets.size;

    let removedStack = false;
    // eslint-disable-next-line svelte/prefer-svelte-reactivity
    const result = this.#runAssetCallback(new Set(ids), (asset) => {
      removedStack ||= !!asset.stack;
      return { remove: true };
    });
    if (removedStack) {
      // Gallery: the photo stood for a stack in an album; the server picks which stack-mate shows next.
      this.reloadAlbumStacks();
    }
    return [...result.notUpdated];
  }

  protected upsertSegmentForAsset(asset: TimelineAsset) {
    const dateTime = getOrderingDate(asset, this.#options.orderBy || AssetOrderBy.TakenAt);
    let month = getTimelineMonthByDate(this, dateTime);

    if (!month) {
      month = new TimelineMonth(this, dateTime, 1, true, this.#options.order, this.#options.orderBy);
      this.months.push(month);
    }
    return month;
  }

  /**
  Adds assets to existing segments, creating new segments as needed.
  
  This is an internal method that assumes the provided assets are not already
  present in the timeline. For updating existing assets, use updateAssetOperation().
  */
  protected addAssetsUpsertSegments(assets: TimelineAsset[]) {
    if (this.grouping !== 'day') {
      return;
    }

    if (assets.length === 0) {
      return;
    }
    const context = new GroupInsertionCache();
    const monthCount = this.months.length;
    for (const asset of assets) {
      this.upsertSegmentForAsset(asset).addTimelineAsset(asset, context);
    }
    if (this.months.length !== monthCount) {
      this.postCreateSegments();
    }
    this.postUpsert(context);
  }

  #updateAssets(assets: TimelineAsset[]) {
    if (this.grouping !== 'day') {
      return assets;
    }

    // eslint-disable-next-line svelte/prefer-svelte-reactivity
    const cache = new Map<string, TimelineAsset>(assets.map((asset) => [asset.id, asset]));
    // eslint-disable-next-line svelte/prefer-svelte-reactivity
    const idsToUpdate = new Set(cache.keys());
    const result = this.#runAssetCallback(idsToUpdate, (asset) => void updateObject(asset, cache.get(asset.id)));
    const notUpdated: TimelineAsset[] = Array.from(result.notUpdated, (assetId) => cache.get(assetId)!);
    return notUpdated;
  }

  #runAssetCallback(ids: Set<string>, callback: (asset: TimelineAsset) => void | { remove?: boolean }) {
    if (ids.size === 0) {
      // eslint-disable-next-line svelte/prefer-svelte-reactivity
      return { updated: new Set<string>(), notUpdated: ids, changedGeometry: false };
    }
    // eslint-disable-next-line svelte/prefer-svelte-reactivity
    const changedTimelineMonths = new Set<TimelineMonth>();
    // eslint-disable-next-line svelte/prefer-svelte-reactivity
    let notUpdated = new Set(ids);
    // eslint-disable-next-line svelte/prefer-svelte-reactivity
    const updated = new Set<string>();
    const assetsToMoveSegments: MoveAsset[][] = [];
    for (const month of this.months) {
      if (notUpdated.size === 0) {
        break;
      }
      const result = month.runAssetCallback(notUpdated, callback);
      if (result.moveAssets.length > 0) {
        assetsToMoveSegments.push(result.moveAssets);
      }
      if (result.changedGeometry) {
        changedTimelineMonths.add(month);
      }
      notUpdated = setDifference(notUpdated, result.processedIds);
      for (const id of result.processedIds) {
        updated.add(id);
      }
    }
    const assetsToAdd = [];
    for (const segment of assetsToMoveSegments) {
      for (const moveAsset of segment) {
        assetsToAdd.push(moveAsset.asset);
      }
    }
    this.addAssetsUpsertSegments(assetsToAdd);
    const changedGeometry = changedTimelineMonths.size > 0;
    for (const month of changedTimelineMonths) {
      updateGeometry(this, month, { invalidateHeight: true });
    }
    if (changedGeometry) {
      this.updateViewportProximities();
    }
    return { updated, notUpdated, changedGeometry };
  }

  override refreshLayout() {
    if (this.grouping !== 'day') {
      this.bucketLayout.layout();
      this.updateViewportProximities();
      return;
    }

    for (const month of this.months) {
      updateGeometry(this, month, { invalidateHeight: true });
    }
    this.updateViewportProximities();
  }

  getFirstAsset(): TimelineAsset | undefined {
    return this.months[0]?.getFirstAsset();
  }

  async getLaterAsset(
    assetDescriptor: AssetDescriptor | AssetResponseDto,
    interval: 'asset' | 'day' | 'month' | 'year' = 'asset',
  ): Promise<TimelineAsset | undefined> {
    return await getAssetWithOffset(this, assetDescriptor, interval, 'later');
  }

  async getEarlierAsset(
    assetDescriptor: AssetDescriptor | AssetResponseDto,
    interval: 'asset' | 'day' | 'month' | 'year' = 'asset',
  ): Promise<TimelineAsset | undefined> {
    return await getAssetWithOffset(this, assetDescriptor, interval, 'earlier');
  }

  async getClosestAssetToDate(dateTime: TimelineDateTime) {
    let timelineMonth = findTimelineMonthForDate(this, dateTime);
    if (!timelineMonth) {
      // if exact match not found, find closest
      timelineMonth = findClosestTimelineMonthForDate(this.months, dateTime);
      if (!timelineMonth) {
        return;
      }
    }
    await this.loadTimelineMonth(dateTime, { cancelable: false });
    const asset = timelineMonth.findClosest(dateTime);
    if (asset) {
      return asset;
    }
    for await (const asset of this.assetsIterator({ startTimelineMonth: timelineMonth })) {
      return asset;
    }
  }

  async retrieveRange(start: AssetDescriptor, end: AssetDescriptor) {
    return retrieveRangeUtil(this, start, end);
  }

  #isExcludedByOptions(asset: TimelineAsset) {
    return (
      isMismatched(this.#options.visibility, asset.visibility) ||
      isMismatched(this.#options.isFavorite, asset.isFavorite) ||
      isMismatched(this.#options.isTrashed, asset.isTrashed) ||
      !!this.#personStacks?.isHidden(asset.id) ||
      (this.#options.tagId && asset.tags && !asset.tags.includes(this.#options.tagId)) ||
      (this.#options.assetFilter !== undefined && !this.#options.assetFilter.has(asset.id))
    );
  }

  #syncHiddenAsset(asset: TimelineAsset) {
    if (this.#hiddenAssetIds.has(asset.id) && !this.#isExcludedByOptions(asset)) {
      const existing = this.#hiddenAssets.get(asset.id);
      if (existing) {
        updateObject(existing, asset);
      } else {
        const month = getTimelineMonthByDate(this, getOrderingDate(asset, this.getOrderBy()));
        if (month?.isLoaded) {
          this.#hiddenAssets.set(asset.id, asset);
          this.hiddenLoadedCount = this.#hiddenAssets.size;
        }
      }
    } else if (this.#hiddenAssets.delete(asset.id)) {
      this.hiddenLoadedCount = this.#hiddenAssets.size;
    }
  }

  /** Local Omarchy layer: stashes an asset skipped during month load solely because it is hidden (e.g. pinned above). */
  rememberIfHidden(asset: TimelineAsset) {
    if (this.#hiddenAssetIds.has(asset.id) && !this.#isExcludedByOptions(asset)) {
      this.#hiddenAssets.set(asset.id, asset);
      this.hiddenLoadedCount = this.#hiddenAssets.size;
    }
  }

  /** Local Omarchy layer: reads a stashed hidden asset so a top strip can seed it immediately without refetching. */
  getHiddenAsset(id: string): TimelineAsset | undefined {
    return this.#hiddenAssets.get(id);
  }

  /** Drops stashed hidden assets belonging to a month that unloaded back to its server estimate. */
  forgetHiddenAssetsForMonth(yearMonth: TimelineYearMonth) {
    if (this.#hiddenAssets.size === 0) {
      return;
    }
    const orderBy = this.getOrderBy();
    let changed = false;
    for (const [id, asset] of this.#hiddenAssets) {
      const date = getOrderingDate(asset, orderBy);
      if (date.year !== yearMonth.year || date.month !== yearMonth.month) {
        continue;
      }
      this.#hiddenAssets.delete(id);
      changed = true;
    }
    if (changed) {
      this.hiddenLoadedCount = this.#hiddenAssets.size;
    }
  }

  /**
  Local Omarchy layer: hides assets rendered above the timeline (e.g. album pinned strip) from loaded and future
  months in place without reloading, and restores them cleanly when unhidden.
  */
  setHiddenAssets(ids: Iterable<string>) {
    // eslint-disable-next-line svelte/prefer-svelte-reactivity
    const next = new Set(ids);
    // eslint-disable-next-line svelte/prefer-svelte-reactivity
    const newlyHidden = new Set<string>();
    const newlyVisible: string[] = [];
    for (const id of next) {
      if (!this.#hiddenAssetIds.has(id)) {
        newlyHidden.add(id);
      }
    }
    for (const id of this.#hiddenAssetIds) {
      if (!next.has(id)) {
        newlyVisible.push(id);
      }
    }
    if (newlyHidden.size === 0 && newlyVisible.length === 0) {
      return;
    }
    this.#hiddenAssetIds = next;

    if (this.grouping !== 'day') {
      return;
    }

    if (newlyHidden.size > 0) {
      this.#runAssetCallback(newlyHidden, (asset) => {
        this.#hiddenAssets.set(asset.id, asset);
        return { remove: true };
      });
    }

    if (newlyVisible.length > 0) {
      const toRestore: TimelineAsset[] = [];
      for (const id of newlyVisible) {
        const stashed = this.#hiddenAssets.get(id);
        this.#hiddenAssets.delete(id);
        if (!stashed || this.#isExcludedByOptions(stashed)) {
          continue;
        }
        const month = getTimelineMonthByDate(this, getOrderingDate(stashed, this.getOrderBy()));
        // Only re-insert into already-loaded months; unloaded months will fetch the asset naturally on load
        // (inserting into an unloaded month would make loadFromTimeBuckets skip loading the rest of that month).
        if (month?.isLoaded) {
          toRestore.push(stashed);
        }
      }
      if (toRestore.length > 0) {
        this.upsertAssets(toRestore);
      }
    }

    this.hiddenLoadedCount = this.#hiddenAssets.size;
  }

  isExcluded(asset: TimelineAsset) {
    return this.#hiddenAssetIds.has(asset.id) || this.#isExcludedByOptions(asset);
  }

  canInsertAssetFromLiveEvent(asset: TimelineAsset) {
    if (this.isExcluded(asset)) {
      return false;
    }
    // Gallery: Space-scoped timelines are scoped the same way upstream's album/person ones are,
    // so a live socket asset must not be inserted into them either.
    if (
      this.#options.albumId ||
      this.#options.personId ||
      this.#options.personIds?.length ||
      this.#options.timelineAlbumId ||
      this.#options.spaceId ||
      this.#options.timelineSpaceId
    ) {
      return false;
    }
    if (this.#options.userId && !this.#options.withPartners && asset.ownerId !== this.#options.userId) {
      return false;
    }
    return true;
  }

  getAssetOrder() {
    return this.#options.order ?? AssetOrder.Desc;
  }

  decoratePersonStack(asset: TimelineAsset) {
    return this.#personStacks?.decorate(asset) ?? asset;
  }

  personStackMembers(stackId: string): Set<string> | undefined {
    const group = this.#personStacks?.groups.get(stackId);
    // eslint-disable-next-line svelte/prefer-svelte-reactivity -- immutable membership snapshot
    return group ? new Set(group.members.map(({ id }) => id)) : undefined;
  }

  setPersonStackExpanded(stackId: string, expanded: boolean) {
    if (expanded) {
      this.#personStacks?.expanded.add(stackId);
    } else {
      this.#personStacks?.expanded.delete(stackId);
    }
  }

  /** A direct link can open a folded child: next/previous still follows the visible timeline. */
  navigationAsset(asset: AssetDescriptor | AssetResponseDto): AssetDescriptor | AssetResponseDto {
    const index = this.#personStacks;
    return index?.isHidden(asset.id) ? { id: index.byAsset.get(asset.id)!.representativeId } : asset;
  }

  /** Recompute after curation, so removing a representative promotes another matching photo. */
  refreshPersonStacks() {
    if ((!this.#options.groupPersonStacks && !this.#options.personPhotoSearch) || this.#destroyed) {
      return false;
    }
    clearTimeout(this.#personReload);
    this.#personReload = setTimeout(() => {
      if (!this.#destroyed) {
        void this.initTask.reset().then(() => this.#init(this.#options));
      }
    }, 150);
    return true;
  }

  getOrderBy() {
    return this.#options.orderBy ?? AssetOrderBy.TakenAt;
  }

  protected postCreateSegments(): void {
    this.months.sort((a, b) => {
      return a.yearMonth.year === b.yearMonth.year
        ? b.yearMonth.month - a.yearMonth.month
        : b.yearMonth.year - a.yearMonth.year;
    });
  }

  protected postUpsert(context: GroupInsertionCache): void {
    for (const group of context.existingTimelineDays) {
      group.sortAssets(this.#options.order);
    }

    for (const timelineMonth of context.bucketsWithNewTimelineDays) {
      timelineMonth.sortTimelineDays();
    }

    for (const month of context.updatedBuckets) {
      month.sortTimelineDays();
      updateGeometry(this, month, { invalidateHeight: true });
    }
    this.updateViewportProximities();
  }
}
