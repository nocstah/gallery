<script lang="ts">
  import { focusTrap } from '#lib/actions/focus-trap.ts';
  import { markRoot } from '#lib/actions/mark-root.ts';
  import OnEvents from '#lib/components/OnEvents.svelte';
  import AssetViewerNavBar from '#lib/components/asset-viewer/AssetViewerNavBar.svelte';
  import { preloadManager } from '#lib/components/asset-viewer/PreloadManager.svelte.ts';
  import NextAssetAction from '#lib/components/asset-viewer/actions/NextAssetAction.svelte';
  import PreviousAssetAction from '#lib/components/asset-viewer/actions/PreviousAssetAction.svelte';
  import AdjustPhoto from '#lib/components/curator/AdjustPhoto.svelte';
  import LiveEffects from '#lib/components/curator/LiveEffects.svelte';
  import LookUpCard from '#lib/components/curator/LookUpCard.svelte';
  import RemoveObjects from '#lib/components/curator/RemoveObjects.svelte';
  import StackPick from '#lib/components/curator/StackPick.svelte';
  import { adjustPhoto } from '#lib/components/curator/adjust-photo.svelte.ts';
  import { liveEffects } from '#lib/components/curator/live-effects.svelte.ts';
  import { lookUp } from '#lib/components/curator/look-up.svelte.ts';
  import { removeObjects } from '#lib/components/curator/remove-objects.svelte.ts';
  import { stackPick } from '#lib/components/curator/stack-pick.svelte.ts';
  import { ProjectionType } from '#lib/constants.ts';
  import { curatorOffers } from '#lib/gallery/libraries/library-context.svelte.ts';
  import type { CuratorFeature } from '#lib/gallery/libraries/library-file.ts';
  import { useViewerZoom } from '#lib/gallery/motion/viewer-zoom.ts';
  import SpatialSceneViewer from '#lib/gallery/spatial/SpatialSceneViewer.svelte';
  import { spatialSceneState } from '#lib/gallery/spatial/spatial-scene.svelte.ts';
  import { getAlbumStackStripIdsQuery, stackStrip, viewerAlbumId } from '#lib/gallery/stack/album-stack-strip.ts';
  import { getViewerSpace } from '#lib/gallery/viewer-space.ts';
  import { assetViewerManager } from '#lib/managers/asset-viewer-manager.svelte.ts';
  import { authManager } from '#lib/managers/auth-manager.svelte.ts';
  import { EditToolType, editManager } from '#lib/managers/edit/edit-manager.svelte.ts';
  import type { TimelineAsset } from '#lib/managers/timeline-manager/types.ts';
  import {
    createActivityMutation,
    deleteActivityMutation,
    getActivityStatisticsQuery,
    getMyLikeQuery,
  } from '#lib/queries/activity.query.ts';
  import { getAssetInfoQuery, getAssetOcrQuery } from '#lib/queries/asset.query.ts';
  import { createQuery, executeMutation, queryClient } from '#lib/queries/client.ts';
  import { getFacesQuery } from '#lib/queries/face.query.ts';
  import { QueryKeys } from '#lib/queries/query-keys.ts';
  import { getStackQuery } from '#lib/queries/stack.query.ts';
  import { getAssetActions } from '#lib/services/asset.service.ts';
  import { mediaQueryManager } from '#lib/stores/media-query-manager.svelte.ts';
  import { ocrManager } from '#lib/stores/ocr.svelte.ts';
  import { alwaysLoadOriginalVideo } from '#lib/stores/preferences.store.ts';
  import { SlideshowNavigation, SlideshowState, slideshowStore } from '#lib/stores/slideshow.store.ts';
  import { getAssetMediaUrl, getSharedLink, handlePromiseError } from '#lib/utils.ts';
  import { navigateToAsset } from '#lib/utils/asset-utils.ts';
  import { curatorIsMine } from '#lib/utils/curator.ts';
  import { handleError } from '#lib/utils/handle-error.ts';
  import { InvocationTracker } from '#lib/utils/invocationTracker.ts';
  import { navigate } from '#lib/utils/navigation.ts';
  import { SlideshowHistory } from '#lib/utils/slideshow-history.ts';
  import { getAltText } from '#lib/utils/thumbnail-util.ts';
  import { toTimelineAsset } from '#lib/utils/timeline-util.ts';
  import {
    AssetMediaSize,
    AssetTypeEnum,
    ReactionType,
    type AlbumResponseDto,
    type AssetResponseDto,
    type PersonResponseDto,
    type StackResponseDto,
  } from '@immich/sdk';
  import { CommandPaletteDefaultProvider, Icon, shortcuts } from '@immich/ui';
  import { mdiStarFourPointsOutline } from '@mdi/js';
  import { type MutationMeta } from '@tanstack/svelte-query';
  import { onDestroy, onMount } from 'svelte';
  import type { SwipeCustomEvent } from 'svelte-gestures';
  import { t } from 'svelte-i18n';
  import { cubicOut } from 'svelte/easing';
  import { fade, fly } from 'svelte/transition';
  import { browser } from '$app/env';
  import Thumbnail from '../assets/thumbnail/Thumbnail.svelte';
  import ActivityStatus from './ActivityStatus.svelte';
  import ActivityViewer from './ActivityViewer.svelte';
  import DetailPanel from './DetailPanel.svelte';
  import ImagePanoramaViewer from './ImagePanoramaViewer.svelte';
  import OcrButton from './OcrButton.svelte';
  import PhotoViewer from './PhotoViewer.svelte';
  import SlideshowBar from './SlideshowBar.svelte';
  import SlideshowMetadataOverlay from './SlideshowMetadataOverlay.svelte';
  import VideoWrapperViewer from './VideoWrapperViewer.svelte';
  import EditorPanel from './editor/EditorPanel.svelte';
  import CropArea from './editor/transform-tool/CropArea.svelte';
  import TrimArea from './editor/trim-tool/trim-area.svelte';

  export type AssetCursor = {
    current: AssetResponseDto;
    nextAsset?: AssetResponseDto;
    previousAsset?: AssetResponseDto;
  };

  interface Props {
    cursor: AssetCursor;
    showNavigation?: boolean;
    withStacked?: boolean;
    isShared?: boolean;
    album?: AlbumResponseDto;
    person?: PersonResponseDto;
    onAssetChange?: (asset: AssetResponseDto) => void;
    onClose?: (assetId: string) => void;
    onRandom?: () => Promise<{ id: string } | undefined>;
  }

  let {
    cursor,
    showNavigation = true,
    withStacked = false,
    isShared = false,
    album,
    person,
    onAssetChange,
    onClose,
    onRandom,
  }: Props = $props();

  const {
    restartProgress: restartSlideshowProgress,
    stopProgress: stopSlideshowProgress,
    slideshowNavigation,
    slideshowState,
    slideshowRepeat,
    slideshowAutoplay,
  } = slideshowStore;
  const stackThumbnailSize = 60;
  const stackSelectedThumbnailSize = 65;

  let previewStackedAsset: AssetResponseDto | undefined = $state();

  const asset = $derived(previewStackedAsset ?? cursor.current);
  useViewerZoom(() => asset.id);
  // Local Omarchy layer: Curator's tools and cards open only for Curator's owner (utils/curator's curatorIsMine), each
  // where this library's Curator offers what it is for (gallery/libraries). The bar offers them to no one else; this
  // keeps one that the owner's session left open shut for the next account
  const curatorTools = $derived(curatorIsMine());
  const curatorTool = (feature: CuratorFeature) => curatorTools && curatorOffers(feature);
  // Local Omarchy layer: Curator's object-removal brush replaces the photo viewer and its controls while it is open
  const brushing = $derived(
    curatorTool('restore') && removeObjects.assetId === asset.id && asset.type === AssetTypeEnum.Image,
  );
  // Local Omarchy layer: Curator's effects panel (Live Photo effects, cinematic), which holds the viewer like the brush
  const livening = $derived(
    curatorTool('live') && liveEffects.assetId === asset.id && asset.type === AssetTypeEnum.Image,
  );
  // Local Omarchy layer: Curator's Adjust panel (light, colour, filters, straighten), which holds the viewer the same way
  const adjusting = $derived(
    curatorTool('live') && adjustPhoto.assetId === asset.id && asset.type === AssetTypeEnum.Image,
  );
  const inCuratorTool = $derived(brushing || livening || adjusting);
  const ownStack = $derived(authManager.authenticated && asset.ownerId === authManager.user.id);
  let deletedStackId = $state<string>();
  const currentStackId = $derived(withStacked && !authManager.isSharedLink ? cursor.current.stack?.id : undefined);
  const stackId = $derived(currentStackId === deletedStackId ? undefined : currentStackId);
  const activityParams = $derived({ albumId: album?.id ?? '', assetId: asset.id });
  const isActivityEnabled = $derived(!!album && isShared && authManager.authenticated);
  let sharedLink = getSharedLink();
  const queries = {
    stack: createQuery(() => ({ ...getStackQuery(stackId ?? ''), enabled: !!stackId })),
    stackStripIds: createQuery(() => ({
      ...getAlbumStackStripIdsQuery(stackId ?? '', viewerAlbumId(album)),
      enabled: !!stackId,
    })),
    activityStatistics: createQuery(() => ({
      ...getActivityStatisticsQuery(activityParams),
      enabled: isActivityEnabled,
    })),
    myLike: createQuery(() => ({ ...getMyLikeQuery(activityParams), enabled: isActivityEnabled })),
    ocr: createQuery(() => ({ ...getAssetOcrQuery(asset.id), enabled: !sharedLink })),
    faces: createQuery(() => ({ ...getFacesQuery(asset.id), enabled: !sharedLink })),
  };
  const stack = $derived(
    queries.stack.data?.assets.some(({ id }) => id === cursor.current.id) ? queries.stack.data : undefined,
  );
  const strip = $derived(stackStrip(stack, queries.stackStripIds.data ?? undefined));
  const commentCount = $derived(queries.activityStatistics.data?.comments ?? 0);
  const likeCount = $derived(queries.activityStatistics.data?.likes ?? 0);
  const myLike = $derived(queries.myLike.data ?? null);
  const ocrData = $derived(queries.ocr.data ?? []);
  const assetFaces = $derived(queries.faces.data ?? []);
  const nextAsset = $derived(cursor.nextAsset);
  const previousAsset = $derived(cursor.previousAsset);
  const { spaceId } = $derived.by(getViewerSpace());
  let fullscreenElement = $state<Element>();

  let isPlayingOriginalVideo = $state($alwaysLoadOriginalVideo);
  let slideshowStartAssetId = $state<string>();

  const setPlayOriginalVideo = (value: boolean) => {
    isPlayingOriginalVideo = value;
  };

  const handleFavorite = async () => {
    if (!album || !album.isActivityEnabled) {
      return;
    }

    const meta: MutationMeta = { error: { toast: 'errors.unable_to_change_favorite' } };
    await (myLike
      ? executeMutation(() => deleteActivityMutation(meta), [{ id: myLike.id }])
      : executeMutation(
          () => createActivityMutation(meta),
          [{ activityCreateDto: { ...activityParams, type: ReactionType.Like } }],
        ));
  };

  const onAssetUpdate = (updatedAsset: AssetResponseDto) => {
    if (asset.id !== updatedAsset.id) {
      return;
    }

    cursor = { ...cursor, current: updatedAsset };
    if (assetViewerManager.asset?.id === updatedAsset.id) {
      assetViewerManager.setAsset(updatedAsset);
    }
  };

  const onAssetsRestore = (assetIds: string[]) => {
    if (assetIds.includes(asset.id)) {
      onAssetUpdate({ ...asset, isTrashed: false });
    }
  };

  const onAssetsUndoArchive = async (assets: TimelineAsset[]) => {
    if (assets.length === 0) {
      return;
    }
    const restoredAsset = assets[0];
    await assetViewerManager.setAssetId(restoredAsset.id);
    await navigate({ targetRoute: 'current', assetId: restoredAsset.id });
  };

  const onStackDelete = ({ id }: { id: string }) => {
    deletedStackId = id;
    closeViewer();
  };

  const onStackUpdate = ({ id, assets }: StackResponseDto) => {
    if (stackId === id && assets.every((stackedAsset) => stackedAsset.id !== cursor.current.id)) {
      showStackedAsset(assets[0]);
    }
  };

  const showStackedAsset = (stackedAsset: AssetResponseDto) => {
    cursor = { ...cursor, current: { ...stackedAsset, stack: cursor.current.stack } };
  };

  const onPersonThumbnailReady = ({ id: personId }: { id: string }) => {
    if (person && person.id !== personId) {
      return;
    }

    return queryClient.invalidateQueries({ queryKey: QueryKeys.faces({ id: asset.id }) });
  };

  // Local Omarchy layer: on a phone Info is a sheet over most of the screen (see `sheet`), so a photo opens on its own
  // there, as a phone's photo app opens it, whatever the panel was left at (before the first paint, so it never shows);
  // moving on from photo to photo keeps it
  if (mediaQueryManager.maxMd) {
    assetViewerManager.closeDetailPanel();
  }

  onMount(() => {
    syncAssetViewerOpenClass(true);
    const slideshowStateUnsubscribe = slideshowState.subscribe((value) => {
      if (value === SlideshowState.PlaySlideshow) {
        slideshowHistory.reset();
        slideshowHistory.queue(toTimelineAsset(asset));
        handlePromiseError(handlePlaySlideshow());
      } else if (value === SlideshowState.StopSlideshow) {
        handlePromiseError(handleStopSlideshow());
      }
    });

    const slideshowNavigationUnsubscribe = slideshowNavigation.subscribe((value) => {
      if (value !== SlideshowNavigation.Shuffle) {
        return;
      }

      slideshowHistory.reset();
      slideshowHistory.queue(toTimelineAsset(asset));
    });

    return () => {
      slideshowStateUnsubscribe();
      slideshowNavigationUnsubscribe();
    };
  });

  onDestroy(() => {
    removeObjects.close();
    liveEffects.close();
    adjustPhoto.close();
    stackPick.close();
    assetViewerManager.resetPanelState();
    syncAssetViewerOpenClass(false);
    preloadManager.destroy();
  });

  const closeViewer = () => {
    onClose?.(asset.id);
  };

  const closeEditor = async () => {
    if (editManager.hasAppliedEdits) {
      const refreshedAsset = await queryClient.query(getAssetInfoQuery({ id: asset.id, spaceId }));
      onAssetChange?.(refreshedAsset);
      assetViewerManager.setAsset(refreshedAsset);
    }
    assetViewerManager.closeEditor();
  };

  const tracker = new InvocationTracker();
  const navigateAsset = (order?: 'previous' | 'next') => {
    if (!order) {
      if ($slideshowState === SlideshowState.PlaySlideshow) {
        order = $slideshowNavigation === SlideshowNavigation.AscendingOrder ? 'previous' : 'next';
      } else {
        return;
      }
    }

    preloadManager.cancelBeforeNavigation(order);

    if (tracker.isActive()) {
      return;
    }

    void tracker.invoke(async () => {
      const isShuffle =
        $slideshowState === SlideshowState.PlaySlideshow && $slideshowNavigation === SlideshowNavigation.Shuffle;

      let hasNext: boolean;

      if (isShuffle) {
        hasNext = order === 'previous' ? slideshowHistory.previous() : slideshowHistory.next();
        if (!hasNext) {
          const asset = await onRandom?.();
          if (asset) {
            slideshowHistory.queue(asset);
            hasNext = true;
          }
        }
      } else {
        hasNext =
          order === 'previous' ? await navigateToAsset(cursor.previousAsset) : await navigateToAsset(cursor.nextAsset);
      }

      if ($slideshowState !== SlideshowState.PlaySlideshow) {
        return;
      }

      if (hasNext) {
        $restartSlideshowProgress = true;
        return;
      }

      if ($slideshowRepeat && slideshowStartAssetId) {
        await assetViewerManager.setAssetId(slideshowStartAssetId, spaceId);
        $restartSlideshowProgress = true;
        return;
      }

      await handleStopSlideshow();
    }, $t('error_while_navigating'));
  };

  // Local Omarchy layer: a version just kept in the Adjust panel is shown in its place, on top of the stack, as stepping
  // through the stack would show it
  const showVersion = (version: AssetResponseDto) => {
    previewStackedAsset = undefined;
    cursor.current = version;
  };

  const navigateStack = (direction: 'previous' | 'next') => {
    if (!strip || !withStacked || assetViewerManager.isShowEditor || inCuratorTool) {
      return;
    }
    const currentIndex = strip.assets.findIndex(({ id }) => id === asset.id);
    if (currentIndex === -1) {
      return;
    }
    const nextIndex = direction === 'previous' ? currentIndex - 1 : currentIndex + 1;
    if (nextIndex < 0 || nextIndex >= strip.assets.length) {
      return;
    }
    showStackedAsset(strip.assets[nextIndex]);
  };

  /** Slide show mode */

  let assetViewerHtmlElement = $state<HTMLElement>();
  // Local Omarchy layer: the focus lands on the viewer's own start (the photo named, out of sight, before the controls)
  // rather than on its first control: focused there with nothing pressed (a photo opened cold), Go back drew its focus
  // ring and its tooltip over the photo. A screen reader hears which photo it is; the first Tab reaches Go back.
  let viewerStart = $state<HTMLElement>();
  const trapOptions = { initialFocus: () => viewerStart };

  const slideshowHistory = new SlideshowHistory((asset) => {
    handlePromiseError(assetViewerManager.setAssetId(asset.id, spaceId).then(() => ($restartSlideshowProgress = true)));
  });

  const handleVideoStarted = () => {
    if ($slideshowState === SlideshowState.PlaySlideshow) {
      $stopSlideshowProgress = true;
    }
  };

  const handlePlaySlideshow = async () => {
    slideshowStartAssetId = asset.id;
    if (!$slideshowAutoplay) {
      $slideshowState = SlideshowState.PauseSlideshow;
    }
    try {
      await assetViewerHtmlElement?.requestFullscreen?.();
    } catch (error) {
      handleError(error, $t('errors.unable_to_enter_fullscreen'));
      $slideshowState = SlideshowState.StopSlideshow;
    }
  };

  const handleStopSlideshow = async () => {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      }
    } catch (error) {
      handleError(error, $t('errors.unable_to_exit_fullscreen'));
    } finally {
      $stopSlideshowProgress = true;
      $slideshowState = SlideshowState.None;
    }
  };

  const handleStackedAssetMouseEvent = (isMouseOver: boolean, stackedAsset: AssetResponseDto) => {
    previewStackedAsset = isMouseOver ? stackedAsset : undefined;
  };

  let isFullScreen = $derived(!!fullscreenElement);

  $effect(() => {
    if (album && !album.isActivityEnabled && commentCount === 0) {
      assetViewerManager.closeActivityPanel();
    }
  });

  const syncAssetViewerOpenClass = (isOpen: boolean) => {
    if (browser) {
      document.body.classList.toggle('asset-viewer-open', isOpen);
    }
  };

  $effect(() => {
    void asset;
    ocrManager.clear();
  });

  let lastCursor = $state<AssetCursor>();

  $effect(() => {
    if (cursor.current.id === lastCursor?.current.id) {
      return;
    }
    if (lastCursor) {
      preloadManager.updateAfterNavigation(lastCursor, cursor, sharedLink);
    }
    if (!lastCursor) {
      preloadManager.initializePreloads(cursor, sharedLink);
    }
    lastCursor = cursor;
  });

  const viewerKind = $derived.by(() => {
    if (brushing) {
      return 'RemoveObjects';
    }
    if (livening) {
      return 'LiveEffects';
    }
    if (adjusting) {
      return 'AdjustPhoto';
    }
    if (previewStackedAsset) {
      return previewStackedAsset.type === AssetTypeEnum.Image ? 'PhotoViewer' : 'StackVideoViewer';
    }
    if (assetViewerManager.isShowEditor && editManager.selectedTool?.type === EditToolType.Trim) {
      return 'TrimArea';
    }
    if (asset.type === AssetTypeEnum.Video) {
      return 'VideoViewer';
    }
    if (assetViewerManager.isPlayingMotionPhoto && asset.livePhotoVideoId) {
      return 'LiveVideoViewer';
    }

    if (
      asset.exifInfo?.projectionType === ProjectionType.EQUIRECTANGULAR ||
      (asset.originalPath && asset.originalPath.toLowerCase().endsWith('.insp'))
    ) {
      return 'ImagePanaramaViewer';
    }
    if (assetViewerManager.isShowEditor && editManager.selectedTool?.type === EditToolType.Transform) {
      return 'CropArea';
    }
    if (spatialSceneState.isActive(asset) && !assetViewerManager.isShowEditor) {
      return 'SpatialSceneViewer';
    }
    return 'PhotoViewer';
  });

  const showActivityStatus = $derived(
    $slideshowState === SlideshowState.None &&
      isShared &&
      ((album && album.isActivityEnabled) || commentCount > 0) &&
      !queries.activityStatistics.isLoading,
  );
  const showOcrButton = $derived(
    $slideshowState === SlideshowState.None &&
      asset.type === AssetTypeEnum.Image &&
      !assetViewerManager.isShowEditor &&
      !inCuratorTool &&
      ocrData.length > 0,
  );
  const { Tag, TagPeople } = $derived(getAssetActions($t, asset));
  const showDetailPanel = $derived(
    asset.hasMetadata &&
      $slideshowState === SlideshowState.None &&
      assetViewerManager.isShowDetailPanel &&
      !assetViewerManager.isShowEditor &&
      !inCuratorTool,
  );

  const showActivityPanel = $derived(
    isShared && !!album && assetViewerManager.isShowActivityPanel && authManager.authenticated,
  );

  // Local Omarchy layer: a phone (below 768px), where the bar's actions are split between the top and the bottom edge
  // (AssetViewerNavBar): what else sits at the bottom stands on that bar (the rules under `data-phone` below). A panel
  // there (Info, the editor, an album's comments) is a sheet: the photo keeps the top of the screen, the sheet the rest
  // below it, as Adjust's panel sits below the photo, and none of the viewer's chrome stays over it (hidden, not
  // unmounted, so the keys still work). The sheet rises into place; reduced motion fades it.
  const phone = $derived(mediaQueryManager.maxMd);
  const sheet = $derived(phone && (showDetailPanel || assetViewerManager.isShowEditor || showActivityPanel));
  const panelFly = $derived(
    phone && !mediaQueryManager.reducedMotion ? { duration: 220, y: 48, easing: cubicOut } : { duration: 150 },
  );

  const onSwipe = (event: SwipeCustomEvent) => {
    if (assetViewerManager.zoom > 1) {
      return;
    }

    if (ocrManager.showOverlay) {
      return;
    }

    if (event.detail.direction === 'left') {
      navigateAsset('next');
    } else if (event.detail.direction === 'right') {
      navigateAsset('previous');
    }
  };
</script>

<CommandPaletteDefaultProvider name={$t('assets')} actions={[Tag, TagPeople]} />
<OnEvents
  {onAssetUpdate}
  {onAssetsRestore}
  {onAssetsUndoArchive}
  {onStackDelete}
  {onStackUpdate}
  {onPersonThumbnailReady}
/>

<svelte:document
  bind:fullscreenElement
  {@attach shortcuts([
    { shortcut: { key: 'ArrowUp' }, onShortcut: () => navigateStack('previous') },
    { shortcut: { key: 'ArrowDown' }, onShortcut: () => navigateStack('next') },
  ])}
></svelte:document>

<section
  id="immich-asset-viewer"
  class="fixed inset-s-0 top-0 grid size-full grid-cols-4 grid-rows-[64px_1fr] overflow-hidden bg-black"
  data-phone={phone || undefined}
  use:markRoot={phone ? 'ws-viewer-phone' : undefined}
  data-sheet={sheet || undefined}
  {@attach focusTrap(trapOptions)}
  bind:this={assetViewerHtmlElement}
>
  <h2 class="sr-only" tabindex="-1" bind:this={viewerStart} data-viewer-start>
    {$getAltText(toTimelineAsset(asset))}
  </h2>
  <!-- Local Omarchy layer: the photo lights the room. Its thumbnail, blurred far past recognition and dimmed, fills the
       space around it, and crossfades as you move on (omarchy-world.css .ws-ambient). -->
  {#key asset.id}
    <div
      class="ws-ambient"
      aria-hidden="true"
      style:background-image="url({getAssetMediaUrl({
        id: asset.id,
        size: AssetMediaSize.Thumbnail,
        cacheKey: asset.thumbhash,
      })})"
      transition:fade={{ duration: 450 }}
    ></div>
  {/key}
  <!-- Top navigation bar -->
  {#if $slideshowState === SlideshowState.None && !assetViewerManager.isShowEditor && !inCuratorTool}
    <div
      class="pointer-events-none col-span-4 col-start-1 row-span-1 row-start-1 transition-transform"
      data-viewer-chrome
    >
      <AssetViewerNavBar
        {asset}
        {album}
        {person}
        {stack}
        onClose={onClose ? () => onClose(stack?.primaryAssetId ?? asset.id) : undefined}
        {isPlayingOriginalVideo}
        {setPlayOriginalVideo}
      />
    </div>
  {/if}

  {#if $slideshowState !== SlideshowState.None}
    <div class="absolute inset-s-0 top-0 flex w-full justify-start">
      <SlideshowBar
        {isFullScreen}
        assetType={previewStackedAsset?.type ?? asset.type}
        onSetToFullScreen={() => assetViewerHtmlElement?.requestFullscreen?.()}
        onPrevious={() => navigateAsset('previous')}
        onNext={() => navigateAsset('next')}
        onClose={() => ($slideshowState = SlideshowState.StopSlideshow)}
      />
    </div>
  {/if}

  {#if $slideshowState === SlideshowState.None && showNavigation && !assetViewerManager.isShowEditor && !assetViewerManager.isFaceEditMode && !inCuratorTool && previousAsset}
    <div class="col-span-1 col-start-1 row-span-full row-start-1 my-auto justify-self-start" data-viewer-chrome>
      <PreviousAssetAction onPreviousAsset={() => navigateAsset('previous')} />
    </div>
  {/if}

  <!-- Asset Viewer -->
  <div
    data-viewer-content
    data-testid="viewer-content"
    class="relative z-[-1] col-span-4 col-start-1 row-span-full row-start-1"
  >
    {#if viewerKind === 'StackVideoViewer'}
      <VideoWrapperViewer
        asset={previewStackedAsset!}
        cacheKey={previewStackedAsset!.thumbhash}
        projectionType={previewStackedAsset!.exifInfo?.projectionType}
        loopVideo={true}
        onPreviousAsset={() => navigateAsset('previous')}
        onNextAsset={() => navigateAsset('next')}
        onClose={closeViewer}
        onVideoEnded={() => navigateAsset()}
        onVideoStarted={handleVideoStarted}
        playOriginalVideo={isPlayingOriginalVideo}
      />
    {:else if viewerKind === 'LiveVideoViewer'}
      <VideoWrapperViewer
        {asset}
        assetId={asset.livePhotoVideoId!}
        cacheKey={asset.thumbhash}
        projectionType={asset.exifInfo?.projectionType}
        loopVideo={$slideshowState !== SlideshowState.PlaySlideshow}
        onPreviousAsset={() => navigateAsset('previous')}
        onNextAsset={() => navigateAsset('next')}
        onVideoEnded={() => (assetViewerManager.isPlayingMotionPhoto = false)}
        playOriginalVideo={isPlayingOriginalVideo}
      />
    {:else if viewerKind === 'RemoveObjects'}
      <RemoveObjects {asset} onClose={() => removeObjects.close()} />
    {:else if viewerKind === 'LiveEffects'}
      <LiveEffects {asset} onClose={() => liveEffects.close()} />
    {:else if viewerKind === 'AdjustPhoto'}
      <AdjustPhoto {asset} onClose={() => adjustPhoto.close()} onKept={showVersion} />
    {:else if viewerKind === 'ImagePanaramaViewer'}
      <ImagePanoramaViewer {asset} {ocrData} />
    {:else if viewerKind === 'TrimArea'}
      <TrimArea {asset} />
    {:else if viewerKind === 'CropArea'}
      <CropArea {asset} />
    {:else if viewerKind === 'SpatialSceneViewer'}
      <SpatialSceneViewer {asset} />
    {:else if viewerKind === 'PhotoViewer'}
      <PhotoViewer cursor={{ ...cursor, current: asset }} {sharedLink} {ocrData} {assetFaces} {onSwipe} />
    {:else if viewerKind === 'VideoViewer'}
      <VideoWrapperViewer
        {asset}
        cacheKey={asset.thumbhash}
        projectionType={asset.exifInfo?.projectionType}
        loopVideo={$slideshowState !== SlideshowState.PlaySlideshow}
        extendedControls
        onPreviousAsset={() => navigateAsset('previous')}
        onNextAsset={() => navigateAsset('next')}
        onClose={closeViewer}
        onVideoEnded={() => navigateAsset()}
        onVideoStarted={handleVideoStarted}
        playOriginalVideo={isPlayingOriginalVideo}
      />
    {/if}

    {#if showActivityStatus}
      <div class="ws-viewer-foot absolute inset-e-0 bottom-0 me-8 mb-20">
        <ActivityStatus
          disabled={!album?.isActivityEnabled}
          isLiked={myLike}
          numberOfComments={commentCount}
          numberOfLikes={likeCount}
          onFavorite={handleFavorite}
        />
      </div>
    {/if}

    <!-- Local Omarchy layer: Curator's "Pick the best" for the stack in view -->
    {#if curatorTool('picks') && stack && stackPick.stackId === stack.id && !inCuratorTool && $slideshowState === SlideshowState.None}
      {const pickedStack = $derived(stack)}
      <StackPick
        stackId={pickedStack.id}
        onClose={() => stackPick.close()}
        onShow={(id) => {
          const found = pickedStack.assets.find((a) => a.id === id);
          if (found) {
            cursor.current = found;
            previewStackedAsset = undefined;
          }
        }}
      />
    {:else if curatorTool('chat') && lookUp.on && asset.type === AssetTypeEnum.Image && !inCuratorTool && $slideshowState === SlideshowState.None}
      <LookUpCard assetId={asset.id} onClose={() => (lookUp.on = false)} />
    {/if}

    {#if showOcrButton}
      <div class="ws-viewer-foot absolute inset-e-0 bottom-0 me-6 mb-6 drop-shadow-[0_0_1px_rgba(0,0,0,0.4)]">
        <OcrButton />
      </div>
    {/if}

    {#if $slideshowState !== SlideshowState.None}
      <SlideshowMetadataOverlay {asset} />
    {/if}
  </div>

  {#if $slideshowState === SlideshowState.None && showNavigation && !assetViewerManager.isShowEditor && !assetViewerManager.isFaceEditMode && !inCuratorTool && nextAsset}
    <div class="col-span-1 col-start-4 row-span-full row-start-1 my-auto justify-self-end" data-viewer-chrome>
      <NextAssetAction onNextAsset={() => navigateAsset('next')} />
    </div>
  {/if}

  {#if showDetailPanel || assetViewerManager.isShowEditor}
    <div
      transition:fly={panelFly}
      id="detail-panel"
      data-testid="detail-panel"
      class={[
        'row-span-4 row-start-1 overflow-y-auto bg-light transition-all dark:border-l dark:border-s-immich-dark-gray',
        showDetailPanel ? 'w-90' : 'w-100',
      ]}
      translate="yes"
    >
      {#if showDetailPanel}
        <DetailPanel {asset} {assetFaces} currentAlbum={album} />
      {:else if assetViewerManager.isShowEditor}
        <EditorPanel {asset} onClose={closeEditor} />
      {/if}
    </div>
  {/if}

  {#if strip && withStacked && !assetViewerManager.isShowEditor && !inCuratorTool && $slideshowState === SlideshowState.None}
    <div
      id="stack-slideshow"
      data-testid="stack-slideshow"
      class="absolute bottom-0 col-span-4 col-start-1 w-fit max-w-full"
      data-viewer-chrome
    >
      <div class="no-wrap horizontal-scrollbar relative flex flex-row overflow-x-auto overflow-y-hidden">
        <!-- Local Omarchy layer: ask Curator for the stack's best photo -->
        {#if ownStack && lookUp.answers('picks')}
          <div class="flex items-center px-1 pb-2">
            <button
              type="button"
              class="grid size-12 place-items-center rounded-xl border border-white/10 bg-black/55 text-white backdrop-blur-md transition-colors hover:bg-black/75"
              title={$t('stack_pick')}
              aria-label={$t('stack_pick')}
              onclick={() => stack && stackPick.open(stack.id)}
            >
              <Icon icon={mdiStarFourPointsOutline} size="20" />
            </button>
          </div>
        {/if}
        {#each strip.assets as stackedAsset (stackedAsset.id)}
          <div
            class={['relative inline-block px-1 pb-2 transition-all']}
            style:bottom={stackedAsset.id === asset.id ? '0' : '-10px'}
          >
            <Thumbnail
              imageClass={stackedAsset.id === asset.id ? 'border-2 border-white' : 'brightness-70'}
              brokenAssetClass="text-xs"
              asset={toTimelineAsset(stackedAsset)}
              onClick={() => {
                showStackedAsset(stackedAsset);
                previewStackedAsset = undefined;
              }}
              onMouseEvent={({ isMouseOver }) => handleStackedAssetMouseEvent(isMouseOver, stackedAsset)}
              readonly
              thumbnailSize={stackedAsset.id === asset.id ? stackSelectedThumbnailSize : stackThumbnailSize}
              showStackedIcon={false}
              disableLinkMouseOver
            />

            {#if stackedAsset.id === asset.id}
              <div class="flex w-full place-content-center place-items-center">
                <div class="mt-0.5 flex size-2 rounded-full bg-white"></div>
              </div>
            {/if}
          </div>
        {/each}
      </div>
    </div>
  {/if}

  {#if showActivityPanel && album}
    <div
      transition:fly={panelFly}
      id="activity-panel"
      class="row-span-5 row-start-1 w-90 overflow-y-auto transition-all md:w-115 dark:border-l dark:border-s-immich-dark-gray"
      translate="yes"
    >
      <ActivityViewer
        disabled={!album.isActivityEnabled}
        assetType={asset.type}
        albumUsers={album.albumUsers}
        albumId={album.id}
        assetId={asset.id}
      />
    </div>
  {/if}
</section>

<style>
  #immich-asset-viewer {
    contain: layout;
  }

  /* Local Omarchy layer: a phone (see `phone`). What sits at the bottom stands on the bottom bar: the stack's strip on
     it, and over both the text-in-photo button, an album's hearts and comments and a video's controls
     (VideoNativeViewer), each lifted by --ws-viewer-foot, what the bar and the strip take of the screen's foot */
  #immich-asset-viewer[data-phone] {
    --ws-viewer-bar-h: 0px;
    --ws-viewer-strip-h: 0px;
    --ws-viewer-foot: calc(var(--ws-viewer-bar-h) + var(--ws-viewer-strip-h));
  }
  :global(#immich-asset-viewer[data-phone]:not([data-sheet]):has(.ws-viewer-bottom)) {
    --ws-viewer-bar-h: calc(3.5rem + env(safe-area-inset-bottom, 0px));
  }
  /* the strip's tallest photo (the one on screen) with its dot under it */
  #immich-asset-viewer[data-phone]:not([data-sheet]):has(> #stack-slideshow) {
    --ws-viewer-strip-h: 5.25rem;
  }
  #immich-asset-viewer[data-phone] > #stack-slideshow {
    bottom: var(--ws-viewer-bar-h);
  }
  #immich-asset-viewer[data-phone] .ws-viewer-foot {
    bottom: var(--ws-viewer-foot);
  }
  /* Curator's cards hang from under the top bar: they end above the foot */
  #immich-asset-viewer[data-phone] :global(:is(.lookup, .pick)) {
    max-height: calc(100% - 5.75rem - var(--ws-viewer-foot));
  }
  /* what Curator makes on request waits in the bottom-left corner of the window (routes/+layout): over the bottom
     bar it would hide share and favourite, so while the viewer is open on a phone it waits above them (the root's
     data-ws-viewer-phone, actions/mark-root: a body:has() made Chrome style the whole page on any change in it) */
  :global(:root[data-ws-viewer-phone] .ws-curator-corner) {
    bottom: calc(0.75rem + 3.5rem + env(safe-area-inset-bottom, 0px));
  }

  /* the sheet: the photo on top, the panel below it on the theme's ground behind one hairline, clear of the home
     indicator; the viewer's chrome is off the screen meanwhile */
  #immich-asset-viewer[data-sheet] {
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: minmax(0, 2fr) minmax(0, 3fr);
  }
  #immich-asset-viewer[data-sheet] > [data-viewer-chrome] {
    display: none;
  }
  #immich-asset-viewer[data-sheet] > [data-viewer-content] {
    grid-column: 1;
    grid-row: 1;
  }
  #immich-asset-viewer[data-sheet] > :is(#detail-panel, #activity-panel) {
    grid-column: 1;
    grid-row: 2;
    width: auto;
    border-inline-start: 0;
    border-top: 1px solid var(--ws-hairline);
    padding-bottom: env(safe-area-inset-bottom, 0px);
    overscroll-behavior: contain;
  }
  /* the sheet's own close and name stay at its top, over one hairline, while what it says scrolls under them */
  #immich-asset-viewer[data-sheet] > #detail-panel :global(.ws-detail-head) {
    position: sticky;
    top: 0;
    z-index: 1;
    margin: -0.5rem -0.5rem 0;
    padding: 0.5rem;
    border-bottom: 1px solid var(--ws-hairline);
    background: var(--immich-ui-light);
  }

  .horizontal-scrollbar::-webkit-scrollbar {
    width: 8px;
    height: 10px;
  }

  /* Track */
  .horizontal-scrollbar::-webkit-scrollbar-track {
    background: #000000;
    border-radius: 16px;
  }

  /* Handle */
  .horizontal-scrollbar::-webkit-scrollbar-thumb {
    background: rgba(159, 159, 159, 0.408);
    border-radius: 16px;
  }

  /* Handle on hover */
  .horizontal-scrollbar::-webkit-scrollbar-thumb:hover {
    background: #adcbfa;
    border-radius: 16px;
  }
</style>
