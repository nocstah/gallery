<script lang="ts">
  import { isMarqueeActive, marqueeSelect } from '#lib/actions/marquee-select.ts';
  import AssetViewerEvents from '#lib/components/AssetViewerEvents.svelte';
  import Thumbnail from '#lib/components/assets/thumbnail/Thumbnail.svelte';
  import Month from '#lib/components/timeline/Month.svelte';
  import Scrubber from '#lib/components/timeline/Scrubber.svelte';
  import TimelineAssetViewer from '#lib/components/timeline/TimelineAssetViewer.svelte';
  import TimelineBeginning from '#lib/components/timeline/TimelineBeginning.svelte';
  import TimelineGroupingControl from '#lib/components/timeline/TimelineGroupingControl.svelte';
  import TimelineRepresentativeBuckets from '#lib/components/timeline/TimelineRepresentativeBuckets.svelte';
  import TimelineKeyboardActions from '#lib/components/timeline/actions/TimelineKeyboardActions.svelte';
  import { focusAsset } from '#lib/components/timeline/actions/focus-actions.ts';
  import HotModuleReload from '#lib/elements/HotModuleReload.svelte';
  import Portal from '#lib/elements/Portal.svelte';
  import Skeleton from '#lib/elements/Skeleton.svelte';
  import { albumPins } from '#lib/gallery/album-pins.svelte.ts';
  import { onScrubberKey } from '#lib/gallery/timeline/scrubber-keys.ts';
  import { retryOnAnimationFrames, scrollTimelineToTemporalAnchor } from '#lib/gallery/timeline/timeline-anchor.ts';
  import type { AssetMultiSelectManager } from '#lib/managers/asset-multi-select-manager.svelte.ts';
  import { assetViewerManager } from '#lib/managers/asset-viewer-manager.svelte.ts';
  import { authManager } from '#lib/managers/auth-manager.svelte.ts';
  import { eventManager } from '#lib/managers/event-manager.svelte.ts';
  import { stackExpandManager } from '#lib/managers/stack-expand-manager.svelte.ts';
  import { attachThumbnailZoom, thumbnailZoomManager } from '#lib/managers/thumbnail-zoom-manager.svelte.ts';
  import { timelineHeading, type TimelineHeadingSource } from '#lib/managers/timeline-heading.svelte.ts';
  import { isIntersecting } from '#lib/managers/timeline-manager/internal/intersection-support.svelte.ts';
  import type { TimelineDay } from '#lib/managers/timeline-manager/timeline-day.svelte.ts';
  import { TimelineManager } from '#lib/managers/timeline-manager/timeline-manager.svelte.ts';
  import type { TimelineMonth } from '#lib/managers/timeline-manager/timeline-month.svelte.ts';
  import type {
    TimelineAsset,
    TimelineGrouping,
    TimelineManagerOptions,
    TimelineTemporalAnchor,
    ViewportTopMonth,
  } from '#lib/managers/timeline-manager/types.ts';
  import { assetsSnapshot } from '#lib/managers/timeline-manager/utils.svelte.ts';
  import { getAssetInfoQuery } from '#lib/queries/asset.query.ts';
  import { queryClient } from '#lib/queries/client.ts';
  import { keyboardManager } from '#lib/stores/keyboard-manager.svelte.ts';
  import { mediaQueryManager } from '#lib/stores/media-query-manager.svelte.ts';
  import { lang } from '#lib/stores/preferences.store.ts';
  import { sidebarModeStore } from '#lib/stores/sidebar-mode.svelte.ts';
  import { sidebarStore } from '#lib/stores/sidebar.svelte.ts';
  import { markTimelineColumn } from '#lib/theme/chrome.svelte.ts';
  import { isAssetViewerRoute, navigate } from '#lib/utils/navigation.ts';
  import { markRevealed, takeReveal, takeRevealClick, type Reveal } from '#lib/utils/reveal.ts';
  import { getTimes, toTimelineAsset, type ScrubberListener } from '#lib/utils/timeline-util.ts';
  import type { ActivatableTimelineBucket } from '#lib/utils/timeline-zoom-navigation.ts';
  import {
    AssetVisibility,
    type AlbumResponseDto,
    type AssetResponseDto,
    type PersonResponseDto,
    type UserResponseDto,
  } from '@immich/sdk';
  import { DateTime } from 'luxon';
  import { onDestroy, onMount, tick, untrack, type Snippet } from 'svelte';
  import type { UpdatePayload } from 'vite';
  import { afterNavigate, beforeNavigate } from '$app/navigation';
  import { page } from '$app/state';

  interface Props {
    isSelectionMode?: boolean;
    singleSelect?: boolean;
    /** `true` if this asset grid is responds to navigation events; if `true`, then look at the
    `AssetViewingStore.gridScrollTarget` and load and scroll to the asset specified, and
    additionally, update the page location/url with the asset as the timeline is scrolled */
    enableRouting: boolean;
    timelineManager?: TimelineManager;
    options?: TimelineManagerOptions;
    assetInteraction: AssetMultiSelectManager;
    withStacked?: boolean;
    showArchiveIcon?: boolean;
    isShared?: boolean;
    album?: AlbumResponseDto;
    albumUsers?: UserResponseDto[];
    person?: PersonResponseDto;
    spaceId?: string;
    /**
    The shared space this timeline belongs to, mirroring what the surface hands
    `SelectionToolbar`. Forwarded to the asset viewer so single-photo actions can be gated the
    same way the multi-select bar gates them (#889).
    */
    space?: { id: string; canWrite: boolean };
    onSelect?: (asset: TimelineAsset) => void;
    onEscape?: () => void;
    onScroll?: (scrollTop: number) => void;
    onTimelineBucketActivate?: (bucket: ActivatableTimelineBucket) => void;
    /** Local Omarchy layer: a page's own action on each period's card in the Years and Months overviews */
    bucketAction?: Snippet<[ActivatableTimelineBucket & { count: number }]>;
    grouping?: TimelineGrouping;
    onGroupingChange?: (grouping: TimelineGrouping) => void;
    temporalAnchor?: TimelineTemporalAnchor;
    onTemporalAnchorResolved?: () => void;
    /** Local Omarchy layer: reports the month at the top of the viewport (drives TimelineWorkspaces). */
    onViewportMonthChange?: (month: ViewportTopMonth) => void;
    /**
    Local Omarchy layer: the one bar keeps this timeline's month in view as a heading beside the page's title
    (managers/timeline-heading); false for a timeline that is not the page's own (the map's photo panel).
    */
    barHeading?: boolean;
    /** Local Omarchy layer: the timeline ends where it begins (TimelineBeginning: Photos', an album's, a person's, a
    Space's own, unfiltered) */
    beginning?: boolean;
    /** Local Omarchy layer: asset ids rendered above the grid (e.g. album pinned strip) and omitted below */
    leadingAssetIds?: string[];
    /** Local Omarchy layer: album id for pin badges when the route withholds full album viewer actions (space albums) */
    pinnedAlbumId?: string;
    /** Local Omarchy layer: resolves tiles rendered in the top slot (e.g. pinned photos) not yet loaded in months */
    fallbackAssetFor?: (id: string) => TimelineAsset | undefined;
    children?: Snippet;
    empty?: Snippet;
    customThumbnailLayout?: Snippet<[TimelineAsset]>;
    onThumbnailClick?: (
      asset: TimelineAsset,
      timelineManager: TimelineManager,
      timelineDay: TimelineDay,
      onClick: (
        timelineManager: TimelineManager,
        assets: TimelineAsset[],
        groupTitle: string,
        asset: TimelineAsset,
      ) => void,
    ) => void;
  }

  let {
    isSelectionMode = false,
    singleSelect = false,
    enableRouting,
    timelineManager: boundTimelineManager = $bindable(),
    options,
    assetInteraction,
    withStacked = false,
    showArchiveIcon = false,
    isShared = false,
    album,
    albumUsers = [],
    person,
    spaceId,
    space,
    onSelect = () => {},
    onEscape = () => assetInteraction.clear(),
    onScroll,
    onTimelineBucketActivate,
    bucketAction,
    grouping = 'day',
    onGroupingChange,
    temporalAnchor,
    onTemporalAnchorResolved,
    onViewportMonthChange,
    barHeading = true,
    beginning = false,
    leadingAssetIds,
    pinnedAlbumId,
    fallbackAssetFor,
    children,
    empty,
    customThumbnailLayout,
    onThumbnailClick,
  }: Props = $props();

  const timelineManager = new TimelineManager();
  boundTimelineManager = timelineManager;
  onDestroy(() => timelineManager.destroy());
  $effect.pre(() => {
    timelineManager.setHiddenAssets?.(leadingAssetIds ?? []);
  });
  $effect(() => options && void timelineManager.updateOptions(options));

  const onAssetReturn = async (asset: AssetResponseDto) => {
    timelineManager.upsertAssets([toTimelineAsset(asset)]);
    assetViewerManager.setAsset(
      await queryClient.query(getAssetInfoQuery({ ...authManager.params, id: asset.id, spaceId })),
    );
    await navigate({ targetRoute: 'current', assetId: asset.id });
  };

  let scrollableElement: HTMLElement | undefined = $state();
  let invisible = $state(true);
  // The percentage of scroll through the month that is currently intersecting the top boundary of the viewport.
  // Note: There may be multiple months visible within the viewport at any given time.
  let viewportTopMonthScrollPercent = $state(0);
  // The timeline month intersecting the top position of the viewport
  let viewportTopMonth: ViewportTopMonth = $state(undefined);
  $effect(() => onViewportMonthChange?.(viewportTopMonth));
  // Overall scroll percentage through the entire timeline (0-1)
  let timelineScrollPercent: number = $state(0);
  let scrubberWidth = $state(0);

  const hasNoChronologicalAssets = $derived(timelineManager.isInitialized && timelineManager.assetCount === 0);
  const isEmpty = $derived(
    hasNoChronologicalAssets && (timelineManager.hiddenLoadedCount ?? 0) === 0 && (leadingAssetIds?.length ?? 0) === 0,
  );
  const activePinnedAlbumId = $derived(pinnedAlbumId ?? album?.id);
  const maxMd = $derived(mediaQueryManager.maxMd);
  const usingMobileDevice = $derived(mediaQueryManager.pointerCoarse);
  const activeGrouping = $derived(options?.grouping ?? timelineManager.grouping ?? grouping);

  // Local Omarchy layer: while it shows a plain grid of days, the bar keeps this timeline's month in view as a heading
  // beside the page's title (managers/timeline-heading, layouts/UserPageLayout); Photos keeps its own heading
  const headingSource: TimelineHeadingSource = {
    get timelineManager() {
      return timelineManager;
    },
    get month() {
      return viewportTopMonth;
    },
    get onGrouping() {
      return onGroupingChange;
    },
  };
  $effect(() => {
    if (!barHeading || activeGrouping !== 'day' || !timelineManager.isInitialized || hasNoChronologicalAssets) {
      return;
    }
    return timelineHeading.show(headingSource);
  });
  // Suspend layout transitions the instant the grouping changes — before the day/grouped views swap.
  // Otherwise the outgoing day thumbnails play their scale-out exit animation (a delayed "collapse to
  // the inside") because updateOptions() only sets suspendTransitions from a post-render effect, after
  // the exit transition has already been created. $effect.pre runs before that DOM update;
  // updateOptions() clears the flag again once the reload settles.
  let lastActiveGrouping = activeGrouping;
  $effect.pre(() => {
    if (activeGrouping === lastActiveGrouping) {
      return;
    }

    lastActiveGrouping = activeGrouping;
    timelineManager.suspendTransitions = true;
  });
  // Local Omarchy layer: nor while a phone's sidebar drawer is open, which it stood over (its AI inbox row)
  const drawerOpen = $derived(sidebarModeStore.layout === 'overlay' && sidebarStore.isOpen);
  const showMobileGroupingControl = $derived(
    Boolean(onGroupingChange) &&
      (maxMd || usingMobileDevice) &&
      !isSelectionMode &&
      !assetInteraction.selectionActive &&
      !assetViewerManager.isViewing &&
      !drawerOpen,
  );

  // Local Omarchy layer: the base row height is scaled by the thumbnail zoom (Shift+wheel / Ctrl+wheel / pinch,
  // + - 0, the header slider). A zoom keeps the month in view, and the place within it, on screen.
  let lastZoom: number | undefined;
  $effect(() => {
    thumbnailZoomManager.mode = maxMd ? 'narrow' : 'desktop';
    const zoom = thumbnailZoomManager.scale;
    const dayLabels = thumbnailZoomManager.dayLabels;
    const layoutOptions = maxMd
      ? {
          rowHeight: Math.round(100 * zoom),
          headerHeight: dayLabels ? 32 : 0,
        }
      : {
          rowHeight: Math.round(235 * zoom),
          headerHeight: dayLabels ? 48 : 0,
        };
    const anchor = untrack(() =>
      lastZoom !== undefined && lastZoom !== zoom && viewportTopMonth && typeof viewportTopMonth === 'object'
        ? { month: viewportTopMonth, percent: viewportTopMonthScrollPercent }
        : undefined,
    );
    lastZoom = zoom;
    // the day groups glide to their new places on a delay while the tiles in them resize at once, so mid-zoom
    // rows drew over each other; a zoom moves them straight there, as a window resize does
    untrack(() => (timelineManager.suspendTransitions = true));
    timelineManager.setLayoutOptions(layoutOptions);
    if (anchor) {
      requestAnimationFrame(() => {
        const month = timelineManager.months.find(
          ({ yearMonth: { year, month } }) => year === anchor.month.year && month === anchor.month.month,
        );
        if (month) {
          scrollToSegmentPercentage(month.top, month.height, anchor.percent);
        }
      });
    }
  });

  $effect(() => {
    if (scrollableElement) {
      return attachThumbnailZoom(scrollableElement);
    }
  });

  // Local Omarchy layer: stack badges expand in place against this timeline (stack-expand-manager)
  $effect(() => {
    const manager = timelineManager;
    // eslint-disable-next-line @typescript-eslint/no-unused-expressions -- reset expansions when this query reloads
    manager.reloadToken;
    if (withStacked) {
      // untracked: reset touches the manager's own reactive maps, which must not re-trigger this
      untrack(() => stackExpandManager.reset(manager));
    }
  });

  // Local Omarchy layer: the tile spacing can change without the row height changing (Compact), and
  // setLayoutOptions only relayouts on row/header/gap changes - so relayout when the spacing moves.
  let lastSpacing: number | undefined;
  $effect(() => {
    const spacing = timelineManager.justifiedLayoutOptions?.spacing;
    untrack(() => {
      if (lastSpacing !== undefined && spacing !== lastSpacing) {
        timelineManager.suspendTransitions = true;
        timelineManager.refreshLayout();
      }
      lastSpacing = spacing;
    });
  });

  $effect(() => {
    timelineManager.scrollableElement = scrollableElement;
  });

  $effect(() => {
    if (
      !temporalAnchor ||
      !timelineManager.isInitialized ||
      timelineManager.grouping !== activeGrouping ||
      timelineManager.hasEmptyViewport
    ) {
      return;
    }

    const anchor = temporalAnchor;

    return retryOnAnimationFrames(async (_frame, isCancelled) => {
      await tick();
      if (
        isCancelled() ||
        temporalAnchor !== anchor ||
        !timelineManager.isInitialized ||
        timelineManager.grouping !== activeGrouping ||
        timelineManager.hasEmptyViewport
      ) {
        return true;
      }

      if (!scrollTimelineToTemporalAnchor(timelineManager, anchor)) {
        return false;
      }
      onTemporalAnchorResolved?.();
      return true;
    }, 120);
  });

  const getAssetPosition = (assetId: string, timelineMonth: TimelineMonth) =>
    timelineMonth.findAssetAbsolutePosition(assetId);

  const scrollToAssetPosition = (assetId: string, timelineMonth: TimelineMonth) => {
    const position = getAssetPosition(assetId, timelineMonth);

    if (!position) {
      return;
    }

    // Need to update window positions/intersections because <Portal> may have
    // gone from invisible to visible.
    timelineManager.updateSlidingWindow();

    const assetTop = position.top;
    const assetBottom = position.top + position.height;
    const visibleTop = timelineManager.visibleWindow.top;
    const visibleBottom = timelineManager.visibleWindow.bottom;

    // Check if the asset is already at least partially visible in the viewport
    if (isIntersecting(assetTop, assetBottom, visibleTop, visibleBottom)) {
      return;
    }

    const currentTop = timelineManager.scrollTop;
    const viewportHeight = visibleBottom - visibleTop;

    // Calculate the minimum scroll needed to bring the asset into view.
    // Compare two alignment strategies and choose whichever requires less scroll distance:
    // 1. Align asset top with viewport top
    // 2. Align asset bottom with viewport bottom

    // Option 1: Scroll so the top of the asset is at the top of the viewport
    const scrollToAlignTop = assetTop;
    const distanceToAlignTop = Math.abs(scrollToAlignTop - currentTop);

    // Option 2: Scroll so the bottom of the asset is at the bottom of the viewport
    const scrollToAlignBottom = assetBottom - viewportHeight;
    const distanceToAlignBottom = Math.abs(scrollToAlignBottom - currentTop);

    // Choose whichever option requires the minimum scroll distance
    const scrollTarget = distanceToAlignTop < distanceToAlignBottom ? scrollToAlignTop : scrollToAlignBottom;

    timelineManager.scrollTo(scrollTarget);
  };

  const scrollAndLoadAsset = async (assetId: string) => {
    try {
      // This flag prevents layout deferral to fix scroll positioning issues.
      // When layouts are deferred and we scroll to an asset at the end of the timeline,
      // we can calculate the asset's position, but the scrollableElement's scrollHeight
      // hasn't been updated yet to reflect the new layout. This creates a mismatch that
      // breaks scroll positioning. By disabling layout deferral in this case, we maintain
      // the performance benefits of deferred layouts while still supporting deep linking
      // to assets at the end of the timeline.
      timelineManager.isScrollingOnLoad = true;
      const timelineMonth = await timelineManager.findTimelineMonthForAsset({ id: assetId });
      if (!timelineMonth) {
        return false;
      }
      scrollToAssetPosition(assetId, timelineMonth);
      return true;
    } finally {
      timelineManager.isScrollingOnLoad = false;
    }
  };

  const scrollToAsset = (asset: TimelineAsset) => {
    if (leadingAssetIds?.includes(asset.id)) {
      timelineManager.scrollTo(0);
      return true;
    }
    const timelineMonth = timelineManager.getTimelineMonthByAssetId(asset.id);
    if (!timelineMonth) {
      return false;
    }
    scrollToAssetPosition(asset.id, timelineMonth);
    return true;
  };

  export const scrollAfterNavigate = async () => {
    if (timelineManager.viewportHeight === 0 || timelineManager.viewportWidth === 0) {
      // this can happen if you do the following navigation order
      // /photos?at=<id>, /photos/<id>, https://example.com, browser back, browser back
      const rect = scrollableElement?.getBoundingClientRect();
      if (rect) {
        timelineManager.viewportHeight = rect.height;
        timelineManager.viewportWidth = rect.width;
      }
    }
    const scrollTarget = assetViewerManager.gridScrollTarget?.at;
    // Local Omarchy layer: Show in Photos (utils/reveal) came here to select a photo
    const reveal = takeReveal(scrollTarget);
    const isLeadingTarget = !!scrollTarget && !!leadingAssetIds?.includes(scrollTarget);
    const scrolled = scrollTarget ? (isLeadingTarget ? true : await scrollAndLoadAsset(scrollTarget)) : false;
    if (isLeadingTarget) {
      timelineManager.scrollTo(0);
    } else if (!scrolled && !temporalAnchor) {
      // Gallery (#625): a pending temporal anchor owns the scroll position; running this fallback while it is pending
      // lands the user at lastVisibleScrollTop (0 on a fresh mount) before the anchor resolves.
      timelineManager.scrollTo(scrollTarget ? lastVisibleScrollTop : 0);
    }

    invisible = false;

    if (scrolled && scrollTarget) {
      await tick();
      focusAsset(scrollTarget);
      if (reveal) {
        await selectRevealed(reveal);
      }
    }
  };

  // Local Omarchy layer: the photo Show in Photos came for is selected, ready to act on; one folded under its stack's
  // cover is laid out first by expanding that stack in place, so the selection is never the cover in its stead
  const selectRevealed = async ({ at, select, stackId }: Reveal) => {
    const find = () => timelineManager.getTimelineMonthByAssetId(select)?.findAssetById({ id: select });
    if (!find() && stackId && !stackExpandManager.isExpanded(stackId)) {
      await stackExpandManager.toggle(stackId, at);
      await tick();
    }
    const asset = find();
    if (!asset) {
      return;
    }
    assetInteraction.clear();
    assetInteraction.selectAsset(asset);
    assetInteraction.setAssetSelectionStart(asset);
    markRevealed(asset.id);
    // the stack laid out beside its cover can push the photo along: bring the photo itself into view
    scrollToAsset(asset);
    await tick();
    focusAsset(select);
  };

  // note: only modified once in afterNavigate()
  let initialLoadWasAssetViewer: boolean | null = null;
  // only modified in beforeNavigate()
  let hasNavigatedToOrFromAssetViewer: boolean = false;
  // The layout sets `display: none` on this subtree while the viewer is open.
  // Browsers drop the scroll offset of a hidden element.
  let lastVisibleScrollTop = 0;

  const setTopSectionHeight = (height: number) => {
    if (!assetViewerManager.isViewing) {
      timelineManager.topSectionHeight = height;
    }
  };

  // beforeNavigate is only called AFTER a svelte route has already been loaded
  // and a new route is being navigated to. It will never be called on direct
  // navigations by the browser.
  beforeNavigate(({ from, to, shallow, type }) => {
    if (shallow && type === 'goto') return;

    timelineManager.suspendTransitions = true;
    const isNavigatingToAssetViewer = isAssetViewerRoute(to);
    const isNavigatingFromAssetViewer = isAssetViewerRoute(from);
    hasNavigatedToOrFromAssetViewer = isNavigatingToAssetViewer !== isNavigatingFromAssetViewer;
  });

  // Tracks whether afterNavigate has fired for this Timeline instance. If the
  // component is re-mounted after the triggering navigation has already completed
  // (e.g., a parent conditionally swaps Timeline back in after a goto()),
  // afterNavigate won't fire for the new instance, so onMount has to handle
  // the visibility transition itself as a fallback.
  let afterNavigateFired = false;

  // afterNavigate is only called after navigation to a new URL, {complete} will resolve
  // after successful navigation.
  afterNavigate(({ complete, shallow, type }) => {
    if (shallow && type === 'goto') return;

    afterNavigateFired = true;
    void complete.finally(() => {
      const isAssetViewerPage = isAssetViewerRoute(page);

      // Set initial load state only once - if initialLoadWasAssetViewer is null, then
      // this is a direct browser navigation.
      const isDirectNavigation = initialLoadWasAssetViewer === null;
      if (isDirectNavigation) {
        initialLoadWasAssetViewer = isAssetViewerPage && !hasNavigatedToOrFromAssetViewer;
      }

      void scrollAfterNavigate();
    });
  });

  const updateIsScrolling = () => (timelineManager.scrolling = true);

  // note: don't throttle, debounch, or otherwise do this function async - it causes flicker
  onMount(() => {
    scrollableElement?.focus({ preventScroll: true });
    if (!enableRouting) {
      invisible = false;
      return;
    }
    // Fallback: when Timeline re-mounts after its triggering navigation has
    // already completed (conditional parent render + goto), afterNavigate
    // doesn't fire for this instance. Run scrollAfterNavigate manually on the
    // next microtask so visibility is restored and scroll-to-asset still
    // happens for direct /photos/<id> navigations.
    void tick().then(() => {
      if (!afterNavigateFired && invisible) {
        void scrollAfterNavigate();
      }
    });
  });

  const scrollToSegmentPercentage = (segmentTop: number, segmentHeight: number, timelineMonthScrollPercent: number) => {
    const topOffset = segmentTop;
    const maxScrollPercent = timelineManager.maxScrollPercent;
    const delta = segmentHeight * timelineMonthScrollPercent;
    const scrollToTop = (topOffset + delta) * maxScrollPercent;

    timelineManager.scrollTo(scrollToTop);
  };

  // note: don't throttle, debounce, or otherwise make this function async - it causes flicker
  // this function scrolls the timeline to the specified month group and offset, based on scrubber interaction
  const onScrub: ScrubberListener = (scrubberData) => {
    const { scrubberMonth, overallScrollPercent, scrubberMonthScrollPercent } = scrubberData;

    const leadIn = scrubberMonth === 'lead-in';
    const leadOut = scrubberMonth === 'lead-out';
    const noMonth = !scrubberMonth;

    if (noMonth || timelineManager.limitedScroll) {
      // edge case - scroll limited due to size of content, must adjust - use use the overall percent instead
      const maxScroll = timelineManager.maxScrollPercent;
      const offset = maxScroll * overallScrollPercent * timelineManager.totalViewerHeight;
      timelineManager.scrollTo(offset);
    } else if (leadIn) {
      scrollToSegmentPercentage(0, timelineManager.topSectionHeight, scrubberMonthScrollPercent);
    } else if (leadOut) {
      scrollToSegmentPercentage(
        timelineManager.topSectionHeight + timelineManager.bodySectionHeight,
        timelineManager.bottomSectionHeight,
        scrubberMonthScrollPercent,
      );
    } else {
      const timelineMonth = timelineManager.months.find(
        ({ yearMonth: { year, month } }) => year === scrubberMonth.year && month === scrubberMonth.month,
      );
      if (!timelineMonth) {
        return;
      }
      scrollToSegmentPercentage(timelineMonth.top, timelineMonth.height, scrubberMonthScrollPercent);
    }
  };

  // note: don't throttle, debounce, or otherwise make this function async - it causes flicker
  const handleTimelineScroll = () => {
    if (!scrollableElement) {
      return;
    }
    if (!assetViewerManager.isViewing) {
      lastVisibleScrollTop = scrollableElement.scrollTop;
    }

    if (timelineManager.limitedScroll) {
      // edge case - scroll limited due to size of content, must adjust -  use the overall percent instead
      const maxScroll = timelineManager.maxScroll;

      timelineScrollPercent = Math.min(1, timelineManager.scrollTop / maxScroll);
      viewportTopMonth = undefined;
      viewportTopMonthScrollPercent = 0;
    } else {
      timelineScrollPercent = 0;

      let top = timelineManager.scrollTop;
      let maxScrollPercent = timelineManager.maxScrollPercent;

      const monthsLength = timelineManager.months.length;
      for (let i = -1; i < monthsLength + 1; i++) {
        let timelineMonth: ViewportTopMonth;
        let timelineMonthHeight: number;
        if (i === -1) {
          // lead-in
          timelineMonth = 'lead-in';
          timelineMonthHeight = timelineManager.topSectionHeight;
        } else if (i === monthsLength) {
          // lead-out
          timelineMonth = 'lead-out';
          timelineMonthHeight = timelineManager.bottomSectionHeight;
        } else {
          timelineMonth = timelineManager.months[i].yearMonth;
          timelineMonthHeight = timelineManager.months[i].height;
        }

        let next = top - timelineMonthHeight * maxScrollPercent;
        // instead of checking for < 0, add a little wiggle room for subpixel resolution
        if (next < -1 && timelineMonth) {
          viewportTopMonth = timelineMonth;

          // allowing next to be at least 1 may cause percent to go negative, so ensure positive percentage
          viewportTopMonthScrollPercent = Math.max(0, top / (timelineMonthHeight * maxScrollPercent));

          // compensate for lost precision/rounding errors advance to the next bucket, if present
          if (viewportTopMonthScrollPercent > 0.9999 && i + 1 < monthsLength - 1) {
            viewportTopMonth = timelineManager.months[i + 1].yearMonth;
            viewportTopMonthScrollPercent = 0;
          }
          break;
        }
        top = next;
      }
    }
  };

  const handleSelectAsset = (asset: TimelineAsset) => {
    if (!timelineManager.albumAssets.has(asset.id)) {
      assetInteraction.selectAsset(asset);
    }
  };

  let lastAssetMouseEvent: TimelineAsset | null = $state(null);

  const handleSelectAssetCandidates = (asset: TimelineAsset | null) => {
    if (asset) {
      void selectAssetCandidates(asset);
    }
    lastAssetMouseEvent = asset;
  };

  const handleGroupSelect = (timelineDay: TimelineDay, assets: TimelineAsset[]) => {
    const group = timelineDay.groupTitle;
    if (assetInteraction.selectedGroup.has(group)) {
      assetInteraction.removeGroupFromMultiselectGroup(group);
      for (const asset of assets) {
        assetInteraction.removeAssetFromMultiselectGroup(asset.id);
      }
    } else {
      assetInteraction.addGroupToMultiselectGroup(group);
      for (const asset of assets) {
        handleSelectAsset(asset);
      }
    }

    assetInteraction.selectAll =
      timelineManager.assetCount + (timelineManager.hiddenLoadedCount ?? 0) === assetInteraction.assets.length;
  };

  const onSelectAssets = async (asset: TimelineAsset) => {
    if (!asset) {
      return;
    }
    onSelect(asset);

    const rangeSelection = assetInteraction.candidates.length > 0;
    const deselect = assetInteraction.hasSelectedAsset(asset.id);

    // Select/deselect already loaded assets
    if (deselect) {
      for (const candidate of assetInteraction.candidates) {
        assetInteraction.removeAssetFromMultiselectGroup(candidate.id);
      }
      assetInteraction.removeAssetFromMultiselectGroup(asset.id);
    } else {
      for (const candidate of assetInteraction.candidates) {
        handleSelectAsset(candidate);
      }
      handleSelectAsset(asset);
    }

    assetInteraction.clearCandidates();

    if (assetInteraction.startAsset && rangeSelection) {
      const startBucket = timelineManager.getTimelineMonthByAssetId(assetInteraction.startAsset.id);
      const endBucket = timelineManager.getTimelineMonthByAssetId(asset.id);

      if (!startBucket || !endBucket) {
        return;
      }

      const timelineMonths = timelineManager.months;
      const startBucketIndex = timelineMonths.indexOf(startBucket);
      const endBucketIndex = timelineMonths.indexOf(endBucket);

      if (startBucketIndex === -1 || endBucketIndex === -1) {
        return;
      }

      const rangeStartIndex = Math.min(startBucketIndex, endBucketIndex);
      const rangeEndIndex = Math.max(startBucketIndex, endBucketIndex);

      // Select/deselect assets in range (start,end)
      for (let index = rangeStartIndex + 1; index < rangeEndIndex; index++) {
        const timelineMonth = timelineMonths[index];
        await timelineManager.loadTimelineMonth(timelineMonth.yearMonth);
        for (const monthAsset of timelineMonth.assetsIterator()) {
          if (deselect) {
            assetInteraction.removeAssetFromMultiselectGroup(monthAsset.id);
          } else {
            handleSelectAsset(monthAsset);
          }
        }
      }

      // Update date group selection in range [start,end]
      for (let index = rangeStartIndex; index <= rangeEndIndex; index++) {
        const timelineMonth = timelineMonths[index];

        // Split month group into day groups and check each group
        for (const timelineDay of timelineMonth.timelineDays) {
          const timelineDayTitle = timelineDay.groupTitle;
          if (timelineDay.getAssets().every((a) => assetInteraction.hasSelectedAsset(a.id))) {
            assetInteraction.addGroupToMultiselectGroup(timelineDayTitle);
          } else {
            assetInteraction.removeGroupFromMultiselectGroup(timelineDayTitle);
          }
        }
      }
    }

    assetInteraction.setAssetSelectionStart(deselect ? null : asset);
  };

  const selectAssetCandidates = async (endAsset: TimelineAsset) => {
    if (!keyboardManager.shift || isMarqueeActive()) {
      return;
    }

    const startAsset = assetInteraction.startAsset;
    if (!startAsset) {
      return;
    }

    const assets = assetsSnapshot(await timelineManager.retrieveRange(startAsset, endAsset));
    assetInteraction.setAssetSelectionCandidates(assets);
  };

  $effect(() => {
    if (!lastAssetMouseEvent) {
      assetInteraction.clearCandidates();
    }
  });

  $effect(() => {
    if (!keyboardManager.shift) {
      assetInteraction.clearCandidates();
    }
  });

  $effect(() => {
    if (keyboardManager.shift && lastAssetMouseEvent && !isMarqueeActive()) {
      void selectAssetCandidates(lastAssetMouseEvent);
    }
  });

  $effect(() => {
    if (!(assetViewerManager.asset && assetViewerManager.isViewing)) {
      return;
    }

    const { localDateTime } = getTimes(assetViewerManager.asset.fileCreatedAt, DateTime.local().offset / 60);
    void timelineManager.loadTimelineMonth({ year: localDateTime.year, month: localDateTime.month });
  });

  const assetSelectHandler = (
    timelineManager: TimelineManager,
    asset: TimelineAsset,
    assetsInTimelineDay: TimelineAsset[],
    groupTitle: string,
  ) => {
    void onSelectAssets(asset);

    // Check if all assets are selected in a group to toggle the group selection's icon
    let selectedAssetsInGroupCount = assetsInTimelineDay.filter(({ id }) =>
      assetInteraction.hasSelectedAsset(id),
    ).length;

    // if all assets are selected in a group, add the group to selected group
    if (selectedAssetsInGroupCount === assetsInTimelineDay.length) {
      assetInteraction.addGroupToMultiselectGroup(groupTitle);
    } else {
      assetInteraction.removeGroupFromMultiselectGroup(groupTitle);
    }

    assetInteraction.selectAll =
      timelineManager.assetCount + (timelineManager.hiddenLoadedCount ?? 0) === assetInteraction.assets.length;
  };

  const _onClick = (
    timelineManager: TimelineManager,
    assets: TimelineAsset[],
    groupTitle: string,
    asset: TimelineAsset,
  ) => {
    // Local Omarchy layer: Show in Photos' selection gives way to a plain click (utils/reveal)
    if (!isSelectionMode && takeRevealClick(assetInteraction, keyboardManager.shift)) {
      void navigate({ targetRoute: 'current', assetId: asset.id });
      return;
    }
    if (isSelectionMode || assetInteraction.selectionActive || (!singleSelect && keyboardManager.shift)) {
      assetSelectHandler(timelineManager, asset, assets, groupTitle);
      return;
    }
    void navigate({ targetRoute: 'current', assetId: asset.id });
  };
</script>

<HotModuleReload
  onAfterUpdate={() => {
    const asset = page.url.searchParams.get('at');
    if (asset) {
      assetViewerManager.gridScrollTarget = { at: asset };
    }
    void scrollAfterNavigate();
  }}
  onBeforeUpdate={(payload: UpdatePayload) => {
    const timelineUpdate = payload.updates.some((update) => update.path.endsWith('Timeline.svelte'));
    if (timelineUpdate) {
      timelineManager.destroy();
    }
  }}
/>

<AssetViewerEvents {onAssetReturn} />

<!-- Local Omarchy layer: the grouping and the page's way to change it, for O (the Years overview and back) -->
<TimelineKeyboardActions
  scrollToAsset={(asset) => scrollToAsset(asset) ?? false}
  {timelineManager}
  {assetInteraction}
  {onEscape}
  {album}
  {isSelectionMode}
  {leadingAssetIds}
  {fallbackAssetFor}
  grouping={activeGrouping}
  onGrouping={onGroupingChange}
/>

{#if timelineManager.months.length > 0}
  <Scrubber
    {timelineManager}
    height={timelineManager.viewportHeight}
    timelineTopOffset={timelineManager.topSectionHeight}
    timelineBottomOffset={timelineManager.bottomSectionHeight}
    {timelineScrollPercent}
    {viewportTopMonthScrollPercent}
    {viewportTopMonth}
    {onScrub}
    bind:scrubberWidth
    onScrubKeyDown={(evt) => onScrubberKey(evt, scrollableElement, keyboardManager.shift)}
  />
{/if}

<!-- Right margin MUST be equal to the width of scrubber -->
<!-- Local Omarchy layer: and none where no scrubber is drawn (the Years and Months overviews), whose grid keeps the
     page's own gutter at its right edge instead of the width the day view's scrubber left behind -->
<!-- Local Omarchy layer: use:marqueeSelect draws a drag-selection box over the grid (lib/actions/marquee-select.ts);
     photos carried to To do, Villa or QR in the sidebar leave it as after their keys (TimelineKeyboardActions) -->
<!-- Local Omarchy layer: use:markTimelineColumn marks the column and row the grid stands in, for the glass chrome
     (lib/theme/chrome.svelte.ts) -->
<section
  use:marqueeSelect={{
    assetInteraction,
    enabled: !singleSelect && !assetViewerManager.isViewing,
    draggable: !isSelectionMode,
    assetFor: (id) => timelineManager.getTimelineMonthByAssetId(id)?.findAssetById({ id }) ?? fallbackAssetFor?.(id),
    locked: (id) => timelineManager.albumAssets.has(id),
    onSidebarDrop: ({ archived }) => {
      if (archived.length > 0) {
        timelineManager.update(archived, (asset) => (asset.visibility = AssetVisibility.Archive));
        eventManager.emit('AssetsArchive', archived);
      }
    },
  }}
  id="asset-grid"
  use:markTimelineColumn
  class={['h-full scrollbar-hidden overflow-y-auto outline-none', { 'm-0': isEmpty }, { 'ms-0': !isEmpty }]}
  style:margin-inline-end={(usingMobileDevice || timelineManager.months.length === 0 ? 0 : scrubberWidth) + 'px'}
  tabindex="-1"
  bind:clientHeight={timelineManager.viewportHeight}
  bind:clientWidth={timelineManager.viewportWidth}
  bind:this={scrollableElement}
  onscroll={() => (
    handleTimelineScroll(),
    timelineManager.updateSlidingWindow(),
    updateIsScrolling(),
    onScroll?.(scrollableElement?.scrollTop ?? 0)
  )}
>
  <section id="virtual-timeline" class:invisible style:height={timelineManager.domHeight + 'px'}>
    <!-- `z-index` is load-bearing: this section and every month layer below are transform-positioned,
         so each is its own stacking context at `z-index: auto` and painting order falls back to DOM
         order — the months would cover anything this section overflows downwards. Header overlays that
         hang below it (the person page's name-suggestion dropdown, #878) were painted under the
         day-title row and lost its clicks; their own z-index can't help, being trapped in here. -->
    <section
      bind:clientHeight={null, setTopSectionHeight}
      class:invisible
      data-testid="timeline-top-section"
      style:position="absolute"
      style:left="0"
      style:right="0"
      style:transform={`translate3d(0,${timelineManager.renderOffset}px,0)`}
      style:z-index="1"
    >
      {@render children?.()}
      {#if isEmpty}
        <!-- (optional) empty placeholder -->
        {@render empty?.()}
      {/if}
    </section>

    {#if activeGrouping !== 'day'}
      <!-- Local Omarchy layer: the Years and Months overviews as the archive's shape (utils/period-grid) -->
      <TimelineRepresentativeBuckets
        grouping={activeGrouping}
        buckets={timelineManager.timelineBuckets}
        visibleWindow={timelineManager.visibleWindow}
        renderOffset={timelineManager.renderOffset}
        locale={$lang}
        disabled={isSelectionMode || assetInteraction.selectionActive}
        {onTimelineBucketActivate}
        {bucketAction}
        onRequestCovers={(timeBuckets) => void timelineManager.bucketLayout.loadCovers(timeBuckets)}
        grid={timelineManager.periodGrid}
        topOffset={timelineManager.topSectionHeight}
      />
    {/if}
    <!-- Keyed on the month object, not its year-month: a reload rebuilds every month, so the month DOM remounts
         instead of patching, which on rapid filter changes left stale months overlapping the new results. -->
    {#each hasNoChronologicalAssets || activeGrouping !== 'day' ? [] : timelineManager.months as timelineMonth (timelineMonth)}
      {const isInOrNearViewport = $derived(timelineMonth.isInOrNearViewport)}
      {const absoluteHeight = $derived(timelineMonth.top + timelineManager.renderOffset)}

      {#if !timelineMonth.isLoaded}
        <div
          data-testid="timeline-month-skeleton"
          style:height={timelineMonth.height + 'px'}
          style:position="absolute"
          style:transform={`translate3d(0,${absoluteHeight}px,0)`}
          style:width="100%"
        >
          <Skeleton {invisible} height={timelineMonth.height} title={timelineMonth.title} />
        </div>
      {:else if isInOrNearViewport}
        <div
          class="timeline-month"
          style:height={timelineMonth.height + 'px'}
          style:position="absolute"
          style:transform={`translate3d(0,${absoluteHeight}px,0)`}
          style:width="100%"
        >
          <Month
            {assetInteraction}
            {customThumbnailLayout}
            {singleSelect}
            {timelineMonth}
            manager={timelineManager}
            onTimelineDaySelect={handleGroupSelect}
          >
            {#snippet thumbnail({ asset, position, timelineDay, groupIndex, monthMark })}
              {const isAssetSelectionCandidate = $derived(assetInteraction.hasSelectionCandidate(asset.id))}
              {const isAssetSelected = $derived(
                assetInteraction.hasSelectedAsset(asset.id) || timelineManager.albumAssets.has(asset.id),
              )}
              {const isAssetDisabled = $derived(timelineManager.albumAssets.has(asset.id))}
              <!-- Local Omarchy layer: a grid of favourites only (Favorites, the favourites filter) leaves the
                   heart off its tiles: on every one it would say nothing -->
              <Thumbnail
                showStackedIcon={withStacked}
                showFavoriteIcon={options?.isFavorite !== true}
                pinned={!!activePinnedAlbumId && albumPins.has(activePinnedAlbumId, asset.id)}
                {showArchiveIcon}
                {asset}
                {albumUsers}
                {groupIndex}
                {monthMark}
                onClick={(asset) => {
                  if (typeof onThumbnailClick === 'function') {
                    onThumbnailClick(asset, timelineManager, timelineDay, _onClick);
                  } else {
                    _onClick(timelineManager, timelineDay.getAssets(), timelineDay.groupTitle, asset);
                  }
                }}
                onSelect={() => {
                  if (isSelectionMode || assetInteraction.selectionActive) {
                    assetSelectHandler(timelineManager, asset, timelineDay.getAssets(), timelineDay.groupTitle);
                    return;
                  }
                  void onSelectAssets(asset);
                }}
                onMouseEvent={() => handleSelectAssetCandidates(asset)}
                onPreview={isSelectionMode || assetInteraction.selectionActive
                  ? (asset) => void navigate({ targetRoute: 'current', assetId: asset.id })
                  : undefined}
                selected={isAssetSelected}
                selectionCandidate={isAssetSelectionCandidate}
                disabled={isAssetDisabled}
                thumbnailWidth={position.width}
                thumbnailHeight={position.height}
              />
            {/snippet}
          </Month>
        </div>
      {/if}
    {/each}
    <!-- spacer for leadout -->
    <div
      data-testid="timeline-leadout"
      style:height={timelineManager.bottomSectionHeight + 'px'}
      style:position="absolute"
      style:left="0"
      style:right="0"
      style:transform={`translate3d(0,${timelineManager.topSectionHeight + timelineManager.bodySectionHeight + timelineManager.renderOffset}px,0)`}
    >
      {#if beginning && activeGrouping === 'day' && !hasNoChronologicalAssets}
        <TimelineBeginning manager={timelineManager} />
      {/if}
    </div>
  </section>
</section>

{#if showMobileGroupingControl}
  <div
    class="pointer-events-none fixed inset-x-0 bottom-[calc(env(safe-area-inset-bottom)+1rem)] z-20 flex justify-center px-4 md:hidden"
    data-testid="timeline-mobile-grouping-control-shell"
  >
    <TimelineGroupingControl
      class="pointer-events-auto"
      variant="floating"
      grouping={activeGrouping}
      onGroupingChange={(nextGrouping) => onGroupingChange?.(nextGrouping)}
    />
  </div>
{/if}

<Portal target="body">
  {#if assetViewerManager.isViewing}
    <TimelineAssetViewer
      bind:invisible
      {timelineManager}
      {withStacked}
      {isShared}
      {album}
      {person}
      {spaceId}
      {space}
      {leadingAssetIds}
    />
  {/if}
</Portal>

<style>
  #asset-grid {
    contain: strict;
    scrollbar-width: none;
  }

  .timeline-month {
    contain: layout size paint;
    transform-style: flat;
    backface-visibility: hidden;
    transform-origin: center center;
  }
</style>
