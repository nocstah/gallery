<script lang="ts">
  import ActionMenuItem from '#lib/components/ActionMenuItem.svelte';
  import OnEvents from '#lib/components/OnEvents.svelte';
  import SmartAlbumModal from '#lib/components/curator/SmartAlbumModal.svelte';
  import ActiveFiltersBar from '#lib/components/filter-panel/active-filters-bar.svelte';
  import FilterPanel from '#lib/components/filter-panel/filter-panel.svelte';
  import {
    ALL_FILTER_SECTIONS,
    buildFilterContext,
    clearFilters,
    createFilterState,
    getActiveFilterCount,
    loadFilterCollapsed,
    type FilterPanelConfig,
    type FilterState,
  } from '#lib/components/filter-panel/filter-panel.ts';
  import FilterToolbar from '#lib/components/filter-panel/filter-toolbar.svelte';
  import UserPageLayout from '#lib/components/layouts/UserPageLayout.svelte';
  import MemoryCard from '#lib/components/memories/MemoryCard.svelte';
  import EmptyState from '#lib/components/omarchy/EmptyState.svelte';
  import SmartSearchResults from '#lib/components/search/smart-search-results.svelte';
  import ButtonContextMenu from '#lib/components/shared-components/context-menu/ButtonContextMenu.svelte';
  import AssetSelectControlBar from '#lib/components/timeline/AssetSelectControlBar.svelte';
  import SelectionGroup from '#lib/components/timeline/SelectionGroup.svelte';
  import TileContextMenu from '#lib/components/timeline/TileContextMenu.svelte';
  import Timeline from '#lib/components/timeline/Timeline.svelte';
  import TimelineMonthHeading from '#lib/components/timeline/TimelineMonthHeading.svelte';
  import TimelineOverviewSwitch from '#lib/components/timeline/TimelineOverviewSwitch.svelte';
  import TimelineWorkspaces from '#lib/components/timeline/TimelineWorkspaces.svelte';
  import DeleteAssetsAction from '#lib/components/timeline/actions/DeleteAssetsAction.svelte';
  import DownloadAction from '#lib/components/timeline/actions/DownloadAction.svelte';
  import LinkLivePhotoAction from '#lib/components/timeline/actions/LinkLivePhotoAction.svelte';
  import RotateAction from '#lib/components/timeline/actions/RotateAction.svelte';
  import SelectAllAction from '#lib/components/timeline/actions/SelectAllAction.svelte';
  import SetVisibilityAction from '#lib/components/timeline/actions/SetVisibilityAction.svelte';
  import SpecialAlbumAction from '#lib/components/timeline/actions/SpecialAlbumAction.svelte';
  import ArchiveAction from '#lib/gallery/actions/ArchiveAction.svelte';
  import FavoriteAction from '#lib/gallery/actions/FavoriteAction.svelte';
  import { vaultEdition } from '#lib/gallery/edition.ts';
  import { curatorOffers } from '#lib/gallery/libraries/library-context.svelte.ts';
  import LibraryViewFilter from '#lib/gallery/library-view/LibraryViewFilter.svelte';
  import {
    keepSpacesLoaded,
    libraryViewChips,
    libraryViewOptions,
    libraryViewShown,
  } from '#lib/gallery/library-view/library-view.svelte.ts';
  import { countEnabledActions, countMoveLibraryTargets } from '#lib/gallery/menu/menu-counts.ts';
  import MoveToActions from '#lib/gallery/moves/MoveToActions.svelte';
  import RemoveFromSpaceButton from '#lib/gallery/space-remove/RemoveFromSpaceButton.svelte';
  import { getTimelineTopVisibleAnchor } from '#lib/gallery/timeline/timeline-anchor.ts';
  import { assetMultiSelectManager } from '#lib/managers/asset-multi-select-manager.svelte.ts';
  import { authManager } from '#lib/managers/auth-manager.svelte.ts';
  import { registerSelectionContext } from '#lib/managers/command-context-manager.svelte.ts';
  import { globalSearchManager } from '#lib/managers/global-search-manager.svelte.ts';
  import { memoryManager } from '#lib/managers/memory-manager.svelte.ts';
  import { nearestMonth, parseMonthJumpParam, type MonthJump } from '#lib/managers/month-jump.ts';
  import { offeredSpecialAlbums } from '#lib/managers/special-albums.svelte.ts';
  import { thumbnailZoomManager } from '#lib/managers/thumbnail-zoom-manager.svelte.ts';
  import { monthInView } from '#lib/managers/timeline-heading.svelte.ts';
  import { TimelineManager } from '#lib/managers/timeline-manager/timeline-manager.svelte.ts';
  import type {
    TimelineAsset,
    TimelineGrouping,
    TimelineTemporalAnchor,
    ViewportTopMonth,
  } from '#lib/managers/timeline-manager/types.ts';
  import SearchAddAllToCollectionModal from '#lib/modals/SearchAddAllToCollectionModal.svelte';
  import { createQuery } from '#lib/queries/client.ts';
  import { searchMemoriesQuery } from '#lib/queries/memory.query.ts';
  import { Route } from '#lib/route.ts';
  import { getAssetBulkActions } from '#lib/services/asset.service.ts';
  import type { SearchTerms } from '#lib/services/search.service.ts';
  import { getStackBulkActions } from '#lib/services/stack.service.ts';
  import { lang, searchIncludeArchived } from '#lib/stores/preferences.store.ts';
  import { getAssetMediaUrl, memoryLaneTitle } from '#lib/utils.ts';
  import { type OnLink, type OnUnlink } from '#lib/utils/actions.ts';
  import { curator, curatorIsMine, type SmartAlbum } from '#lib/utils/curator.ts';
  import { openFileUploadDialog } from '#lib/utils/file-uploader.ts';
  import { resolveFilterNames } from '#lib/utils/filter-name-resolution.ts';
  import { filterStateToSearchTerms } from '#lib/utils/filter-search-terms.ts';
  import {
    buildPhotosTimelineOptions,
    getPhotosPersonFilterId,
    getPhotosPersonFilterThumbnailUrl,
    handlePhotosRemoveFilter,
  } from '#lib/utils/photos-filter-options.ts';
  import {
    removeSearchResults,
    selectAllSearchResults,
    updateSearchResults,
  } from '#lib/utils/search-result-selection.ts';
  import {
    buildSearchablePageUrl,
    getSearchablePageFilterState,
    getSearchablePageState,
  } from '#lib/utils/searchable-page-search.ts';
  import {
    buildSmartSearchFacetKey,
    buildSmartSearchFacetsParams,
    mapSmartSearchFacetsToFilterSuggestions,
  } from '#lib/utils/space-search.ts';
  import { getAltText } from '#lib/utils/thumbnail-util.ts';
  import { toTimelineAsset } from '#lib/utils/timeline-util.ts';
  import {
    getTimelineBucketZoomTarget,
    getTimelineManagerTimeBuckets,
    type ActivatableTimelineBucket,
  } from '#lib/utils/timeline-zoom-navigation.ts';
  import { consumeTypedSearchNamesInto } from '#lib/utils/typed-search/typed-search-name-cache.ts';
  import {
    AssetTypeEnum,
    AssetVisibility,
    SearchSuggestionType,
    getFilterSuggestions,
    getSearchSuggestions,
    searchSmartFacets,
    type AssetResponseDto,
    type SmartSearchFacetsResponseDto,
  } from '@immich/sdk';
  import { ActionButton, CommandPaletteDefaultProvider, Icon, ImageCarousel, modalManager } from '@immich/ui';
  import { mdiDotsVertical, mdiFilterOutline, mdiTelevisionPlay } from '@mdi/js';
  import { DateTime } from 'luxon';
  import { untrack } from 'svelte';
  import { t } from 'svelte-i18n';
  import { SvelteMap } from 'svelte/reactivity';
  import { goto } from '$app/navigation';
  import { page } from '$app/state';

  let timelineManager = $state<TimelineManager>() as TimelineManager;

  // Filter state
  const initialSearchState = getSearchablePageState(page.url);
  const initialFilterState = getSearchablePageFilterState(page.url);
  let filters = $state<FilterState>({
    ...createFilterState(),
    dateAfter: undefined,
    dateBefore: undefined,
    selectedYear: undefined,
    selectedMonth: undefined,
    ...initialFilterState,
    sortOrder: initialSearchState.sortOrder,
  });
  let filtersBeforePanelChange: FilterState = {
    ...createFilterState(),
    dateAfter: undefined,
    dateBefore: undefined,
    selectedYear: undefined,
    selectedMonth: undefined,
    ...initialFilterState,
    sortOrder: initialSearchState.sortOrder,
  };
  let timelineGrouping = $state<TimelineGrouping>('day');
  let viewportMonth = $state<ViewportTopMonth>(undefined);
  let temporalAnchor = $state<TimelineTemporalAnchor | undefined>();
  let committedQuery = $state(initialSearchState.query);
  // Plain, not $state: the URL effect must depend on page.url alone, so recording a URL as handled from a click
  // handler never re-runs it (#1386).
  let lastHandledSearchState = `${initialSearchState.query}:${initialSearchState.sortOrder}:${page.url.search}`;
  let isLoading = $state(false);
  const showSearchResults = $derived(committedQuery.trim().length > 0);
  // Loaded smart search results. The timeline (and its TimelineManager) is unmounted while
  // these are showing, so the multi-select toolbar acts on this array instead (#908).
  let searchResults = $state<AssetResponseDto[]>([]);
  // Local Omarchy layer: the right-click menu's lookup, in the search results or the timeline
  const findMenuAsset = (id: string) => {
    if (showSearchResults) {
      const found = searchResults.find((asset) => asset.id === id);
      return found ? toTimelineAsset(found) : undefined;
    }
    return timelineManager?.getTimelineMonthByAssetId(id)?.findAssetById({ id });
  };
  // Bumped to force a re-run of the search (undo-delete restores the removed assets).
  let searchReloadToken = $state(0);
  // #1041: same trick for the timeline. Adding photos to a space the caller has hidden from their
  // own timeline changes what the server returns, but the mounted TimelineManager has already
  // cached its buckets and `updateOptions` no-ops on unchanged options — so the assets sit there
  // until the page remounts. Bumping this key remounts Timeline, which builds a fresh manager.
  //
  // Deliberately a remount rather than `timelineManager.removeAssets(assetIds)`: an asset that ALSO
  // reaches a space the caller still shows must stay (§3, "another visible path wins"), and
  // deciding that client-side is exactly the in-memory simulation the preview endpoint had to
  // abandon for disagreeing with reality (§8.1 of the hide-from-timeline design doc).
  let timelineReloadToken = $state(0);
  // #1248: Both / Personal / Spaces, the one remembered filter (gallery/library-view); the spaces list it reads stays
  // loaded while the page is open
  keepSpacesLoaded();
  const options = $derived({
    ...buildPhotosTimelineOptions(filters, authManager.user.id),
    ...libraryViewOptions(),
    // Local Omarchy layer: the header's Expand stacks toggle shows every photo of a stack
    withStacked: !thumbnailZoomManager.expandStacks,
    grouping: timelineGrouping,
  });
  $effect(() => {
    filtersBeforePanelChange = filters;
  });
  let personNames = new SvelteMap<string, string>();
  let tagNames = new SvelteMap<string, string>();
  // Album/owner chips have no suggestions feeder and no session-cached name (a shared link and a
  // reload both arrive with nothing), so they are resolved by id, once, on demand — otherwise the
  // chip renders a raw UUID.
  let albumNames = new SvelteMap<string, string>();
  let ownerNames = new SvelteMap<string, string>();
  consumeTypedSearchNamesInto(page.url.pathname + page.url.search, personNames, tagNames);
  $effect(() => {
    void resolveFilterNames(filters, { albumNames, ownerNames });
  });
  $effect(() => globalSearchManager.registerSearchablePageFilters(() => filters));
  let smartFacets = $state<SmartSearchFacetsResponseDto>();
  let smartFacetKey = $state('');
  let smartFacetInFlight:
    | {
        key: string;
        controller: AbortController;
        promise: Promise<SmartSearchFacetsResponseDto | undefined>;
      }
    | undefined;

  const timelineBuckets = $derived(getTimelineManagerTimeBuckets(timelineManager));
  const smartFacetBuckets = $derived(showSearchResults ? (smartFacets?.timeBuckets ?? []) : timelineBuckets);
  const smartFacetTotal = $derived(showSearchResults ? smartFacets?.total : undefined);

  const loadPhotoFilterSuggestions = async (nextFilters: FilterState) => {
    const context = buildFilterContext(nextFilters);
    const response = await getFilterSuggestions({
      personIds: nextFilters.personIds.length > 0 ? nextFilters.personIds : undefined,
      country: nextFilters.country,
      state: nextFilters.state,
      city: nextFilters.city,
      make: nextFilters.make,
      model: nextFilters.model,
      lensModel: nextFilters.lensModel,
      ownerId: nextFilters.ownerId,
      tagIds: nextFilters.tagIds.length > 0 ? nextFilters.tagIds : undefined,
      rating: nextFilters.rating,
      mediaType:
        nextFilters.mediaType === 'all'
          ? undefined
          : nextFilters.mediaType === 'image'
            ? AssetTypeEnum.Image
            : AssetTypeEnum.Video,
      isFavorite: nextFilters.isFavorite,
      isNotInAlbum: nextFilters.isNotInAlbum === true ? true : undefined,
      isInAlbum: nextFilters.isInAlbum === true ? true : undefined,
      takenAfter: context?.takenAfter,
      takenBefore: context?.takenBefore,
      withSharedSpaces: true,
    });
    const mappedPeople = response.people.map((p) => ({
      id: getPhotosPersonFilterId(p),
      name: p.name,
      thumbnailUrl: getPhotosPersonFilterThumbnailUrl(p),
    }));
    for (const p of response.people) {
      personNames.set(getPhotosPersonFilterId(p), p.name);
    }
    for (const t of response.tags) {
      tagNames.set(t.id, t.value);
    }
    return {
      countries: response.countries,
      cameraMakes: response.cameraMakes,
      tags: response.tags.map((t) => ({ id: t.id, name: t.value })),
      people: mappedPeople,
      ratings: response.ratings,
      mediaTypes: response.mediaTypes,
      hasUnnamedPeople: response.hasUnnamedPeople,
      hasFavorites: response.hasFavorites,
      hasAssetsInAlbum: response.hasAssetsInAlbum,
      hasAssetsNotInAlbum: response.hasAssetsNotInAlbum,
    };
  };

  async function loadPhotoSmartFacets(nextFilters: FilterState): Promise<SmartSearchFacetsResponseDto | undefined> {
    const query = committedQuery.trim();
    if (!query) {
      return undefined;
    }

    const withSharedSpaces = true;
    const key = buildSmartSearchFacetKey({ query, filters: nextFilters, withSharedSpaces, language: $lang });
    if (smartFacets && smartFacetKey === key) {
      return smartFacets;
    }
    if (smartFacetInFlight?.key === key) {
      return smartFacetInFlight.promise;
    }

    smartFacetInFlight?.controller.abort();
    const controller = new AbortController();

    const promise = searchSmartFacets(
      {
        smartSearchFacetsDto: buildSmartSearchFacetsParams({
          query,
          filters: nextFilters,
          withSharedSpaces,
          language: $lang,
        }),
      },
      { signal: controller.signal },
    )
      .then((result) => {
        if (smartFacetInFlight?.key === key && !controller.signal.aborted) {
          smartFacets = result;
          smartFacetKey = key;
        }
        return result;
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          console.error('Failed to fetch smart search facets:', error);
        }
        return smartFacets;
      })
      .finally(() => {
        if (smartFacetInFlight?.key === key) {
          smartFacetInFlight = undefined;
        }
      });

    smartFacetInFlight = { key, controller, promise };
    return promise;
  }

  const normalProviders: NonNullable<FilterPanelConfig['providers']> = {
    cities: (country, context) =>
      getSearchSuggestions({
        $type: SearchSuggestionType.City,
        country,
        ...context,
        withSharedSpaces: true,
      }),
    cameraModels: (make, context) =>
      getSearchSuggestions({
        $type: SearchSuggestionType.CameraModel,
        make,
        ...context,
        withSharedSpaces: true,
      }),
  };

  const filterConfig: FilterPanelConfig = {
    sections: [...ALL_FILTER_SECTIONS],
    suggestionsProvider: async (nextFilters: FilterState) => {
      if (!showSearchResults) {
        return loadPhotoFilterSuggestions(nextFilters);
      }

      const facets = await loadPhotoSmartFacets(nextFilters);
      if (!facets) {
        // #910: never resolve with a fabricated empty response — the panel cannot tell it apart from a
        // genuinely empty library and would hide every section. Rejecting lets the panel keep the last
        // good facets.
        throw new Error('smart-search facets unavailable');
      }

      for (const p of facets.people) {
        personNames.set(getPhotosPersonFilterId(p), p.name);
      }
      for (const t of facets.tags) {
        tagNames.set(t.id, t.value);
      }
      return mapSmartSearchFacetsToFilterSuggestions(facets);
    },
    // #910: no baseline in query mode. A second concurrent facet request would abort the in-flight
    // one (single `smartFacetInFlight` slot) and then clobber `smartFacets`, which feeds the
    // timeline and the result count. `undefined` means "don't hide anything here" — see spec §4.5.
    baselineProvider: async () => (showSearchResults ? undefined : loadPhotoFilterSuggestions(createFilterState())),
    providers: {
      ...normalProviders,
      cities: async (country, context) => {
        if (!showSearchResults) {
          return normalProviders.cities?.(country, context) ?? [];
        }
        const query = committedQuery.trim();
        if (!query) {
          return [];
        }
        const facets = await searchSmartFacets({
          smartSearchFacetsDto: buildSmartSearchFacetsParams({
            query,
            filters: { ...filters, country },
            withSharedSpaces: true,
            language: $lang,
          }),
        });
        return facets.cities;
      },
      cameraModels: async (make, context) => {
        if (!showSearchResults) {
          return normalProviders.cameraModels?.(make, context) ?? [];
        }
        const query = committedQuery.trim();
        if (!query) {
          return [];
        }
        const facets = await searchSmartFacets({
          smartSearchFacetsDto: buildSmartSearchFacetsParams({
            query,
            filters: { ...filters, make },
            withSharedSpaces: true,
            language: $lang,
          }),
        });
        return facets.cameraModels;
      },
    },
  };

  const hasActiveFilters = $derived(getActiveFilterCount(filters) > 0 || showSearchResults);
  // #1248: the library view shows while browsing (a text search spans every photo) once a space is on the timeline;
  // narrowing by it is no empty library either
  const showLibraryView = $derived(libraryViewShown() && !showSearchResults);
  const libraryViewActive = $derived(showLibraryView && !!libraryViewOptions().libraryView);
  const pinnedChips = $derived(libraryViewActive ? libraryViewChips() : []);
  const isNarrowed = $derived(hasActiveFilters || !!libraryViewOptions().libraryView);

  // Filter-panel collapse is driven here so a header filter button can reclaim the panel's space.
  let filterCollapsed = $state(loadFilterCollapsed(true)); // local Omarchy layer: the timeline leads
  const totalAssetCount = $derived(timelineManager?.assetCount ?? 0);

  const handleAddAllToCollection = () => {
    const query = committedQuery.trim();
    // Replay the active filters (and free-text query, if any) against search so the collector can
    // page every matching id. Non-query mode mirrors buildPhotosTimelineOptions' partner/shared-space
    // scoping so the collected set matches the timeline.
    // Local Omarchy layer: a search showing archived photos ("Include archived") adds them too
    const terms: SearchTerms = {
      ...filterStateToSearchTerms(filters),
      visibility: query && $searchIncludeArchived ? undefined : AssetVisibility.Timeline,
    };
    if (query) {
      terms.query = query;
    } else {
      // #1248: what the library view narrows the timeline to
      Object.assign(terms, { withSharedSpaces: true, ...libraryViewOptions() });
    }
    void modalManager.show(SearchAddAllToCollectionModal, {
      terms,
      total: showSearchResults ? (smartFacetTotal ?? 0) : totalAssetCount,
      smartSearchEnabled: !!query,
      language: $lang,
    });
  };
  // Local Omarchy layer: save the search as a smart album (Curator keeps the album filled), or, opened from a smart
  // album's "Edit search" (?smart=<id>), change the search behind it; Curator's, so only for Curator's owner
  // (curatorIsMine), who alone is offered Save as smart album and whose ?smart= alone is asked about, and only where this
  // library's Curator keeps smart albums (gallery/libraries)
  const smartAlbums = $derived(curatorIsMine() && curatorOffers('smart'));
  const smartEditingId = $derived(Number(page.url.searchParams.get('smart')) || undefined);
  let smartEditing = $state<SmartAlbum>();
  $effect(() => {
    const id = smartEditingId;
    smartEditing = undefined;
    if (id && smartAlbums) {
      curator
        .smartGet(id)
        .then((found) => (smartEditing = found))
        .catch(() => {});
    }
  });
  const handleSaveSmart = async () => {
    const query = committedQuery.trim();
    const url = new URL(page.url.href);
    url.searchParams.delete('smart');
    const parts = [
      query && query[0].toUpperCase() + query.slice(1),
      ...filters.personIds.map((id) => personNames.get(id)),
      ...filters.tagIds.map((id) => tagNames.get(id)),
      filters.city ?? filters.country,
      filters.selectedYear,
    ].filter(Boolean);
    const saved = await modalManager.show(SmartAlbumModal, {
      rule: {
        search: { ...filterStateToSearchTerms(filters) },
        query: query || null,
        filters: { url: url.pathname + url.search },
      },
      suggestedName: parts.join(' · ') || $t('smart_album'),
      editing: smartEditing,
    });
    if (saved) {
      await goto(`/albums/${saved.album_id}`);
    }
  };
  // Use the timeline's *loaded* result (for the current options) rather than a bare
  // `assetCount === 0`: clearing a filter that had 0 results would otherwise flip this true
  // for a tick (stale count, reload pending), unmounting the filter panel and dropping focus.
  const isTimelineEmpty = $derived(!!timelineManager?.isEmptyForOptions(options) && !isNarrowed);

  let selectedAssets = $derived(assetMultiSelectManager.assets);
  let isLinkActionAvailable = $derived.by(() => {
    const isLivePhoto = selectedAssets.length === 1 && !!selectedAssets[0].livePhotoVideoId;
    const isLivePhotoCandidate =
      selectedAssets.length === 2 &&
      selectedAssets.some((asset) => asset.isImage) &&
      selectedAssets.some((asset) => asset.isVideo);

    return assetMultiSelectManager.isAllUserOwned && (isLivePhoto || isLivePhotoCandidate);
  });

  const handleLink: OnLink = ({ still, motion }) => {
    timelineManager.removeAssets([motion.id]);
    timelineManager.upsertAssets([still]);
  };

  const handleUnlink: OnUnlink = ({ still, motion }) => {
    timelineManager.upsertAssets([motion]);
    timelineManager.upsertAssets([still]);
  };

  const handleSetVisibility = (assetIds: string[]) => {
    if (showSearchResults) {
      removeSearchResults(searchResults, assetIds);
    } else {
      timelineManager.removeAssets(assetIds);
    }
    assetMultiSelectManager.clear();
  };

  // While search results are showing, the timeline is unmounted — bulk actions have to mutate
  // the result list instead of the TimelineManager (#908).
  const handleFavorite = (ids: string[], isFavorite: boolean) => {
    if (showSearchResults) {
      updateSearchResults(searchResults, ids, (asset) => (asset.isFavorite = isFavorite));
      return;
    }
    timelineManager.update(ids, (asset) => (asset.isFavorite = isFavorite));
  };

  const handleArchive = (ids: string[], visibility: AssetVisibility) => {
    if (showSearchResults) {
      // Local Omarchy layer: with archived photos left out of the results ("Include archived" off), what is archived
      // (Archive, To do, Villa) leaves them, as it leaves the timeline
      if (visibility === AssetVisibility.Archive && !$searchIncludeArchived) {
        removeSearchResults(searchResults, ids);
        return;
      }
      updateSearchResults(searchResults, ids, (asset) => (asset.visibility = visibility));
      return;
    }
    timelineManager.update(ids, (asset) => (asset.visibility = visibility));
  };

  // Only fires for a space the emitter knows the caller has hidden; a normal add leaves the
  // timeline alone, so the common path costs nothing. While search results are showing the
  // Timeline is unmounted (#908) and will build a fresh manager when it comes back anyway.
  const handleSpaceAddAssets = ({ hiddenFromMyTimeline }: { hiddenFromMyTimeline?: boolean }) => {
    // #1248: under the Personal or Spaces view an add to any space changes what the timeline holds
    if ((hiddenFromMyTimeline || !!libraryViewOptions().libraryView) && !showSearchResults) {
      timelineReloadToken++;
    }
  };

  const handleAssetDelete = (assetIds: string[]) => {
    if (showSearchResults) {
      removeSearchResults(searchResults, assetIds);
      return;
    }
    timelineManager.removeAssets(assetIds);
  };

  const handleUndoDelete = (assets: TimelineAsset[]) => {
    if (showSearchResults) {
      // Undo hands back TimelineAssets; the results list holds full AssetResponseDtos, so
      // re-running the search is how they come back.
      searchReloadToken++;
      return;
    }
    timelineManager.upsertAssets(assets);
  };

  registerSelectionContext({
    getAssets: () => assetMultiSelectManager.assets,
    clearSelection: () => assetMultiSelectManager.clear(),
    canAddToAlbum: () => true,
    canAddToSpace: () => true,
    getOnFavorite: () => (showSearchResults || timelineManager ? handleFavorite : undefined),
    getOnArchive: () => (showSearchResults || timelineManager ? handleArchive : undefined),
    getOnDelete: () => (showSearchResults || timelineManager ? handleAssetDelete : undefined),
    getOnUndoDelete: () => (showSearchResults || timelineManager ? handleUndoDelete : undefined),
  });

  function clearSearch() {
    isLoading = false;
    const nextUrl = buildSearchablePageUrl(page.url, '', filters.sortOrder, filters);
    if (!nextUrl) {
      return;
    }
    void goto(nextUrl, { replace: true, reset: false });
  }

  function syncFilterUrl(nextFilters: FilterState) {
    const currentSearchState = getSearchablePageState(page.url);
    const sortOrder =
      !committedQuery.trim() && nextFilters.sortOrder === 'desc' && !currentSearchState.hasExplicitSort
        ? 'relevance'
        : nextFilters.sortOrder;
    const nextUrl = buildSearchablePageUrl(page.url, committedQuery, sortOrder, nextFilters);
    if (!nextUrl || nextUrl === page.url.pathname + page.url.search) {
      return;
    }
    const url = new URL(nextUrl, page.url.href);
    const nextSearchState = getSearchablePageState(url);
    lastHandledSearchState = `${nextSearchState.query}:${nextSearchState.sortOrder}:${url.search}`;
    void goto(nextUrl, { replace: true, reset: false });
  }

  function handleFiltersChange(nextFilters: FilterState) {
    const temporalChanged =
      nextFilters.dateAfter !== filtersBeforePanelChange.dateAfter ||
      nextFilters.dateBefore !== filtersBeforePanelChange.dateBefore ||
      nextFilters.selectedYear !== filtersBeforePanelChange.selectedYear ||
      nextFilters.selectedMonth !== filtersBeforePanelChange.selectedMonth;

    if (temporalChanged) {
      temporalAnchor = undefined;
    }

    syncFilterUrl(nextFilters);
  }

  function handleTimelineBucketActivate(bucket: ActivatableTimelineBucket) {
    if (assetMultiSelectManager.selectionActive) {
      return;
    }

    const result = getTimelineBucketZoomTarget(bucket);
    if (!result) {
      return;
    }

    timelineGrouping = result.grouping;
    temporalAnchor = result.anchor;
  }

  // Local Omarchy layer: the one bar stands in for the grouping row on the plain timeline and its overviews: the month
  // heading and year strip (TimelineWorkspaces) with "Years · Months" before the strip, and in an overview its name
  // with the same words and All (TimelineOverviewSwitch); filters and search keep the row
  const groupingInBar = $derived(!showSearchResults && !!timelineManager && !hasActiveFilters);
  const workspacesShown = $derived(groupingInBar && timelineGrouping === 'day');
  const overviewInBar = $derived(groupingInBar && timelineGrouping !== 'day');

  // Local Omarchy layer: back from an overview (All, O, the phone's control) is back where the photos were, while that
  // month is still in view in the overview; scrolled on, it is the period at the top, as before. Opening a period is
  // that period, as before.
  let dayAnchor: TimelineTemporalAnchor | undefined;
  const inOverview = (anchor: TimelineTemporalAnchor) => {
    const { scrollTop, viewportHeight } = timelineManager;
    return timelineManager.timelineBuckets.some(
      ({ date, top, height }) =>
        date.year === anchor.year &&
        (date.month === undefined || date.month === anchor.month) &&
        top < scrollTop + viewportHeight &&
        top + height > scrollTop,
    );
  };

  function handleTimelineGroupingChange(grouping: TimelineGrouping) {
    let anchor = getTimelineTopVisibleAnchor(timelineManager);
    if (timelineGrouping === 'day') {
      dayAnchor = anchor;
    } else if (grouping === 'day' && dayAnchor && inOverview(dayAnchor)) {
      anchor = dayAnchor;
    }
    timelineGrouping = grouping;
    temporalAnchor = anchor;
  }

  function handleRemoveActiveFilter(type: string, id?: string) {
    const nextFilters = handlePhotosRemoveFilter(filters, type, id);
    if (type === 'timeline') {
      temporalAnchor = undefined;
    }
    filters = nextFilters;
    syncFilterUrl(nextFilters);
  }

  function handleClearAllFilters() {
    const nextFilters = clearFilters(filters);
    temporalAnchor = undefined;
    filters = nextFilters;
    if (!committedQuery.trim()) {
      syncFilterUrl(nextFilters);
    }
  }

  $effect(() => {
    const nextSearchState = getSearchablePageState(page.url);
    const nextToken = `${nextSearchState.query}:${nextSearchState.sortOrder}:${page.url.search}`;

    if (nextToken === lastHandledSearchState) {
      return;
    }

    const queryChanged = nextSearchState.query !== committedQuery;
    untrack(() => {
      // Every filter — including the temporal picker's year/month — round-trips through the URL, so
      // rebuilding FilterState from the URL alone is lossless. Any URL change (back/forward, a
      // shared link, or the `?at=` write from closing the asset viewer) re-hydrates the same state.
      const filterState = getSearchablePageFilterState(page.url);
      committedQuery = nextSearchState.query;
      isLoading = false;
      filters = {
        ...createFilterState(),
        ...filterState,
        sortOrder: nextSearchState.sortOrder,
      };
      consumeTypedSearchNamesInto(page.url.pathname + page.url.search, personNames, tagNames);
      if (queryChanged) {
        smartFacetInFlight?.controller.abort();
        smartFacets = undefined;
        smartFacetKey = '';
        smartFacetInFlight = undefined;
      }
      lastHandledSearchState = nextToken;
    });
  });

  // Local Omarchy layer: "July 2014" in Ctrl+K lands here as ?jump=2014-07 (or ?jump=2014): the nearest month with
  // photos becomes the timeline's anchor once the months are known, and the parameter leaves the address straight
  // away, so Back and a reload show the timeline as usual
  let jumpTo = $state<MonthJump | null>(null);
  $effect(() => {
    const jump = parseMonthJumpParam(page.url.searchParams.get('jump'));
    if (!jump) {
      return;
    }
    untrack(() => {
      jumpTo = jump;
      const url = new URL(page.url.href);
      url.searchParams.delete('jump');
      void goto(url.pathname + url.search, { replace: true, reset: false });
    });
  });
  $effect(() => {
    const target = jumpTo;
    const months = timelineManager?.months;
    if (!target || !months || months.length === 0) {
      return;
    }
    untrack(() => {
      jumpTo = null;
      const month = nearestMonth(
        months.map(({ yearMonth }) => yearMonth),
        target,
      );
      if (month) {
        temporalAnchor = { year: month.year, month: month.month };
      }
    });
  });

  const memoryLaneFilters = { $for: DateTime.now().toISODate() };
  memoryManager.setFilters(memoryLaneFilters);
  const memoryLane = createQuery(() => searchMemoriesQuery(memoryLaneFilters));

  const items = $derived(
    (memoryLane.data ?? []).map((memory) => ({
      id: memory.id,
      title: $memoryLaneTitle(memory),
      href: Route.viewMemory({ id: memory.id, assetId: memory.assets[0].id }),
      alt: $t('memory_lane_title', { values: { title: $getAltText(toTimelineAsset(memory.assets[0])) } }),
      src: getAssetMediaUrl({ id: memory.assets[0].id }),
      type: memory.type,
    })),
  );
  // Local Omarchy layer: the memories strip above the timeline is put away for now (2026-10-12); memories stay on the
  // sidebar's Memories page and the desktop bar's On this day widget. true brings the strip back.
  const showMemoryStrip = false;

  // Local Omarchy layer: the Years and Months overviews name themselves in the bar where the month heading and the
  // years stood (it was empty on a phone, the wordmark alone on a wider screen), with the span of years they lay out
  // in data type, then the way between them and back (TimelineOverviewSwitch: Years · Months · All; a phone keeps
  // the floating control)
  const overviewTitle = $derived(
    !showSearchResults && timelineManager && timelineGrouping !== 'day'
      ? $t(timelineGrouping === 'year' ? 'timeline_grouping_years' : 'timeline_grouping_months')
      : undefined,
  );
  const overviewSpan = $derived.by(() => {
    const years = overviewTitle ? (timelineManager?.timelineBuckets ?? []).map(({ date }) => date.year) : [];
    if (years.length === 0) {
      return;
    }
    const [first, last] = [Math.min(...years), Math.max(...years)];
    return first === last ? String(first) : `${first}–${last}`;
  });

  // Local Omarchy layer: with filters on, the grouping row and the filters stand above the photos instead of the year
  // strip, and the bar keeps the month heading alone, so it still follows the photos as they scroll
  const headingAlone = $derived(
    !showSearchResults && timelineGrouping === 'day' && !!timelineManager && hasActiveFilters && !workspacesShown,
  );
</script>

{#snippet timeBar()}
  {#if timelineManager}
    <TimelineWorkspaces
      {timelineManager}
      {viewportMonth}
      onGrouping={assetMultiSelectManager.selectionActive ? undefined : handleTimelineGroupingChange}
    />
  {/if}
{/snippet}

{#snippet overviewSwitch()}
  <TimelineOverviewSwitch
    grouping={timelineGrouping}
    onGrouping={assetMultiSelectManager.selectionActive ? undefined : handleTimelineGroupingChange}
    trailing
  />
{/snippet}

{#snippet monthBar()}
  {const month = $derived(timelineManager ? monthInView(timelineManager, viewportMonth) : undefined)}
  {#if month}
    <TimelineMonthHeading
      {month}
      onGrouping={assetMultiSelectManager.selectionActive ? undefined : handleTimelineGroupingChange}
    />
  {/if}
{/snippet}

<!-- the filter panel's reopen button, first among the bar's icons while the panel is folded away -->
{#snippet timeTools()}
  {#if timelineManager && filterCollapsed && !isTimelineEmpty && !assetMultiSelectManager.selectionActive}
    <button
      type="button"
      class="ws-bar-icon"
      aria-label={$t('filters')}
      title={$t('filters')}
      data-testid="filter-toggle-btn"
      onclick={() => (filterCollapsed = false)}
    >
      <!-- Local Omarchy layer: the funnel, as every filter affordance; sliders are Adjust's -->
      <Icon icon={mdiFilterOutline} size="20" />
      {#if getActiveFilterCount(filters) > 0 || libraryViewActive}<span class="ws-bar-dot" aria-hidden="true"
        ></span>{/if}
    </button>
  {/if}
{/snippet}

<!-- Local Omarchy layer: a year in Room (components/room), its favourites or a sample of it across the room, from its
     card in the Years overview; the card itself still opens the year's months -->
{#snippet yearRoom(bucket: ActivatableTimelineBucket & { count: number })}
  {#if bucket.grouping === 'year' && bucket.count > 0}
    {const year = $derived(String(bucket.date.year))}
    <a
      class="ws-bucket-room"
      href={Route.room({ year })}
      aria-label={$t('room_play_year', { values: { year } })}
      title={$t('room_play_year', { values: { year } })}
      data-testid="year-room"
    >
      <Icon icon={mdiTelevisionPlay} size="1.125rem" aria-hidden />
      <span>{$t('room')}</span>
    </a>
  {/if}
{/snippet}

{#snippet libraryViewSection()}
  <LibraryViewFilter />
{/snippet}

<UserPageLayout
  hideNavbar={assetMultiSelectManager.selectionActive}
  barFitsNavbar
  scrollbar={false}
  title={overviewTitle}
  description={overviewSpan}
  descriptionTrailing={overviewInBar ? overviewSwitch : undefined}
  barContent={workspacesShown ? timeBar : headingAlone ? monthBar : undefined}
  barTools={groupingInBar ? timeTools : undefined}
>
  <div class="flex h-full">
    {#key showSearchResults ? `photos-search-${committedQuery.trim()}:${$lang}` : 'photos-browse'}
      <FilterPanel
        bind:filters
        bind:collapsed={filterCollapsed}
        externalToggle
        config={filterConfig}
        timeBuckets={smartFacetBuckets}
        storageKey="gallery-filter-visible-sections-photos"
        hidden={isTimelineEmpty}
        {personNames}
        {tagNames}
        onFiltersChange={handleFiltersChange}
        top={showLibraryView ? libraryViewSection : undefined}
      />
    {/key}
    <div class="flex flex-1 flex-col overflow-hidden">
      {#snippet photoFiltersBar()}
        <ActiveFiltersBar
          embedded
          {filters}
          searchQuery={committedQuery}
          onClearSearch={clearSearch}
          resultCount={showSearchResults ? smartFacetTotal : totalAssetCount}
          {personNames}
          {tagNames}
          {albumNames}
          {ownerNames}
          onRemoveFilter={handleRemoveActiveFilter}
          onClearAll={handleClearAllFilters}
          onAddAllToCollection={handleAddAllToCollection}
          onSaveSmart={smartAlbums ? handleSaveSmart : undefined}
          smartEditing={!!smartEditing}
          pinned={pinnedChips}
        />
      {/snippet}
      <!-- Local Omarchy layer: min-h holds the bar at its idle 52px while selecting hides its 36px button -->
      <FilterToolbar
        class="mb-2 min-h-13"
        grouping={timelineGrouping}
        onGroupingChange={handleTimelineGroupingChange}
        showGrouping={!showSearchResults && !groupingInBar}
        groupingDisabled={assetMultiSelectManager.selectionActive}
        showFilters={hasActiveFilters || pinnedChips.length > 0}
        filters={photoFiltersBar}
        showFilterButton={filterCollapsed &&
          !isTimelineEmpty &&
          !assetMultiSelectManager.selectionActive &&
          !groupingInBar}
        filterActive={getActiveFilterCount(filters) > 0 || libraryViewActive}
        onExpandFilters={() => (filterCollapsed = false)}
        showSearchButton={false}
        onSearch={() => globalSearchManager.open()}
      />
      {#if showSearchResults}
        <SmartSearchResults
          bind:isLoading
          bind:results={searchResults}
          reloadToken={searchReloadToken}
          searchQuery={committedQuery}
          {filters}
          language={$lang}
          isShared={false}
          withSharedSpaces={true}
          total={smartFacetTotal}
          bind:includeArchived={$searchIncludeArchived}
        />
      {:else}
        <!-- #1041: keyed so handleSpaceAddAssets can force a fresh TimelineManager — see the
             timelineReloadToken comment above for why a remount and not removeAssets. -->
        {#key timelineReloadToken}
          <Timeline
            enableRouting={true}
            bind:timelineManager
            {options}
            assetInteraction={assetMultiSelectManager}
            onTimelineBucketActivate={handleTimelineBucketActivate}
            bucketAction={yearRoom}
            {temporalAnchor}
            onTemporalAnchorResolved={() => (temporalAnchor = undefined)}
            onViewportMonthChange={(month) => (viewportMonth = month)}
            grouping={timelineGrouping}
            onGroupingChange={handleTimelineGroupingChange}
            withStacked={!thumbnailZoomManager.expandStacks}
            beginning={!hasActiveFilters}
          >
            {#if showMemoryStrip && authManager.preferences.memories.enabled && !hasActiveFilters}
              <!-- In month/year grouping the timeline renders large representative cards; add breathing
                 room below the memories strip so those cards don't hug it. The wrapper's height feeds
                 the timeline's measured topSectionHeight, so this shifts the cards down cleanly. -->
              <div class={{ 'pb-8': timelineGrouping !== 'day' }}>
                <!-- ImageCarousel carries its own mt-3, from when the strip was the first thing in the
                   timeline and needed to stand off the top. The route grouping bar sits above it now
                   and already ends in 8px of padding and an 8px margin, so the strip's own margin was
                   a third helping - 28px between the Years/Months/All pill and the strip, against the
                   16px the timeline gets when memories are off. `class` reaches the section through
                   twMerge, so mt-0 replaces it rather than fighting it. -->
                <ImageCarousel {items} class="mt-0">
                  {#snippet child(item)}
                    <MemoryCard {item} />
                  {/snippet}
                </ImageCarousel>
              </div>
            {/if}
            {#snippet empty()}
              <!--
                #763: an empty FILTERED timeline is not an empty library. Saying "click to upload
                your first photo" to someone who just clicked a camera value on a photo they were
                looking at denies the photo exists, and hides the one thing that would fix it —
                clearing the filter. The upload call to action belongs to the unfiltered empty only.
              -->
              {#if isNarrowed}
                <EmptyState
                  title={$t('timeline_empty_filtered_title')}
                  body={$t('timeline_empty_filtered_subtitle')}
                  action={getActiveFilterCount(filters) > 0
                    ? { label: $t('timeline_empty_clear_filters'), onclick: handleClearAllFilters }
                    : undefined}
                />
              {:else}
                <EmptyState
                  title={$t('timeline_empty_title')}
                  body={$t('timeline_empty_subtitle')}
                  action={{ label: $t('upload'), onclick: () => openFileUploadDialog() }}
                />
              {/if}
            {/snippet}
          </Timeline>
        {/key}
      {/if}
    </div>
  </div>
</UserPageLayout>

<OnEvents onSpaceAddAssets={handleSpaceAddAssets} />

<!-- Local Omarchy layer: right-click menu on photos and on search results, acting on the selection like the bar below -->
{#if showSearchResults || timelineManager}
  {const MenuActions = $derived(getAssetBulkActions($t))}
  {const MenuStackActions = $derived(getStackBulkActions($t))}
  {const owned = $derived(assetMultiSelectManager.isAllUserOwned)}
  {const menuMoveCount = $derived(
    owned
      ? offeredSpecialAlbums().length +
          countMoveLibraryTargets(page.url, assetMultiSelectManager.assets) +
          1 +
          (vaultEdition() ? 0 : 1)
      : 0,
  )}
  {const menuEditCount = $derived(
    owned
      ? 3 +
          countEnabledActions(MenuActions.Tag, MenuActions.ChangeDate, MenuActions.ChangeDescription) +
          (vaultEdition() ? 0 : countEnabledActions(MenuActions.ChangeLocation))
      : 0,
  )}
  <TileContextMenu
    grid={showSearchResults ? '[data-testid="gallery-viewer"]' : '#asset-grid'}
    findAsset={findMenuAsset}
    withStackItems={!showSearchResults}
    reveal={showSearchResults}
    assetInteraction={assetMultiSelectManager}
    albumsCount={countEnabledActions(MenuActions.AddToAlbum, MenuActions.NewAlbum)}
    moveCount={menuMoveCount}
    stackCount={owned && !showSearchResults ? countEnabledActions(MenuStackActions.Stack, MenuStackActions.Unstack) : 0}
    hasDownload
    hasShare={countEnabledActions(MenuActions.CreateSharedLink) > 0}
    editCount={menuEditCount}
  >
    <FavoriteAction menuItem removeFavorite={assetMultiSelectManager.isAllFavorite} onFavorite={handleFavorite} />
    {#snippet albums()}
      <ActionMenuItem action={MenuActions.AddToAlbum} hint />
      <ActionMenuItem action={MenuActions.NewAlbum} hint />
    {/snippet}
    {#snippet move()}
      {#if owned}
        {#each offeredSpecialAlbums() as special (special.key)}
          <SpecialAlbumAction {special} menuItem onArchive={handleArchive} />
        {/each}
        <hr />
        <MoveToActions menuItem />
        <hr />
        <ArchiveAction menuItem onArchive={handleArchive} />
        <SetVisibilityAction menuItem onVisibilitySet={handleSetVisibility} />
      {/if}
    {/snippet}
    {#snippet stack()}
      {#if owned && !showSearchResults}
        <ActionMenuItem action={MenuStackActions.Stack} />
        <ActionMenuItem action={MenuStackActions.Unstack} />
      {/if}
    {/snippet}
    {#snippet downloads()}
      <DownloadAction menuItem />
    {/snippet}
    {#snippet share()}
      <ActionMenuItem action={MenuActions.CreateSharedLink} />
    {/snippet}
    {#snippet edit()}
      {#if owned}
        <RotateAction />
        <hr />
        <ActionMenuItem action={MenuActions.Tag} hint />
        <ActionMenuItem action={MenuActions.ChangeDate} />
        <ActionMenuItem action={MenuActions.ChangeLocation} />
        <ActionMenuItem action={MenuActions.ChangeDescription} />
      {/if}
    {/snippet}
    {#snippet more()}
      {#if owned}
        <DeleteAssetsAction menuItem onAssetDelete={handleAssetDelete} onUndoDelete={handleUndoDelete} />
      {/if}
    {/snippet}
  </TileContextMenu>
{/if}

{#if assetMultiSelectManager.selectionActive}
  <AssetSelectControlBar>
    {const Actions = $derived(getAssetBulkActions($t))}
    {const StackActions = $derived(getStackBulkActions($t))}
    <CommandPaletteDefaultProvider name={$t('assets')} actions={Object.values(Actions)} />

    <!-- Local Omarchy layer: the actions in groups split by hairlines (SelectionGroup): the selection itself, then
         what keeps or shares it (Add to album by its name, the ink primary, where it was a bare +), the special albums,
         and the rest under the ⋮ -->
    <SelectionGroup>
      {#if showSearchResults}
        <SelectAllAction
          assetInteraction={assetMultiSelectManager}
          onSelectAll={() => selectAllSearchResults(searchResults, assetMultiSelectManager)}
        />
      {:else}
        <SelectAllAction {timelineManager} assetInteraction={assetMultiSelectManager} />
      {/if}
    </SelectionGroup>
    <SelectionGroup>
      <span class="ws-primary-action ws-select-labelled contents">
        <ActionButton action={Actions.AddToAlbum} type="button" />
      </span>
      <ActionButton action={Actions.CreateSharedLink} />
      <!-- #763: a favorite is a per-user overlay row, so it needs no ownership gate. -->
      <FavoriteAction removeFavorite={assetMultiSelectManager.isAllFavorite} onFavorite={handleFavorite} />
    </SelectionGroup>
    {#if !showSearchResults}
      <!-- #1250: out of a Space I own or edit, as on the Space's own page -->
      <SelectionGroup>
        <RemoveFromSpaceButton onLeaveTimeline={handleAssetDelete} />
      </SelectionGroup>
    {/if}

    {#if assetMultiSelectManager.isAllUserOwned}
      <!-- Local Omarchy layer: into a special album (To do B, Villa V), out of Photos until taken out again -->
      <SelectionGroup>
        {#each offeredSpecialAlbums() as special (special.key)}
          <SpecialAlbumAction {special} onArchive={handleArchive} />
        {/each}
      </SelectionGroup>
      <SelectionGroup>
        <ButtonContextMenu icon={mdiDotsVertical} title={$t('menu')}>
          <DownloadAction menuItem />
          {#if !showSearchResults}
            <ActionMenuItem action={StackActions.Stack} />
            <ActionMenuItem action={StackActions.Unstack} />
          {/if}
          {#if !showSearchResults && isLinkActionAvailable}
            <LinkLivePhotoAction
              menuItem
              unlink={assetMultiSelectManager.assets.length === 1}
              onLink={handleLink}
              onUnlink={handleUnlink}
            />
          {/if}
          <RotateAction />
          <ActionMenuItem action={Actions.ChangeDate} />
          <ActionMenuItem action={Actions.ChangeDescription} />
          <ActionMenuItem action={Actions.ChangeLocation} />
          <MoveToActions menuItem />
          <ArchiveAction menuItem onArchive={handleArchive} />
          <ActionMenuItem action={Actions.Tag} />
          <DeleteAssetsAction menuItem onAssetDelete={handleAssetDelete} onUndoDelete={handleUndoDelete} />
          <SetVisibilityAction menuItem onVisibilitySet={handleSetVisibility} />
          <hr />
          <ActionMenuItem action={Actions.RegenerateThumbnailJob} />
          <ActionMenuItem action={Actions.RefreshMetadataJob} />
          <ActionMenuItem action={Actions.TranscodeVideoJob} />
        </ButtonContextMenu>
      </SelectionGroup>
    {:else}
      <SelectionGroup>
        <DownloadAction />
      </SelectionGroup>
    {/if}
  </AssetSelectControlBar>
{/if}
