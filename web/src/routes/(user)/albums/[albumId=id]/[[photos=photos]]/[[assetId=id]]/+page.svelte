<script lang="ts">
  import { scrollMemoryClearer } from '#lib/actions/scroll-memory.svelte.ts';
  import ActionMenuItem from '#lib/components/ActionMenuItem.svelte';
  import HeaderActionButton from '#lib/components/HeaderActionButton.svelte';
  import OnEvents from '#lib/components/OnEvents.svelte';
  import AlbumMap from '#lib/components/album-page/AlbumMap.svelte';
  import AlbumSharedSpaceLinks from '#lib/components/album-page/AlbumSharedSpaceLinks.svelte';
  import ActivityStatus from '#lib/components/asset-viewer/ActivityStatus.svelte';
  import ActivityViewer from '#lib/components/asset-viewer/ActivityViewer.svelte';
  import AlbumStory from '#lib/components/curator/AlbumStory.svelte';
  import SmartAlbumBadge from '#lib/components/curator/SmartAlbumBadge.svelte';
  import ActiveFiltersBar from '#lib/components/filter-panel/active-filters-bar.svelte';
  import FilterPanel from '#lib/components/filter-panel/filter-panel.svelte';
  import {
    clearFilters,
    createFilterState,
    getActiveFilterCount,
    loadFilterCollapsed,
    type FilterState,
  } from '#lib/components/filter-panel/filter-panel.ts';
  import FilterToolbar from '#lib/components/filter-panel/filter-toolbar.svelte';
  import UserPageLayout from '#lib/components/layouts/UserPageLayout.svelte';
  import AlbumBarTitle from '#lib/components/omarchy/AlbumBarTitle.svelte';
  import AlbumDescriptionField from '#lib/components/omarchy/AlbumDescriptionField.svelte';
  import AlbumPeopleStrip from '#lib/components/omarchy/AlbumPeopleStrip.svelte';
  import BarFilterButton from '#lib/components/omarchy/BarFilterButton.svelte';
  import EmptyState from '#lib/components/omarchy/EmptyState.svelte';
  import SmartSearchResults from '#lib/components/search/smart-search-results.svelte';
  import ControlAppBar from '#lib/components/shared-components/ControlAppBar.svelte';
  import UserAvatar from '#lib/components/shared-components/UserAvatar.svelte';
  import ButtonContextMenu from '#lib/components/shared-components/context-menu/ButtonContextMenu.svelte';
  import MenuOption from '#lib/components/shared-components/context-menu/MenuOption.svelte';
  import AssetSelectControlBar from '#lib/components/timeline/AssetSelectControlBar.svelte';
  import SelectionGroup from '#lib/components/timeline/SelectionGroup.svelte';
  import TileContextMenu from '#lib/components/timeline/TileContextMenu.svelte';
  import Timeline from '#lib/components/timeline/Timeline.svelte';
  import DeleteAssetsAction from '#lib/components/timeline/actions/DeleteAssetsAction.svelte';
  import DownloadAction from '#lib/components/timeline/actions/DownloadAction.svelte';
  import RotateAction from '#lib/components/timeline/actions/RotateAction.svelte';
  import SelectAllAction from '#lib/components/timeline/actions/SelectAllAction.svelte';
  import SetVisibilityAction from '#lib/components/timeline/actions/SetVisibilityAction.svelte';
  import SpecialAlbumAction from '#lib/components/timeline/actions/SpecialAlbumAction.svelte';
  import { AlbumPageViewMode } from '#lib/constants.ts';
  import AlbumPinnedSection from '#lib/gallery/AlbumPinnedSection.svelte';
  import LinkAlbumToSpaceMenuOption from '#lib/gallery/LinkAlbumToSpaceMenuOption.svelte';
  import VillaMoveMenuAction from '#lib/gallery/VillaMoveMenuAction.svelte';
  import VillaSubAlbumsSection from '#lib/gallery/VillaSubAlbumsSection.svelte';
  import ArchiveAction from '#lib/gallery/actions/ArchiveAction.svelte';
  import FavoriteAction from '#lib/gallery/actions/FavoriteAction.svelte';
  import PinAlbumAssetsAction from '#lib/gallery/actions/PinAlbumAssetsAction.svelte';
  import { albumPins } from '#lib/gallery/album-pins.svelte.ts';
  import { vaultEdition } from '#lib/gallery/edition.ts';
  import { countEnabledActions, countMoveLibraryTargets } from '#lib/gallery/menu/menu-counts.ts';
  import MoveToActions from '#lib/gallery/moves/MoveToActions.svelte';
  import AlbumStackBulkActions from '#lib/gallery/stack/AlbumStackBulkActions.svelte';
  import AlbumStackEvents from '#lib/gallery/stack/AlbumStackEvents.svelte';
  import AlbumStackMenuOptions from '#lib/gallery/stack/AlbumStackMenuOptions.svelte';
  import { albumStackPreferences } from '#lib/gallery/stack/album-stack-preferences.svelte.ts';
  import { getTimelineTopVisibleAnchor } from '#lib/gallery/timeline/timeline-anchor.ts';
  import { authPreferences, authUser, keepRouteData } from '#lib/gallery/utils/keep-route-data.svelte.ts';
  import { albumFolders, villaFolders } from '#lib/managers/album-folders.svelte.ts';
  import { AssetMultiSelectManager, assetMultiSelectManager } from '#lib/managers/asset-multi-select-manager.svelte.ts';
  import { assetViewerManager } from '#lib/managers/asset-viewer-manager.svelte.ts';
  import { authManager } from '#lib/managers/auth-manager.svelte.ts';
  import { registerAlbumContext, registerSelectionContext } from '#lib/managers/command-context-manager.svelte.ts';
  import { globalSearchManager } from '#lib/managers/global-search-manager.svelte.ts';
  import { onResourceDelete } from '#lib/managers/resource-manager.svelte.ts';
  import {
    isVillaSubAlbum,
    offeredSpecialAlbums,
    specialAlbumOf,
    specialOwnerOf,
    villaManager,
  } from '#lib/managers/special-albums.svelte.ts';
  import { TimelineManager } from '#lib/managers/timeline-manager/timeline-manager.svelte.ts';
  import type {
    TimelineAsset,
    TimelineGrouping,
    TimelineTemporalAnchor,
  } from '#lib/managers/timeline-manager/types.ts';
  import SearchAddAllToCollectionModal from '#lib/modals/SearchAddAllToCollectionModal.svelte';
  import {
    createActivityMutation,
    deleteActivityMutation,
    getActivityStatisticsQuery,
    getMyLikeQuery,
    invalidateActivities,
  } from '#lib/queries/activity.query.ts';
  import {
    deleteAlbumMutation,
    getAlbumInfoQuery,
    invalidateAlbum,
    updateAlbumInfoMutation,
  } from '#lib/queries/album.query.ts';
  import { createPreloadedQuery, createQuery, executeMutation } from '#lib/queries/client.ts';
  import { getUserConfigQuery } from '#lib/queries/config-user.query.ts';
  import { Route } from '#lib/route.ts';
  import { getAlbumActions, getAlbumAssetsActions, isAlbumEditor, isAlbumOwner } from '#lib/services/album.service.ts';
  import { getGlobalActions } from '#lib/services/app.service.ts';
  import { getAssetBulkActions } from '#lib/services/asset.service.ts';
  import type { SearchTerms } from '#lib/services/search.service.ts';
  import { lang } from '#lib/stores/preferences.store.ts';
  import { SlideshowNavigation, SlideshowState, slideshowStore } from '#lib/stores/slideshow.store.ts';
  import { handlePromiseError } from '#lib/utils.ts';
  import { buildAlbumAssetPickerFilterConfig, buildAlbumDetailFilterConfig } from '#lib/utils/album-filter-config.ts';
  import { buildAlbumAssetPickerOptions, buildAlbumTimelineOptions } from '#lib/utils/album-filter-options.ts';
  import { curatorIsMine } from '#lib/utils/curator.ts';
  import { getAlbumDateRange } from '#lib/utils/date-time.ts';
  import { resolveFilterNames } from '#lib/utils/filter-name-resolution.ts';
  import { filterStateToSearchTerms } from '#lib/utils/filter-search-terms.ts';
  import { buildFilterStateUrl, isFilterStateUrlUnchanged, withoutAtParam } from '#lib/utils/filter-target.ts';
  import { decodeFilterParams } from '#lib/utils/filter-url.ts';
  import { isAlbumsRoute, navigate, type AssetGridRouteSearchParams } from '#lib/utils/navigation.ts';
  import { handlePhotosRemoveFilter } from '#lib/utils/photos-filter-options.ts';
  import { quickTrashInAlbum, takeOutOfAlbum } from '#lib/utils/quick-trash.ts';
  import {
    removeSearchResults,
    selectAllSearchResults,
    updateSearchResults,
  } from '#lib/utils/search-result-selection.ts';
  import { buildSearchablePageUrl, getSearchablePageState } from '#lib/utils/searchable-page-search.ts';
  import { getFolderPath } from '#lib/utils/space-album-folders.ts';
  import {
    buildSmartSearchFacetKey,
    buildSmartSearchFacetsParams,
    mapSmartSearchFacetsToFilterSuggestions,
  } from '#lib/utils/space-search.ts';
  import { clearTimelineTemporalFilter } from '#lib/utils/timeline-temporal-filters.ts';
  import { toTimelineAsset } from '#lib/utils/timeline-util.ts';
  import {
    getTimelineBucketZoomTarget,
    getTimelineManagerTimeBuckets,
    type ActivatableTimelineBucket,
  } from '#lib/utils/timeline-zoom-navigation.ts';
  import { consumeTypedSearchNamesInto } from '#lib/utils/typed-search/typed-search-name-cache.ts';
  import {
    AlbumUserRole,
    AssetOrder,
    ReactionType,
    searchSmartFacets,
    type AssetResponseDto,
    type AssetVisibility,
    type SmartSearchFacetsResponseDto,
  } from '@immich/sdk';
  import { ActionButton, Button, CommandPaletteDefaultProvider, Icon, IconButton, modalManager } from '@immich/ui';
  import {
    mdiAccountEye,
    mdiAccountEyeOutline,
    mdiArrowLeft,
    mdiChevronRight,
    mdiDotsVertical,
    mdiEyeOffOutline,
    mdiImageOutline,
    mdiImagePlusOutline,
    mdiLink,
    mdiPlayOutline,
    mdiPresentationPlay,
    mdiTelevisionPlay,
  } from '@mdi/js';
  import { type MutationMeta } from '@tanstack/svelte-query';
  import { onMount, untrack } from 'svelte';
  import { t } from 'svelte-i18n';
  import { MediaQuery, SvelteMap } from 'svelte/reactivity';
  import { fly } from 'svelte/transition';
  import { goto, onNavigate } from '$app/navigation';
  import { page, type ReadonlyURL } from '$app/state';
  import type { PageProps } from './$types';

  let { params }: PageProps = $props();

  const albumId = keepRouteData(() => params.albumId, Boolean);
  const albumQuery = createPreloadedQuery(() => getAlbumInfoQuery(albumId.current));
  const keptAlbum = keepRouteData(() => albumQuery.data, Boolean);
  const album = $derived(keptAlbum.current);
  onResourceDelete(
    () => `/albums/${album.id}`,
    () => void goto(Route.albums()),
  );
  let viewMode: AlbumPageViewMode = $state(AlbumPageViewMode.VIEW);
  const isShared = $derived(viewMode !== AlbumPageViewMode.SELECT_ASSETS && album.albumUsers.length > 1);

  const queries = {
    config: createPreloadedQuery(getUserConfigQuery),
    activityStatistics: createQuery(() => ({
      ...getActivityStatisticsQuery({ albumId: album.id }),
      enabled: isShared && !!authUser(),
    })),
    myLike: createQuery(() => ({ ...getMyLikeQuery({ albumId: album.id }), enabled: isShared && !!authUser() })),
  };
  const keptConfig = keepRouteData(() => queries.config.data, Boolean);
  const config = $derived(keptConfig.current);
  const commentCount = $derived(queries.activityStatistics.data?.comments ?? 0);
  const myLike = $derived(queries.myLike.data ?? null);
  let { slideshowState, slideshowNavigation } = slideshowStore;
  let oldAt: AssetGridRouteSearchParams | null | undefined = $state();
  /**
  E9 — the route already scopes the timeline to this album, and the server's `albumId` is a
  SCALAR driving one inner join, so album ∩ album is impossible. A stray `?albumId=` must be
  IGNORED: dropping it here keeps it out of the active-filter count, out of the chip bar, and
  out of the next URL write. buildAlbumTimelineOptions already refuses to forward it.
  */
  const hydrateAlbumFilters = (url: ReadonlyURL): FilterState => ({
    ...createFilterState(),
    ...decodeFilterParams(url),
    albumId: undefined,
    sortOrder: getSearchablePageState(url).sortOrder,
  });

  let albumFilters = $state<FilterState>(hydrateAlbumFilters(page.url));
  let committedSearchQuery = $state(getSearchablePageState(page.url).query);
  const showSearchResults = $derived(committedSearchQuery.trim().length > 0);
  // Loaded smart-search results. The browse Timeline (and its TimelineManager) is unmounted while
  // these show, so the selection toolbar acts on this array instead — mirrors the space timeline.
  let searchResults = $state<AssetResponseDto[]>([]);
  // Local Omarchy layer: pinned photos loaded for the top strip, so right-clicking one finds it even before its month loads
  let pinnedMenuAssets: Record<string, TimelineAsset> = {};
  $effect(() => {
    if (authUser()) {
      void albumPins.load(album.id);
    }
  });
  // Local Omarchy layer: the photo a right-click lands on, in the album's grid, its pinned strip, or among its search results
  const findMenuAsset = (id: string) => {
    if (showSearchResults) {
      const found = searchResults.find((asset) => asset.id === id);
      return found ? toTimelineAsset(found) : undefined;
    }
    return timelineManager?.getTimelineMonthByAssetId(id)?.findAssetById({ id }) ?? pinnedMenuAssets[id];
  };
  let searchIsLoading = $state(false);
  // Bumped to force a re-run of the current search (undo-delete restores the removed assets).
  let searchReloadToken = $state(0);
  // Token guard for the URL $effect below (plain, not $state, so recording a URL as handled from a
  // click handler never re-runs the effect: #1386). It is at-stripped because closing the asset viewer
  // writes `?at=<assetId>` (replaceScrollTarget), which is not a filter change.
  let lastHandledFilterSearch = withoutAtParam(page.url.search);
  let pickerFilters = $state(createFilterState());
  let timelineGrouping = $state<TimelineGrouping>('day');
  let temporalAnchor = $state<TimelineTemporalAnchor | undefined>();
  let albumPersonNames = new SvelteMap<string, string>();
  let albumTagNames = new SvelteMap<string, string>();
  let albumOwnerNames = new SvelteMap<string, string>();
  // Never populated: E9 drops `?albumId=` at hydrate, so an album chip can never appear on this
  // page. It exists only to satisfy resolveFilterNames' map pair.
  let albumAlbumNames = new SvelteMap<string, string>();
  let pickerPersonNames = new SvelteMap<string, string>();
  let pickerTagNames = new SvelteMap<string, string>();
  // An `?ownerId=` chip on an album is (all but always) one of the album's users, and they are
  // already in scope — seed from them so no request is made. resolveFilterNames only falls through
  // to a by-id fetch for an owner who is not an album user (a space contributor, say).
  $effect(() => {
    for (const { user } of album.albumUsers) {
      albumOwnerNames.set(user.id, user.name ?? '');
    }
    void resolveFilterNames(albumFilters, { albumNames: albumAlbumNames, ownerNames: albumOwnerNames });
  });
  let timelineManager = $state<TimelineManager>() as TimelineManager;
  let showAlbumUsers = $derived(timelineManager?.showAssetOwners ?? false);

  const timelineMultiSelectManager = new AssetMultiSelectManager();

  const handleFavorite = async () => {
    const meta: MutationMeta = { error: { toast: 'errors.cant_change_asset_favorite' } };
    await (myLike
      ? executeMutation(() => deleteActivityMutation(meta), [{ id: myLike.id }])
      : executeMutation(
          () => createActivityMutation(meta),
          [{ activityCreateDto: { albumId: album.id, type: ReactionType.Like } }],
        ));
  };

  const handleStartSlideshow = async () => {
    const asset =
      $slideshowNavigation === SlideshowNavigation.Shuffle
        ? await timelineManager.getRandomAsset()
        : timelineManager.months[0]?.timelineDays[0]?.viewerAssets[0]?.asset;
    if (asset) {
      handlePromiseError(
        assetViewerManager.setAssetId(asset.id).then(() => ($slideshowState = SlideshowState.PlaySlideshow)),
      );
    }
  };

  // Local Omarchy layer: the bar's Close (its Escape shortcut) and the timeline's own Escape both hear one press, and
  // each would take one step (clear the selection, then go back to Albums): one press takes one step
  let escapeTaken = false;
  const handleEscape = async () => {
    if (escapeTaken) {
      return;
    }
    escapeTaken = true;
    setTimeout(() => (escapeTaken = false), 0);
    // Search mode unmounts <Timeline>, so `timelineManager` is undefined here on a directly-loaded
    // `?q=` URL — dereferencing it below would throw before anything else ran. Escape clears the
    // search instead, matching the space timeline's handler.
    if (showSearchResults) {
      clearAlbumSearch();
      return;
    }
    timelineManager.suspendTransitions = true;
    if (viewMode === AlbumPageViewMode.SELECT_THUMBNAIL) {
      viewMode = AlbumPageViewMode.VIEW;
      return;
    }
    if (viewMode === AlbumPageViewMode.SELECT_ASSETS) {
      await handleCloseSelectAssets();
      return;
    }
    if (assetViewerManager.isViewing) {
      return;
    }
    if (assetMultiSelectManager.selectionActive) {
      assetMultiSelectManager.clear();
      return;
    }
    await backToAlbums();
  };

  // Local Omarchy layer: back to the folder the album sits in (managers/album-folders), the top of Albums when none
  // Local Omarchy layer: the album lives in the shell (2026-10-15): its dates and count sit in the bar beside its name
  const albumBarDescription = $derived.by(() => {
    const count = $t('items_count', { values: { count: album.assetCount } });
    return album.startDate
      ? `${getAlbumDateRange(album.startDate, album.endDate ?? album.startDate)} · ${count}`
      : count;
  });

  // ...on a phone its tools fold into the ⋮ (the bar has room for Share and the menu, not six icons)
  const narrowBar = new MediaQuery('max-width: 767px');
  const startAddPhotos = async () => {
    timelineManager.suspendTransitions = true;
    viewMode = AlbumPageViewMode.SELECT_ASSETS;
    oldAt = { at: assetViewerManager.gridScrollTarget?.at };
    await navigate(
      { targetRoute: 'current', assetId: null, assetGridRouteSearchParams: { at: null } },
      { replace: true },
    );
  };

  // ...and a face in its details narrows it to that person, as the filter rail's People does
  const toggleAlbumPerson = (person: { id: string; name: string }) => {
    albumPersonNames.set(person.id, person.name);
    const personIds = albumFilters.personIds.includes(person.id)
      ? albumFilters.personIds.filter((id) => id !== person.id)
      : [...albumFilters.personIds, person.id];
    albumFilters = { ...albumFilters, personIds };
    syncAlbumFilterUrl(albumFilters);
  };

  const villaFolderHref = (folderId: string | null) => {
    const base = villaManager.albumId ? Route.viewAlbum({ id: villaManager.albumId }) : villaManager.route;
    return folderId ? `${base}?folder=${encodeURIComponent(folderId)}` : base;
  };

  const backToAlbums = async () => {
    if (isVillaRoot && villaFolderId) {
      const parentId = villaFolders.folders.find(({ id }) => id === villaFolderId)?.parentId ?? null;
      await goto(villaFolderHref(parentId));
      return;
    }
    if (inVillaSubAlbum) {
      await villaFolders.ready();
      await goto(villaFolderHref(villaFolders.folderOf(album.id)));
      return;
    }
    await albumFolders.ready();
    await goto(Route.albums({ folder: albumFolders.folderOf(album.id) }));
  };

  // ...and the ⋮ menu's "hide this album from my timeline" says which way it goes, on a page opened straight from a link
  onMount(() => {
    void albumFolders.ready();
    if (villaManager.offered) {
      void villaFolders.ready();
    }
  });

  const refreshAlbum = () => invalidateAlbum(album.id);

  const setModeToView = async () => {
    timelineManager.suspendTransitions = true;
    viewMode = AlbumPageViewMode.VIEW;
    await navigate(
      { targetRoute: 'current', assetId: null, assetGridRouteSearchParams: { at: oldAt?.at } },
      { replace: true, forceNavigate: true },
    );
    oldAt = null;
  };

  const handleCloseSelectAssets = async () => {
    timelineMultiSelectManager.clear();
    await setModeToView();
  };

  // While search results are showing, <Timeline> is unmounted and its manager destroyed — every
  // bulk action has to mutate the results array instead, or it silently no-ops and the asset stays
  // on screen (#908, the same split the space timeline makes).
  const handleSetVisibility = (assetIds: string[]) => {
    if (showSearchResults) {
      removeSearchResults(searchResults, assetIds);
    } else {
      timelineManager?.removeAssets(assetIds);
    }
    assetMultiSelectManager.clear();
  };

  const onAlbumRemoveAssets = async ({ assetIds, albumIds }: { assetIds: string[]; albumIds: string[] }) => {
    if (albumIds.includes(album.id)) {
      await invalidateActivities({ albumId: album.id });
      await handleRemoveAssets(assetIds);
    }
  };

  const handleRemoveAssets = async (assetIds: string[]) => {
    albumPins.forgetAssets(album.id, assetIds);
    if (showSearchResults) {
      removeSearchResults(searchResults, assetIds);
    } else {
      timelineManager?.removeAssets(assetIds);
    }
    await refreshAlbum();
  };

  const handleUndoRemoveAssets = async (assets: TimelineAsset[]) => {
    if (showSearchResults) {
      // Undo hands back TimelineAssets; the results list holds full AssetResponseDtos, so
      // re-running the search is how they come back.
      searchReloadToken++;
    } else {
      timelineManager?.upsertAssets(assets);
    }
    await refreshAlbum();
    void albumPins.load(album.id);
  };

  const handleBulkFavorite = (ids: string[], isFavorite: boolean) => {
    if (showSearchResults) {
      updateSearchResults(searchResults, ids, (asset) => (asset.isFavorite = isFavorite));
      return;
    }
    timelineManager?.update(ids, (asset) => (asset.isFavorite = isFavorite));
  };

  const handleBulkArchive = (ids: string[], visibility: AssetVisibility) => {
    if (showSearchResults) {
      updateSearchResults(searchResults, ids, (asset) => (asset.visibility = visibility));
      return;
    }
    timelineManager?.update(ids, (asset) => (asset.visibility = visibility));
  };

  const handleUpdateThumbnail = async (assetId: string) => {
    if (viewMode !== AlbumPageViewMode.SELECT_THUMBNAIL) {
      return;
    }

    await updateThumbnail(assetId);

    viewMode = AlbumPageViewMode.VIEW;
    assetMultiSelectManager.clear();
  };

  const updateThumbnailUsingCurrentSelection = async () => {
    if (assetMultiSelectManager.assets.length !== 1) {
      return;
    }

    const [firstAsset] = assetMultiSelectManager.assets;
    assetMultiSelectManager.clear();
    await updateThumbnail(firstAsset.id);
  };

  const updateThumbnail = (assetId: string) =>
    executeMutation(
      () =>
        updateAlbumInfoMutation({
          success: { toast: 'album_cover_updated' },
          error: { toast: 'errors.unable_to_update_album_cover' },
        }),
      [{ id: album.id, updateAlbumDto: { albumThumbnailAssetId: assetId } }],
    );

  onNavigate(async ({ to, shallow, type }) => {
    if (shallow && type === 'goto') return;

    if (!isAlbumsRoute(to?.route.id) && album.assetCount === 0 && !album.albumName) {
      await executeMutation(() => deleteAlbumMutation({}), [{ id: album.id }]);
    }
  });

  registerAlbumContext(() => album);
  registerSelectionContext({
    getAssets: () => (viewMode === AlbumPageViewMode.VIEW ? assetMultiSelectManager.assets : []),
    clearSelection: () => assetMultiSelectManager.clear(),
    canAddToAlbum: () => viewMode === AlbumPageViewMode.VIEW,
    // `showSearchResults` joins `timelineManager` as an availability condition: in search mode the
    // manager is gone but the handlers below are still meaningful — they act on the results array.
    getOnFavorite: () =>
      viewMode === AlbumPageViewMode.VIEW && (timelineManager || showSearchResults) ? handleBulkFavorite : undefined,
    getOnArchive: () =>
      viewMode === AlbumPageViewMode.VIEW && (timelineManager || showSearchResults) ? handleBulkArchive : undefined,
    getOnDelete: () =>
      viewMode === AlbumPageViewMode.VIEW && (timelineManager || showSearchResults) ? handleRemoveAssets : undefined,
    getOnUndoDelete: () =>
      viewMode === AlbumPageViewMode.VIEW && (timelineManager || showSearchResults)
        ? handleUndoRemoveAssets
        : undefined,
  });

  // Navigating straight from one album to a sibling keeps this component alive (only the route param
  // changes), so album-scoped local state is re-seeded by hand. `pre` so the switch re-seeds the
  // filters before the URL effect below sees the new URL.
  let shownAlbumId: string | undefined;
  $effect.pre(() => {
    const id = album.id;
    if (shownAlbumId === undefined || id === shownAlbumId) {
      shownAlbumId = id;
      return;
    }

    shownAlbumId = id;
    pinnedMenuAssets = {};
    searchResults = [];
    albumFilters = hydrateAlbumFilters(page.url);
    committedSearchQuery = getSearchablePageState(page.url).query;
    searchIsLoading = false;
    smartFacetInFlight?.controller.abort();
    smartFacets = undefined;
    smartFacetKey = '';
    smartFacetInFlight = undefined;
    lastHandledFilterSearch = withoutAtParam(page.url.search);
    pickerFilters = createFilterState();
    albumPersonNames.clear();
    albumTagNames.clear();
    pickerPersonNames.clear();
    pickerTagNames.clear();
    timelineMultiSelectManager.clear();
    assetMultiSelectManager.clear();
    viewMode = AlbumPageViewMode.VIEW;
    timelineGrouping = 'day';
    temporalAnchor = undefined;
    oldAt = null;
  });

  $effect(() => {
    const nextFilterSearch = withoutAtParam(page.url.search);
    if (nextFilterSearch === lastHandledFilterSearch) {
      return;
    }

    untrack(() => {
      // Every filter — including the temporal picker's year/month — round-trips through the URL, so
      // rebuilding FilterState from the URL alone is lossless.
      const nextQuery = getSearchablePageState(page.url).query;
      // A NEW query invalidates the facets outright. Leaving them would let the previous query's
      // total and time buckets annotate the new results until the fresh ones land — and a failed
      // fetch returns the stale value, so they would never be corrected.
      if (nextQuery !== committedSearchQuery) {
        smartFacetInFlight?.controller.abort();
        smartFacetInFlight = undefined;
        smartFacets = undefined;
        smartFacetKey = '';
        searchResults = [];
      }
      albumFilters = {
        ...createFilterState(),
        ...hydrateAlbumFilters(page.url),
      };
      committedSearchQuery = nextQuery;
      searchIsLoading = false;
      lastHandledFilterSearch = nextFilterSearch;
      consumeTypedSearchNamesInto(page.url.pathname + page.url.search, albumPersonNames, albumTagNames);
    });
  });

  const containsEditors = $derived(album?.shared && album.albumUsers.some(({ role }) => role === AlbumUserRole.Editor));
  const albumUsers = $derived(showAlbumUsers && containsEditors ? album.albumUsers.map(({ user }) => user) : []);

  $effect(() => {
    if (!album.isActivityEnabled && commentCount === 0) {
      assetViewerManager.closeActivityPanel();
    }
  });

  let smartFacets = $state<SmartSearchFacetsResponseDto>();
  let smartFacetKey = $state('');
  let smartFacetInFlight:
    | { key: string; controller: AbortController; promise: Promise<SmartSearchFacetsResponseDto | undefined> }
    | undefined;

  const emptyFilterSuggestions = () => ({
    countries: [],
    cities: [],
    cameraMakes: [],
    cameraModels: [],
    tags: [],
    people: [],
    ratings: [],
    mediaTypes: [],
    hasUnnamedPeople: false,
    hasFavorites: false,
    hasAssetsInAlbum: false,
    hasAssetsNotInAlbum: false,
  });

  /**
  Facets for the ACTIVE search, scoped to this album — the source of the result count and of the
  temporal picker's buckets while a query is running. Memoised on the request shape so a filter
  change that cannot alter the facets (sortOrder) does not refetch.
  */
  async function loadAlbumSmartFacets(nextFilters: FilterState): Promise<SmartSearchFacetsResponseDto | undefined> {
    const query = committedSearchQuery.trim();
    if (!query) {
      return undefined;
    }

    const args = { query, filters: nextFilters, albumIds: searchAlbumIds, language: $lang };
    const key = buildSmartSearchFacetKey(args);
    if (smartFacets && smartFacetKey === key) {
      return smartFacets;
    }
    if (smartFacetInFlight?.key === key) {
      return smartFacetInFlight.promise;
    }

    smartFacetInFlight?.controller.abort();
    const controller = new AbortController();

    const promise = searchSmartFacets(
      { smartSearchFacetsDto: buildSmartSearchFacetsParams(args) },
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

  const searchTotal = $derived(showSearchResults ? smartFacets?.total : undefined);

  const albumFilterConfig = $derived.by(() => {
    const base = buildAlbumDetailFilterConfig(album.id);
    const provider = base.suggestionsProvider!;
    return {
      ...base,
      // Browse mode asks the album's own suggestion endpoint; query mode has to ask the SEARCH, or
      // the panel would offer facets the visible results do not contain. BOTH branches feed the
      // name maps — a chip picked from the facets has no other source for its label, and
      // ActiveFiltersBar falls back to rendering the raw `person:<uuid>` token without it.
      suggestionsProvider: async (filters: FilterState) => {
        const result = showSearchResults
          ? await loadAlbumSmartFacets(filters).then((facets) =>
              facets ? mapSmartSearchFacetsToFilterSuggestions(facets) : emptyFilterSuggestions(),
            )
          : await provider(filters);
        for (const person of result.people) {
          albumPersonNames.set(person.id, person.name);
        }
        for (const tag of result.tags) {
          albumTagNames.set(tag.id, tag.name);
        }
        return result;
      },
    };
  });

  const pickerFilterConfig = $derived.by(() => {
    const base = buildAlbumAssetPickerFilterConfig();
    const provider = base.suggestionsProvider!;
    return {
      ...base,
      suggestionsProvider: async (filters: FilterState) => {
        const result = await provider(filters);
        for (const person of result.people) {
          pickerPersonNames.set(person.id, person.name);
        }
        for (const tag of result.tags) {
          pickerTagNames.set(tag.id, tag.name);
        }
        return result;
      },
    };
  });

  const totalAssetCount = $derived((timelineManager?.assetCount ?? 0) + (timelineManager?.hiddenLoadedCount ?? 0));

  // The bar prints the SEARCH total in its label, so the collect call has to run the same search.
  // Omitting the query sends `collectSearchResultAssetIds` down the metadata branch, which then
  // collects every asset in the album — "Add all 3" quietly adding 800.
  const handleAddAllToCollection = () => {
    const query = committedSearchQuery.trim();
    const terms: SearchTerms = { ...filterStateToSearchTerms(albumFilters), albumIds: [album.id] };
    if (query) {
      terms.query = query;
    }
    void modalManager.show(SearchAddAllToCollectionModal, {
      terms,
      total: showSearchResults ? (searchTotal ?? 0) : totalAssetCount,
      smartSearchEnabled: !!query,
      language: $lang,
    });
  };
  const hasTimelineMonths = $derived((timelineManager?.months?.length ?? 0) > 0);
  const activeFilterCount = $derived(
    getActiveFilterCount(viewMode === AlbumPageViewMode.SELECT_ASSETS ? pickerFilters : albumFilters),
  );
  const isTimelineEmpty = $derived(
    timelineManager?.isInitialized && !hasTimelineMonths && totalAssetCount === 0 && activeFilterCount === 0,
  );

  // Filter-panel collapse is driven here so a header filter button can reclaim the panel's space.
  let filterCollapsed = $state(loadFilterCollapsed(true)); // local Omarchy layer: the timeline leads
  const showFilteredEmptyState = $derived(
    timelineManager?.isInitialized && !hasTimelineMonths && totalAssetCount === 0 && activeFilterCount > 0,
  );
  const timeBuckets = $derived(getTimelineManagerTimeBuckets(timelineManager));
  // While a query is running the panel's temporal picker must bucket the MATCHES, not the album.
  const filterTimeBuckets = $derived(showSearchResults ? (smartFacets?.timeBuckets ?? []) : timeBuckets);
  const isBrowseTimeline = $derived(viewMode === AlbumPageViewMode.VIEW);

  // the filter panel's reopen button, while the panel is folded away
  const filterButtonShown = $derived(
    filterCollapsed &&
      isBrowseTimeline &&
      !assetMultiSelectManager.selectionActive &&
      (!isTimelineEmpty || showSearchResults),
  );

  /**
  The album scope handed to smart search — this album alone, matching the browse timeline's own
  `albumId` scope and the personal person tokens its filter panel speaks.
  */
  const searchAlbumIds = $derived([album.id]);

  /**
  Browse order. An album carries its own `order`, but the navbar sort dropdown renders on every
  searchable page — browse mode included — so an EXPLICIT `?sort=` has to win, or the control
  would visibly do nothing here. Absent that param the album's own order stands.
  */
  const browseOrder = $derived.by(() => {
    if (!getSearchablePageState(page.url).hasExplicitSort) {
      return album.order ?? authPreferences()?.albums.defaultAssetOrder ?? AssetOrder.Desc;
    }
    return albumFilters.sortOrder === 'asc' ? AssetOrder.Asc : AssetOrder.Desc;
  });

  const options = $derived.by(() => {
    if (viewMode === AlbumPageViewMode.SELECT_ASSETS) {
      return buildAlbumAssetPickerOptions(album.id, pickerFilters);
    }
    // Stacks collapse to one photo the album holds (buildAlbumTimelineOptions' withStacked); the album's ⋮ menu chooses
    // whether a stack's badge counts only the album's photos (AlbumStackMenuOptions)
    const albumOptions = {
      ...buildAlbumTimelineOptions(album.id, browseOrder, albumFilters),
      ...(albumStackPreferences.countInAlbum && { stackCountInAlbum: true }),
    };
    return isBrowseTimeline ? { ...albumOptions, grouping: timelineGrouping } : albumOptions;
  });

  const isOwned = $derived(!!authUser() && isAlbumOwner(album));

  let showActivityStatus = $derived(
    album.albumUsers.length > 1 && !assetViewerManager.isViewing && (album.isActivityEnabled || commentCount > 0),
  );
  const isEditor = $derived(!!authUser() && isAlbumEditor(album));
  // Local Omarchy layer: To do, Villa (managers/special-albums), when this album is one of them
  const special = $derived(specialAlbumOf(album.id));
  const isVillaRoot = $derived(villaManager.offered && villaManager.isAlbum(album.id));
  const inVillaSubAlbum = $derived(isVillaSubAlbum(album.id));
  const specialOwner = $derived(specialOwnerOf(album.id));
  const villaFolderId = $derived.by(() => {
    const req = isVillaRoot ? page.url.searchParams.get('folder') : null;
    return req && villaFolders.folders.some(({ id }) => id === req) ? req : null;
  });
  const villaSubAlbumPath = $derived(
    inVillaSubAlbum ? getFolderPath(villaFolders.folders, villaFolders.folderOf(album.id)) : [],
  );
  // Local Omarchy layer: show the album's pinned photos in one strip at the top during unfiltered day browsing and
  // omit those same photos from the chronological grid below so they never appear twice.
  const showAlbumPinnedStrip = $derived(
    isBrowseTimeline && activeFilterCount === 0 && !villaFolderId && timelineGrouping === 'day',
  );
  const leadingPinnedIds = $derived(showAlbumPinnedStrip ? albumPins.idsFor(album.id) : []);

  // Local Omarchy layer: Shift + middle-click on a photo here takes it out of this album only, like Delete in a Mac
  // Photos album (utils/quick-trash); a special album (or Villa sub-album) takes it out its own way, tag and archive
  // too. The Add photos picker shows the library instead, where the gesture still trashes.
  $effect(() => {
    if (viewMode === AlbumPageViewMode.SELECT_ASSETS) {
      return;
    }
    const albumId = album.id;
    const out = specialOwner;
    const fromAlbumId = inVillaSubAlbum ? albumId : undefined;
    return quickTrashInAlbum(
      out
        ? (asset) => out.done([asset], { fromAlbumId })
        : isEditor
          ? (asset) => takeOutOfAlbum(albumId, [asset.id])
          : undefined,
    );
  });

  const isSelectionMode = $derived(
    viewMode === AlbumPageViewMode.SELECT_ASSETS || viewMode === AlbumPageViewMode.SELECT_THUMBNAIL,
  );
  const singleSelect = $derived(
    viewMode !== AlbumPageViewMode.SELECT_ASSETS && viewMode === AlbumPageViewMode.SELECT_THUMBNAIL,
  );
  const showArchiveIcon = $derived(viewMode !== AlbumPageViewMode.SELECT_ASSETS);
  const onSelect = ({ id }: { id: string }) => {
    if (viewMode !== AlbumPageViewMode.SELECT_ASSETS) {
      void handleUpdateThumbnail(id);
    }
  };
  const currentAssetIntersection = $derived(
    viewMode === AlbumPageViewMode.SELECT_ASSETS ? timelineMultiSelectManager : assetMultiSelectManager,
  );

  function handleTimelineGroupingChange(grouping: TimelineGrouping) {
    const anchor = getTimelineTopVisibleAnchor(timelineManager);
    timelineGrouping = grouping;
    temporalAnchor = anchor;
  }

  function handleTimelineBucketActivate(bucket: ActivatableTimelineBucket) {
    if (!isBrowseTimeline || assetMultiSelectManager.selectionActive) {
      return;
    }

    const result = getTimelineBucketZoomTarget(bucket);
    if (!result) {
      return;
    }

    timelineGrouping = result.grouping;
    temporalAnchor = result.anchor;
  }

  function syncAlbumFilterUrl(nextFilters: FilterState) {
    const nextUrl = buildFilterStateUrl(page.url, nextFilters);
    // NOT a string compare: buildFilterStateUrl re-appends the filter params last, so an unchanged
    // state on `?make=Apple&at=…`-style URLs can come back re-ordered. See filter-target.ts.
    if (isFilterStateUrlUnchanged(page.url, nextUrl)) {
      return;
    }
    lastHandledFilterSearch = withoutAtParam(new URL(nextUrl, page.url.href).search);
    void goto(nextUrl, { replace: true, reset: false });
  }

  $effect(() => globalSearchManager.registerSearchablePageFilters(() => albumFilters));

  const clearAlbumSearch = () => {
    searchIsLoading = false;
    const nextUrl = buildSearchablePageUrl(page.url, '', albumFilters.sortOrder, albumFilters);
    if (!nextUrl) {
      return;
    }
    void goto(nextUrl, { replace: true, reset: false });
  };

  function clearAlbumTemporalFilter() {
    albumFilters = clearTimelineTemporalFilter(albumFilters);
    temporalAnchor = undefined;
    syncAlbumFilterUrl(albumFilters);
  }

  const onAlbumDelete = async ({ id }: { id: string }) => {
    if (id !== album.id) {
      return;
    }

    await backToAlbums();
    viewMode = AlbumPageViewMode.VIEW;
  };

  const onAlbumAddAssets = async ({ albumIds }: { albumIds: string[]; assetIds: string[] }) => {
    if (!albumIds.includes(album.id)) {
      return;
    }

    timelineMultiSelectManager.clear();
    await setModeToView();
  };

  const { Cast } = $derived(getGlobalActions($t));
  const keptActions = keepRouteData(() => (authUser() ? getAlbumActions($t, album) : undefined), Boolean);
  const Actions = $derived(keptActions.current);
  const { AddAssets, Upload } = $derived(getAlbumAssetsActions($t, album, timelineMultiSelectManager.assets));

  const Close = $derived({
    title: $t('go_back'),
    icon: mdiArrowLeft,
    onAction: handleEscape,
    $if: () => !assetViewerManager.isViewing,
    shortcuts: { key: 'Escape' },
  });
</script>

<!-- Local Omarchy layer: a merge, or an album from a selection undone (utils/album-merge, utils/album-from-selection),
     still says so with an event -->
<OnEvents
  {onAlbumDelete}
  {onAlbumAddAssets}
  {onAlbumRemoveAssets}
  onAssetsDelete={(assetIds) => {
    albumPins.forgetAssets(album.id, assetIds);
    return Promise.all([refreshAlbum(), invalidateActivities({ albumId: album.id })]);
  }}
/>
<AlbumStackEvents albumId={album.id} {timelineManager} />

<CommandPaletteDefaultProvider
  name={$t('album')}
  actions={[AddAssets, Upload, Close, ...(Actions ? Object.values(Actions) : [])]}
/>

{#snippet albumBarLeading()}
  <!-- Local Omarchy layer: the arrow keeps its size and a long name gives way (a phone's bar had squeezed the arrow of
       "Trip to Dubai with Magnus Carlsen · April 2024" to 15px) -->
  <IconButton
    shape="round"
    variant="ghost"
    color="secondary"
    icon={mdiArrowLeft}
    aria-label={$t('back')}
    class="shrink-0"
    onclick={() => backToAlbums()}
  />
  <!-- the bar's name saves through the SDK itself: the album's query reads the new name back -->
  <AlbumBarTitle {album} {isEditor} onUpdate={() => void refreshAlbum()} />
{/snippet}

{#snippet albumBarButtons()}
  {#if Actions}
    {#if Actions.Share.$if?.() ?? true}
      <Button
        leadingIcon={Actions.Share.icon}
        variant="ghost"
        size="small"
        color="secondary"
        onclick={(event: MouseEvent) => Actions.Share.onAction({ event, action: Actions.Share })}
        aria-label={$t('share')}
      >
        <span class="ws-action-label">{$t('share')}</span>
      </Button>
    {/if}
    {#if !narrowBar.current}
      <!-- Local Omarchy layer: one Play with its ways of showing the album on a screen (DESIGN.md, Album page): a
           slideshow here, Room across the room (never for To do, Villa or QR, which keep their photos out of sight) and
           Cast when a cast target is around. They stood side by side as three screen icons; Cast is in the View menu too -->
      {#if album.assetCount > 0}
        <ButtonContextMenu
          icon={mdiPlayOutline}
          title={$t('play')}
          color="secondary"
          offset={{ x: 175, y: 25 }}
          data-testid="album-play"
        >
          <MenuOption icon={mdiPresentationPlay} text={$t('slideshow')} onClick={handleStartSlideshow} />
          {#if !special}
            <MenuOption
              icon={mdiTelevisionPlay}
              text={$t('room')}
              onClick={() => goto(Route.room({ album: album.id }))}
              testId="album-room"
            />
          {/if}
          {#if Cast.$if?.() ?? true}
            <MenuOption
              icon={Cast.icon}
              text={$t('cast')}
              onClick={(event) => Cast.onAction({ action: Cast, event })}
            />
          {/if}
        </ButtonContextMenu>
      {/if}

      {#if isEditor}
        <IconButton
          variant="ghost"
          shape="round"
          color="secondary"
          aria-label={$t('add_photos')}
          onclick={startAddPhotos}
          icon={mdiImagePlusOutline}
        />
      {/if}

      {#if config.map.enabled}
        <AlbumMap {album} filters={albumFilters} />
      {/if}

      <ActionButton action={Actions.Download} />
    {/if}

    <!-- Local Omarchy layer: there for every album but To do, Villa and QR, since any other can be pinned to the
         sidebar (stores/pinned-albums) -->
    {#if isOwned || album.albumUsers.length > 1 || narrowBar.current || Actions.Pin.$if?.()}
      <ButtonContextMenu
        icon={mdiDotsVertical}
        title={$t('album_options')}
        color="secondary"
        offset={{ x: 175, y: 25 }}
      >
        {#if narrowBar.current}
          {#if isEditor}
            <MenuOption icon={mdiImagePlusOutline} text={$t('add_photos')} onClick={startAddPhotos} />
          {/if}
          {#if album.assetCount > 0}
            <MenuOption icon={mdiPresentationPlay} text={$t('slideshow')} onClick={handleStartSlideshow} />
            {#if !special}
              <MenuOption
                icon={mdiTelevisionPlay}
                text={$t('room_play')}
                onClick={() => goto(Route.room({ album: album.id }))}
                testId="album-room"
              />
            {/if}
          {/if}
          <ActionMenuItem action={Actions.Download} />
        {/if}
        {#if containsEditors}
          <MenuOption
            icon={showAlbumUsers ? mdiAccountEye : mdiAccountEyeOutline}
            text={showAlbumUsers ? $t('hide_asset_owners') : $t('view_asset_owners')}
            onClick={() => timelineManager.toggleShowAssetOwners()}
          />
        {/if}
        <AlbumStackMenuOptions />
        <ActionMenuItem action={Actions.Options} />
        {#if isOwned && album.assetCount > 0}
          <MenuOption
            icon={mdiImageOutline}
            text={$t('select_album_cover')}
            onClick={() => (viewMode = AlbumPageViewMode.SELECT_THUMBNAIL)}
          />
        {/if}

        <!-- Local Omarchy layer: a vault's Gallery links nothing to a Space (gallery/edition) -->
        {#if !vaultEdition()}
          <LinkAlbumToSpaceMenuOption {album} onLinked={refreshAlbum} />
        {/if}
        <ActionMenuItem action={Actions.Pin} />
        <ActionMenuItem action={Actions.PinAlbum} />
        <ActionMenuItem action={Actions.MoveToFolder} />
        <ActionMenuItem action={Actions.Merge} />
        <ActionMenuItem action={Actions.MoveToVault} />
        <ActionMenuItem action={Actions.ToggleTimeline} />
        <ActionMenuItem action={Actions.MakeBook} />
        <!-- Local Omarchy layer: A memory a day from this album, on a smart album, for Curator's owner (gallery/series) -->
        <ActionMenuItem action={Actions.MemoryADay} />
        <ActionMenuItem action={Actions.Delete} />
        <ActionMenuItem action={Actions.Leave} />
      </ButtonContextMenu>
    {/if}
  {/if}
{/snippet}

<!-- Local Omarchy layer: the filter button among the bar's icons below 768px (see filterButtonShown) -->
{#snippet albumTools()}
  {#if filterButtonShown}
    <BarFilterButton active={getActiveFilterCount(albumFilters) > 0} onclick={() => (filterCollapsed = false)} />
  {/if}
{/snippet}

<!-- Local Omarchy layer: the album lives in the shell like every page (2026-10-15): the sidebar stays, with the album
     lit in its tree, and the one bar carries its back arrow, its name (renamed in place), its dates and count and its
     own buttons, Share first. Selecting, adding photos and choosing a cover swap the bar for theirs (below the shell) -->
<UserPageLayout
  hideNavbar={viewMode !== AlbumPageViewMode.VIEW || assetMultiSelectManager.selectionActive}
  barFitsNavbar
  scrollbar={false}
  description={albumBarDescription}
  leading={albumBarLeading}
  buttons={albumBarButtons}
  barTools={narrowBar.current ? albumTools : undefined}
>
  <div class="flex h-full overflow-hidden" {@attach scrollMemoryClearer({ routeStartsWith: Route.albums() })}>
    <div class="relative w-full shrink">
      <!-- Local Omarchy layer: a box, not a second <main>: the album lives in the shell, whose main holds it -->
      <div class="relative h-full overflow-hidden">
        <div class="flex h-full" data-testid="discovery-timeline">
          <div class="h-full shrink-0">
            <div class="h-full overflow-hidden" data-testid="album-filter-panel-surface">
              {#if viewMode === AlbumPageViewMode.SELECT_ASSETS}
                {#key `picker-${album.id}`}
                  <FilterPanel
                    config={pickerFilterConfig}
                    bind:filters={pickerFilters}
                    {timeBuckets}
                    storageKey="gallery-filter-visible-sections-album-detail"
                    hidden={isTimelineEmpty}
                  />
                {/key}
              {:else}
                <!-- Keyed on the search too: switching between browse and query mode swaps the whole
                   suggestions provider, so the panel has to re-run it rather than keep browse facets. -->
                {#key `album-${album.id}:${showSearchResults ? `search-${committedSearchQuery.trim()}:${$lang}` : 'browse'}`}
                  <FilterPanel
                    config={albumFilterConfig}
                    bind:filters={albumFilters}
                    bind:collapsed={filterCollapsed}
                    externalToggle
                    timeBuckets={filterTimeBuckets}
                    storageKey="gallery-filter-visible-sections-album-detail"
                    hidden={isTimelineEmpty && !showSearchResults}
                    personNames={albumPersonNames}
                    tagNames={albumTagNames}
                    onFiltersChange={syncAlbumFilterUrl}
                  />
                {/key}
              {/if}
            </div>
          </div>

          <div class="flex flex-1 flex-col overflow-hidden">
            {#if viewMode === AlbumPageViewMode.SELECT_ASSETS && getActiveFilterCount(pickerFilters) > 0}
              <ActiveFiltersBar
                filters={pickerFilters}
                resultCount={totalAssetCount}
                personNames={pickerPersonNames}
                tagNames={pickerTagNames}
                onRemoveFilter={(type, id) => {
                  pickerFilters = handlePhotosRemoveFilter(pickerFilters, type, id);
                }}
                onClearAll={() => {
                  pickerFilters = clearFilters(pickerFilters);
                }}
              />
            {:else if viewMode !== AlbumPageViewMode.SELECT_ASSETS}
              {#snippet albumFiltersBar()}
                <ActiveFiltersBar
                  embedded
                  filters={albumFilters}
                  resultCount={showSearchResults ? searchTotal : totalAssetCount}
                  personNames={albumPersonNames}
                  tagNames={albumTagNames}
                  ownerNames={albumOwnerNames}
                  onRemoveFilter={(type, id) => {
                    if (type === 'timeline') {
                      clearAlbumTemporalFilter();
                    } else {
                      albumFilters = handlePhotosRemoveFilter(albumFilters, type, id);
                      syncAlbumFilterUrl(albumFilters);
                    }
                  }}
                  onClearAll={() => {
                    albumFilters = clearFilters(albumFilters);
                    temporalAnchor = undefined;
                    syncAlbumFilterUrl(albumFilters);
                  }}
                  searchQuery={committedSearchQuery}
                  onClearSearch={clearAlbumSearch}
                  onAddAllToCollection={handleAddAllToCollection}
                />
              {/snippet}
              <FilterToolbar
                class="ps-0"
                grouping={timelineGrouping}
                onGroupingChange={handleTimelineGroupingChange}
                showGrouping={isBrowseTimeline && !showSearchResults && !assetMultiSelectManager.selectionActive}
                showFilters={getActiveFilterCount(albumFilters) > 0 || showSearchResults}
                filters={albumFiltersBar}
                showFilterButton={filterButtonShown && !narrowBar.current}
                filterActive={getActiveFilterCount(albumFilters) > 0}
                onExpandFilters={() => (filterCollapsed = false)}
                showSearchButton={isBrowseTimeline && !assetMultiSelectManager.selectionActive}
                onSearch={() => globalSearchManager.open()}
              />
            {/if}

            {#if showSearchResults && viewMode !== AlbumPageViewMode.SELECT_ASSETS}
              <SmartSearchResults
                searchQuery={committedSearchQuery}
                bind:isLoading={searchIsLoading}
                bind:results={searchResults}
                reloadToken={searchReloadToken}
                filters={albumFilters}
                albumIds={searchAlbumIds}
                language={$lang}
                {isShared}
                total={searchTotal}
              />
            {:else if showFilteredEmptyState}
              <!-- Local Omarchy layer: Photos' own words for a filter that finds nothing, in the Empty State's grammar on
                   the gutter, as a Space's album says it; upstream centred an English line and a link -->
              <EmptyState
                title={$t('timeline_empty_filtered_title')}
                body={$t(
                  viewMode === AlbumPageViewMode.SELECT_ASSETS
                    ? 'space_album_no_photos_to_add_match_filters'
                    : 'timeline_empty_filtered_subtitle',
                )}
                action={{
                  label: $t('timeline_empty_clear_filters'),
                  onclick: () => {
                    if (viewMode === AlbumPageViewMode.SELECT_ASSETS) {
                      pickerFilters = clearFilters(pickerFilters);
                    } else {
                      albumFilters = clearFilters(albumFilters);
                      temporalAnchor = undefined;
                      syncAlbumFilterUrl(albumFilters);
                    }
                  },
                }}
                testId="empty-state-message"
              />
            {:else}
              <!-- Local Omarchy layer: the album's own timeline ends where it begins (TimelineBeginning), as Photos does,
                   while it is browsed unfiltered; the photo picker over it and choosing a cover do not -->
              <Timeline
                beginning={isBrowseTimeline && activeFilterCount === 0}
                enableRouting={viewMode === AlbumPageViewMode.SELECT_ASSETS ? false : true}
                leadingAssetIds={leadingPinnedIds}
                fallbackAssetFor={(id) => pinnedMenuAssets[id]}
                {album}
                {albumUsers}
                bind:timelineManager
                {options}
                assetInteraction={currentAssetIntersection}
                {isShared}
                {isSelectionMode}
                {singleSelect}
                {showArchiveIcon}
                {onSelect}
                onEscape={handleEscape}
                withStacked={true}
                onTimelineBucketActivate={isBrowseTimeline ? handleTimelineBucketActivate : undefined}
                temporalAnchor={isBrowseTimeline ? temporalAnchor : undefined}
                onTemporalAnchorResolved={isBrowseTimeline ? () => (temporalAnchor = undefined) : undefined}
                grouping={isBrowseTimeline ? timelineGrouping : 'day'}
                onGroupingChange={isBrowseTimeline ? handleTimelineGroupingChange : undefined}
              >
                {#if viewMode !== AlbumPageViewMode.SELECT_ASSETS}
                  {#if viewMode !== AlbumPageViewMode.SELECT_THUMBNAIL}
                    {#if inVillaSubAlbum}
                      <nav class="ws-villa-crumb" aria-label={$t('villa')} data-testid="villa-subalbum-breadcrumb">
                        <a href={villaFolderHref(null)}>{$t('villa')}</a>
                        {#each villaSubAlbumPath as folder (folder.id)}
                          <Icon icon={mdiChevronRight} size="14" aria-hidden={true} />
                          <a href={villaFolderHref(folder.id)}>{folder.name}</a>
                        {/each}
                      </nav>
                    {/if}
                    <!-- Local Omarchy layer: the album's details under the bar, scrolling away with its photos: how a smart,
                       special or hidden album works, its description, Curator's story, who it is shared with and the
                       people in it (its name, dates and count are in the bar) -->
                    <section class="ws-album-details">
                      <!-- Local Omarchy layer: a smart album says so, with Edit search and Stop updating; Curator keeps
                         it, so only for Curator's owner (curatorIsMine) -->
                      {#if curatorIsMine()}
                        <SmartAlbumBadge albumId={album.id} />
                      {/if}

                      <!-- Local Omarchy layer: a special album says how it works; empty, it says how photos get there
                         instead (below) -->
                      {#if special && album.assetCount > 0}
                        <p class="ws-album-note">{$t(special.words.note)}</p>
                      {/if}
                      <!-- Local Omarchy layer: hidden from my timeline (managers/album-folders) says so, with the way back
                         right beside it -->
                      {#if !special && albumFolders.hiddenFromTimeline(album.id)}
                        <p class="ws-album-note ws-album-hidden-note" data-testid="album-hidden-note">
                          <span class="ws-hidden-mark">
                            <Icon icon={mdiEyeOffOutline} size="14" aria-hidden={true} />
                            {$t('album_not_in_photos')}
                          </span>
                          {$t('album_not_in_photos_note')}
                          <button
                            type="button"
                            class="ws-empty-link"
                            onclick={() => albumFolders.toggleTimeline(album)}
                          >
                            {$t('album_show_in_photos')}
                          </button>
                        </p>
                      {/if}

                      <!-- rbac-6: owner-only — the server populates album.sharedSpaceLinks only for
                         the album owner, so this self-hides for every other caller. -->
                      <AlbumSharedSpaceLinks {album} />

                      <!-- Local Omarchy layer: the field for an editor (on a phone one quiet line while it is empty), the
                           words for everyone else, and for a viewer of an album without any, nothing, not even the
                           details' gap (components/omarchy/AlbumDescriptionField) -->
                      {#if isEditor || album.description}
                        <div class="ws-album-description">
                          <AlbumDescriptionField id={album.id} {isEditor} description={album.description ?? ''} />
                        </div>
                      {/if}
                      <!-- Local Omarchy layer: the story of the event or trip the album holds, Curator's, so only for
                         Curator's owner (curatorIsMine) -->
                      {#if curatorIsMine()}
                        <AlbumStory albumId={album.id} description={album.description ?? ''} />
                      {/if}

                      <!-- who it is shared with, people and a link, as one row that opens the Share sheet -->
                      {#if !vaultEdition() && (album.albumUsers.length > 1 || (album.hasSharedLink && isOwned))}
                        <button
                          type="button"
                          class="ws-album-shared"
                          onclick={(event) => Actions?.Share.onAction({ event, action: Actions.Share })}
                        >
                          <span>{$t('shared_with')}</span>
                          <span class="ws-album-shared-people">
                            {#each album.albumUsers.filter(({ user }) => user.id !== authUser()?.id) as { user } (user.id)}
                              <UserAvatar {user} size="sm" />
                            {/each}
                          </span>
                          {#if album.hasSharedLink && isOwned}
                            <span class="ws-album-shared-links">
                              <Icon icon={mdiLink} size="14" aria-hidden={true} />
                              {$t('shared_links')}
                            </span>
                          {/if}
                        </button>
                      {/if}

                      <AlbumPeopleStrip
                        albumId={album.id}
                        selected={albumFilters.personIds}
                        onToggle={toggleAlbumPerson}
                        onMore={() => (filterCollapsed = false)}
                      />
                    </section>

                    {#if isBrowseTimeline && activeFilterCount === 0}
                      {#if isVillaRoot}
                        <VillaSubAlbumsSection albumId={album.id} activeFolderId={villaFolderId} />
                      {/if}
                      {#if showAlbumPinnedStrip}
                        <AlbumPinnedSection
                          albumId={album.id}
                          assetInteraction={assetMultiSelectManager}
                          {albumUsers}
                          {showArchiveIcon}
                          viewportWidth={timelineManager?.viewportWidth}
                          spacing={timelineManager?.justifiedLayoutOptions?.spacing}
                          resolveAsset={(id) =>
                            timelineManager?.getHiddenAsset?.(id) ??
                            timelineManager?.getTimelineMonthByAssetId(id)?.findAssetById({ id })}
                          onAssetsResolved={(resolved) => (pinnedMenuAssets = resolved)}
                        />
                      {/if}
                    {/if}
                  {/if}

                  {#if album.assetCount === 0 && special}
                    <div class="ws-empty">
                      <h2 class="ws-empty-title">{$t(special.words.emptyTitle)}</h2>
                      <p class="ws-empty-body">{$t(special.words.emptyBody)}</p>
                      <div class="ws-empty-actions">
                        <button
                          type="button"
                          class="ws-empty-action"
                          onclick={() => (viewMode = AlbumPageViewMode.SELECT_ASSETS)}
                        >
                          {$t('select_photos')}
                        </button>
                      </div>
                    </div>
                  {:else if album.assetCount === 0}
                    <!-- Local Omarchy layer: the Empty State on the gutter, as a Space's album and the special albums
                         say it; upstream centred "ADD PHOTOS" over a rounded grey slab that was the button -->
                    <div id="empty-album">
                      <EmptyState
                        title={$t('space_album_empty_title')}
                        body={$t(isEditor ? 'album_empty_body' : 'space_album_empty_subtitle_viewer')}
                        action={isEditor
                          ? { label: $t('select_photos'), onclick: () => (viewMode = AlbumPageViewMode.SELECT_ASSETS) }
                          : undefined}
                      />
                    </div>
                  {/if}
                {/if}
              </Timeline>
            {/if}
          </div>
        </div>

        {#if showActivityStatus}
          <div class="absolute inset-e-0 bottom-0 z-2 me-12 mb-6">
            <ActivityStatus
              disabled={!album.isActivityEnabled}
              isLiked={myLike}
              numberOfComments={commentCount}
              numberOfLikes={undefined}
              onFavorite={handleFavorite}
            />
          </div>
        {/if}
      </div>

      <!-- Local Omarchy layer: right-click menu on the album's photos (the owner: "a right click in albums that allows to
         reveal original photo in the photo view"), acting on the selection like the bar below; grouped into submenus -->
      {#if viewMode === AlbumPageViewMode.VIEW && (showSearchResults || timelineManager)}
        {const MenuActions = $derived(getAssetBulkActions($t, album))}
        {const owned = $derived(assetMultiSelectManager.isAllUserOwned)}
        {const canSetCover = $derived(isEditor && assetMultiSelectManager.assets.length === 1)}
        {const inVillaMenu = $derived(specialOwner === villaManager && owned && villaManager.offered)}
        {const otherSpecials = $derived(offeredSpecialAlbums().filter((other) => other !== specialOwner))}
        {const menuAlbumsCount = $derived(
          countEnabledActions(MenuActions.AddToAlbum, MenuActions.NewAlbum) + (canSetCover ? 1 : 0),
        )}
        {const menuMoveCount = $derived(
          owned
            ? (inVillaMenu ? 2 : 0) +
                otherSpecials.length +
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
          withStackItems={false}
          reveal
          assetInteraction={assetMultiSelectManager}
          albumsCount={menuAlbumsCount}
          moveCount={menuMoveCount}
          moveShortcut={inVillaMenu ? '⇧V' : ''}
          hasDownload
          hasShare={countEnabledActions(MenuActions.CreateSharedLink) > 0}
          editCount={menuEditCount}
        >
          <FavoriteAction
            menuItem
            removeFavorite={assetMultiSelectManager.isAllFavorite}
            onFavorite={handleBulkFavorite}
          />
          {#if isEditor && owned}
            <PinAlbumAssetsAction albumId={album.id} menuItem />
          {/if}
          {#snippet albums()}
            <ActionMenuItem action={MenuActions.AddToAlbum} hint />
            <ActionMenuItem action={MenuActions.NewAlbum} hint />
            {#if canSetCover}
              <hr />
              <MenuOption
                text={$t('set_as_album_cover')}
                icon={mdiImageOutline}
                onClick={() => updateThumbnailUsingCurrentSelection()}
              />
            {/if}
          {/snippet}
          {#snippet move()}
            {#if owned}
              {#if inVillaMenu}
                <VillaMoveMenuAction albumId={album.id} activeFolderId={villaFolderId} menuItem />
                <hr />
              {/if}
              {#each otherSpecials as other (other.key)}
                <SpecialAlbumAction special={other} menuItem onArchive={handleBulkArchive} />
              {/each}
              <hr />
              <MoveToActions menuItem />
              <hr />
              <ArchiveAction menuItem unarchive={assetMultiSelectManager.isAllArchived} onArchive={handleBulkArchive} />
              <SetVisibilityAction menuItem onVisibilitySet={handleSetVisibility} />
            {/if}
          {/snippet}
          {#snippet downloads()}
            <DownloadAction menuItem filename={album.albumName} />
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
            {#if owned && specialOwner}
              <SpecialAlbumAction
                special={specialOwner}
                fromAlbumId={inVillaSubAlbum ? album.id : undefined}
                done
                menuItem
              />
            {/if}
            <ActionMenuItem action={MenuActions.RemoveFromAlbum} hint />
            {#if owned}
              <DeleteAssetsAction menuItem onAssetDelete={handleRemoveAssets} onUndoDelete={handleUndoRemoveAssets} />
            {/if}
          {/snippet}
        </TileContextMenu>
      {/if}
    </div>
    {#if album.albumUsers.length > 1 && album && assetViewerManager.isShowActivityPanel && authManager.authenticated && !assetViewerManager.isViewing}
      <div class="flex">
        <div
          transition:fly={{ duration: 150 }}
          id="activity-panel"
          class="z-2 w-90 overflow-y-auto transition-all md:w-115 dark:border-l dark:border-s-immich-dark-gray"
          translate="yes"
        >
          <ActivityViewer disabled={!album.isActivityEnabled} albumUsers={album.albumUsers} albumId={album.id} />
        </div>
      </div>
    {/if}
  </div>
</UserPageLayout>

{#if assetMultiSelectManager.selectionActive}
  <AssetSelectControlBar>
    {const Actions = $derived(getAssetBulkActions($t, album))}
    <CommandPaletteDefaultProvider name={$t('assets')} actions={Object.values(Actions)} />
    <!-- Local Omarchy layer: the actions in groups split by hairlines (SelectionGroup), as on Photos: the selection
         itself, what keeps or shares it (Add to album by its name, where it was a bare +), a special album's way out,
         and the rest under the ⋮ -->
    <SelectionGroup>
      <SelectAllAction
        timelineManager={showSearchResults ? undefined : timelineManager}
        assetInteraction={assetMultiSelectManager}
        onSelectAll={showSearchResults
          ? () => selectAllSearchResults(searchResults, assetMultiSelectManager)
          : undefined}
      />
    </SelectionGroup>
    <SelectionGroup>
      {#if specialOwner === villaManager && assetMultiSelectManager.isAllUserOwned}
        <span class="ws-select-labelled contents">
          <VillaMoveMenuAction albumId={album.id} activeFolderId={villaFolderId} />
        </span>
      {/if}
      <span class="ws-select-labelled contents"><ActionButton action={Actions.AddToAlbum} type="button" /></span>
      <ActionButton action={Actions.CreateSharedLink} />
      <!-- #763: no isAllUserOwned gate — a favorite is a per-user overlay row, so any asset the
               viewer can read is favoritable, including another member's in a shared space. -->
      <FavoriteAction removeFavorite={assetMultiSelectManager.isAllFavorite} onFavorite={handleBulkFavorite}
      ></FavoriteAction>
      {#if isEditor && assetMultiSelectManager.isAllUserOwned}
        <PinAlbumAssetsAction albumId={album.id} bindShortcut={showSearchResults} />
      {/if}
    </SelectionGroup>
    <!-- Local Omarchy layer: in a special album (or Villa sub-album) its way out (Mark done, Remove from Villa) puts
             the photos back where they came from; its key does the same -->
    {#if specialOwner && assetMultiSelectManager.isAllUserOwned}
      <SelectionGroup>
        <span class="ws-primary-action contents">
          <SpecialAlbumAction special={specialOwner} fromAlbumId={inVillaSubAlbum ? album.id : undefined} done />
        </span>
      </SelectionGroup>
    {/if}
    <SelectionGroup>
      <ButtonContextMenu icon={mdiDotsVertical} title={$t('menu')} offset={{ x: 175, y: 25 }}>
        <DownloadAction menuItem filename={album.albumName} />
        {#if assetMultiSelectManager.isAllUserOwned}
          <RotateAction />
          <ActionMenuItem action={Actions.ChangeDate} />
          <ActionMenuItem action={Actions.ChangeDescription} />
          <ActionMenuItem action={Actions.ChangeLocation} />
          <MoveToActions menuItem />
          <ArchiveAction menuItem unarchive={assetMultiSelectManager.isAllArchived} onArchive={handleBulkArchive} />
          {#each offeredSpecialAlbums() as other (other.key)}
            {#if other !== specialOwner}
              <SpecialAlbumAction special={other} menuItem onArchive={handleBulkArchive} />
            {/if}
          {/each}
          <SetVisibilityAction menuItem onVisibilitySet={handleSetVisibility} />
          <!-- Stack / Unstack, as on Photos; not over search results, which have no timeline to reload -->
          {#if !showSearchResults}<AlbumStackBulkActions />{/if}
        {/if}
        {#if isEditor && assetMultiSelectManager.assets.length === 1}
          <MenuOption
            text={$t('set_as_album_cover')}
            icon={mdiImageOutline}
            onClick={() => updateThumbnailUsingCurrentSelection()}
          />
        {/if}

        <ActionMenuItem action={Actions.Tag} />

        <ActionMenuItem action={Actions.RemoveFromAlbum} />
        {#if assetMultiSelectManager.isAllUserOwned}
          <DeleteAssetsAction menuItem onAssetDelete={handleRemoveAssets} onUndoDelete={handleUndoRemoveAssets} />
        {/if}
      </ButtonContextMenu>
    </SelectionGroup>
  </AssetSelectControlBar>
{:else if viewMode === AlbumPageViewMode.SELECT_ASSETS}
  <ControlAppBar onClose={handleCloseSelectAssets} class="ws-select-bar">
    {#snippet leading()}
      <p class="text-lg dark:text-immich-dark-fg">
        {#if !timelineMultiSelectManager.selectionActive}
          {$t('add_to_album')}
        {:else}
          {$t('selected_count', { values: { count: timelineMultiSelectManager.assets.length } })}
        {/if}
      </p>
    {/snippet}

    {#snippet trailing()}
      <HeaderActionButton action={Upload} />
      <HeaderActionButton action={AddAssets} />
    {/snippet}
  </ControlAppBar>
{:else if viewMode === AlbumPageViewMode.SELECT_THUMBNAIL}
  <ControlAppBar onClose={() => (viewMode = AlbumPageViewMode.VIEW)} class="ws-select-bar">
    {#snippet leading()}
      {$t('select_album_cover')}
    {/snippet}
  </ControlAppBar>
{/if}

<style>
  ::placeholder {
    color: rgb(60, 60, 60);
    opacity: 0.6;
  }

  ::-ms-input-placeholder {
    /* Edge 12 -18 */
    color: white;
  }
</style>
