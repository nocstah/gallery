<script lang="ts">
  import Thumbhash from '#lib/components/Thumbhash.svelte';
  import { ProjectionType } from '#lib/constants.ts';
  import SpaceBadge from '#lib/gallery/space-badge/SpaceBadge.svelte';
  import { assetViewerManager } from '#lib/managers/asset-viewer-manager.svelte.ts';
  import { authManager } from '#lib/managers/auth-manager.svelte.ts';
  import { inspectorFeed } from '#lib/managers/inspector-link.svelte.ts';
  import { stackExpandManager } from '#lib/managers/stack-expand-manager.svelte.ts';
  import { thumbnailZoomManager } from '#lib/managers/thumbnail-zoom-manager.svelte.ts';
  import type { TimelineAsset } from '#lib/managers/timeline-manager/types.ts';
  import { mediaQueryManager } from '#lib/stores/media-query-manager.svelte.ts';
  import { locale, playVideoThumbnailOnHover } from '#lib/stores/preferences.store.ts';
  import { getAssetMediaUrl, getAssetPlaybackUrl } from '#lib/utils.ts';
  import { moveFocus } from '#lib/utils/focus-util.ts';
  import { currentUrlReplaceAssetId } from '#lib/utils/navigation.ts';
  import { getAltText } from '#lib/utils/thumbnail-util.ts';
  import { tileDateLabel } from '#lib/utils/timeline-dates.ts';
  import { AssetMediaSize, AssetVisibility, type UserResponseDto } from '@immich/sdk';
  import { Icon } from '@immich/ui';
  import {
    mdiArchiveArrowDownOutline,
    mdiArrowCollapseHorizontal,
    mdiCameraBurst,
    mdiCheckCircle,
    mdiFileGifBox,
    mdiHeart,
    mdiMagnifyPlusOutline,
    mdiMotionPauseOutline,
    mdiPin,
    mdiRotate360,
  } from '@mdi/js';
  import { onMount, untrack } from 'svelte';
  import { t } from 'svelte-i18n';
  import type { ClassValue } from 'svelte/elements';
  import { fade } from 'svelte/transition';
  import ImageThumbnail from './ImageThumbnail.svelte';
  import VideoThumbnail from './VideoThumbnail.svelte';
  import { livePhotoMark } from './live-mark';

  interface Props {
    asset: TimelineAsset;
    groupIndex?: number;
    thumbnailSize?: number;
    thumbnailWidth?: number;
    thumbnailHeight?: number;
    selected?: boolean;
    selectionCandidate?: boolean;
    disabled?: boolean;
    disableLinkMouseOver?: boolean;
    readonly?: boolean;
    showArchiveIcon?: boolean;
    showStackedIcon?: boolean;
    /** Local Omarchy layer: false where the grid cannot expand a stack in place (search results): a plain count */
    stackBadgeExpands?: boolean;
    /** Local Omarchy layer: the month this photo begins in the timeline grid ("SEP"), set on that photo only */
    monthMark?: string;
    /** Local Omarchy layer: false in a grid of favourites only (Favorites, the favourites filter), where a heart on
    every tile would say nothing */
    showFavoriteIcon?: boolean;
    /** Local Omarchy layer: true for photos pinned to the top of the current album */
    pinned?: boolean;
    imageClass?: ClassValue;
    brokenAssetClass?: ClassValue;
    albumUsers?: UserResponseDto[];
    onClick?: (asset: TimelineAsset) => void;
    onPreview?: (asset: TimelineAsset) => void;
    onSelect?: (asset: TimelineAsset) => void;
    onMouseEvent?: (event: { isMouseOver: boolean; selectedGroupIndex: number }) => void;
  }

  let {
    asset = $bindable(),
    groupIndex = 0,
    thumbnailSize = undefined,
    thumbnailWidth = undefined,
    thumbnailHeight = undefined,
    selected = false,
    selectionCandidate = false,
    disabled = false,
    disableLinkMouseOver = false,
    readonly = false,
    showArchiveIcon = false,
    showStackedIcon = true,
    stackBadgeExpands = true,
    monthMark = undefined,
    showFavoriteIcon = true,
    pinned = false,
    albumUsers = [],
    onClick = undefined,
    onPreview = undefined,
    onSelect = undefined,
    onMouseEvent = undefined,
    imageClass = '',
    brokenAssetClass = '',
  }: Props = $props();

  let usingMobileDevice = $derived(mediaQueryManager.pointerCoarse);
  let element: HTMLElement | undefined = $state();
  let mouseOver = $state(false);
  let loaded = $state(false);
  let thumbError = $state(false);
  let skipFade = $state(false);

  // Local Omarchy layer: opening the viewer hides the page underneath via visibility:hidden before the pointer moves
  // away, so mouseleave can miss; clearing mouseOver prevents stuck hover checks and hidden badges on close.
  $effect(() => {
    if (assetViewerManager.isViewing && mouseOver) {
      mouseOver = false;
    }
  });

  let width = $derived(thumbnailSize || thumbnailWidth || 235);
  let height = $derived(thumbnailSize || thumbnailHeight || 235);
  // Local Omarchy layer: a tile zoomed past what the thumbnail holds (the server thumbnail size, set to
  // 640px here) at this screen's pixel ratio loads the preview rendition instead of upscaling a thumbnail.
  const THUMBNAIL_PX = 640;
  // Without day labels the date travels on the photo itself, in data type ahead of the place, with its year unless it
  // is this year's (months share rows, and the bar names the month at the top of the view, not the one pointed at). It
  // comes from one kept formatter (utils/timeline-dates): building one per tile cost ~26µs, a hundred tiles a frame in
  // a fast scrub.
  const tilePlace = $derived([asset.city, asset.country].filter(Boolean).join(', '));
  const tileDate = $derived(
    thumbnailZoomManager.dayLabels || !asset.localDateTime ? '' : tileDateLabel(asset.localDateTime, $locale),
  );
  const tileMediaSize = $derived(
    Math.max(width || 0, height || 0) * (globalThis.devicePixelRatio ?? 1) > THUMBNAIL_PX * 1.15
      ? AssetMediaSize.Preview
      : AssetMediaSize.Thumbnail,
  );

  let assetOwner = $derived(albumUsers?.find((user) => user.id === asset.ownerId) ?? null);
  const showsHeart = $derived(!authManager.isSharedLink && asset.isFavorite && showFavoriteIcon);

  const onIconClickedHandler = (e?: MouseEvent) => {
    e?.stopPropagation();
    e?.preventDefault();
    if (!disabled) {
      onSelect?.($state.snapshot(asset));
    }
  };

  const callClickHandlers = () => {
    if (selected) {
      onIconClickedHandler();
      return;
    }
    onClick?.($state.snapshot(asset));
  };

  const handleClick = (e: MouseEvent) => {
    if (e.ctrlKey || e.metaKey) {
      window.open(currentUrlReplaceAssetId(asset.id), '_blank');
      return;
    }

    e.stopPropagation();
    e.preventDefault();
    callClickHandlers();
  };

  // Local Omarchy layer: the expanded stack this tile belongs to (cover included), its place in it, and whether
  // another expanded stack is under the pointer (stack-expand-manager)
  const stackGroup = $derived(stackExpandManager.groupOf(asset.id));
  const stackPlace = $derived(stackGroup ? stackExpandManager.position(asset.id) : undefined);
  const stackDimmed = $derived(!!stackExpandManager.spotlight && stackExpandManager.spotlight !== stackGroup);

  const onMouseEnter = () => {
    if (usingMobileDevice) {
      return;
    }
    mouseOver = true;
    stackExpandManager.spotlight = stackGroup;
    onMouseEvent?.({ isMouseOver: true, selectedGroupIndex: groupIndex });
    // Local Omarchy layer: the photo under the pointer (or with the keyboard focus, onfocus below) is the one the
    // inspector shows (managers/inspector-link); with no inspector open this only remembers it. Locked photos never
    // reach the inspector.
    if (asset.visibility !== AssetVisibility.Locked) {
      inspectorFeed.point(asset);
    }
  };

  const onMouseLeave = () => {
    mouseOver = false;
    if (stackGroup && stackExpandManager.spotlight === stackGroup) {
      stackExpandManager.spotlight = undefined;
    }
    onMouseEvent?.({ isMouseOver: false, selectedGroupIndex: groupIndex });
    inspectorFeed.unpoint(asset.id);
  };

  let timer: ReturnType<typeof setTimeout> | null = null;

  const preventContextMenu = (evt: Event) => evt.preventDefault();
  const disposeables: (() => void)[] = [];

  const clearLongPressTimer = () => {
    if (!timer) {
      return;
    }
    clearTimeout(timer);
    timer = null;
    for (const dispose of disposeables) {
      dispose();
    }
    disposeables.length = 0;
  };

  let startX: number = 0;
  let startY: number = 0;

  function longPress({ onLongPress }: { onLongPress: () => void }) {
    return (element: HTMLElement) => {
      let didPress = false;
      const start = (evt: PointerEvent) => {
        startX = evt.clientX;
        startY = evt.clientY;
        didPress = false;
        // Local Omarchy layer: on photo grids mouse/pen gestures are owned by actions/marquee-select.ts
        if (evt.pointerType !== 'touch' && element.closest('[data-ws-gestures]')) {
          return;
        }
        // 350ms for longpress. For reference: iOS uses 500ms for default long press, or 200ms for fast long press.
        timer = setTimeout(() => {
          onLongPress();
          element.addEventListener('contextmenu', preventContextMenu, { once: true });
          disposeables.push(() => element.removeEventListener('contextmenu', preventContextMenu));
          didPress = true;
        }, 350);
      };
      const click = (e: MouseEvent) => {
        if (!didPress) {
          return;
        }
        e.stopPropagation();
        e.preventDefault();
      };
      element.addEventListener('click', click);
      element.addEventListener('pointerdown', start, { capture: true });
      element.addEventListener('pointerup', clearLongPressTimer, { capture: true, passive: true });
      return () => {
        element.removeEventListener('click', click);
        element.removeEventListener('pointerdown', start, true);
        element.removeEventListener('pointerup', clearLongPressTimer, true);
      };
    };
  }
  function moveHandler(e: PointerEvent) {
    if (Math.abs(startX - e.clientX) >= 10 || Math.abs(startY - e.clientY) >= 10) {
      clearLongPressTimer();
    }
  }
  onMount(() => {
    document.addEventListener('scroll', clearLongPressTimer, { capture: true, passive: true });
    document.addEventListener('wheel', clearLongPressTimer, { capture: true, passive: true });
    document.addEventListener('contextmenu', clearLongPressTimer, { capture: true, passive: true });
    document.addEventListener('pointermove', moveHandler, { capture: true, passive: true });
    return () => {
      document.removeEventListener('scroll', clearLongPressTimer, true);
      document.removeEventListener('wheel', clearLongPressTimer, true);
      document.removeEventListener('contextmenu', clearLongPressTimer, true);
      document.removeEventListener('pointermove', moveHandler, true);
    };
  });
  const backgroundColorClass = $derived.by(() => {
    if (loaded && !selected) {
      return 'bg-transparent';
    }
    if (disabled) {
      return 'bg-gray-300';
    }
    return 'dark:bg-neutral-700 bg-neutral-200';
  });

  // Local Omarchy layer: a heart given while the photo is on screen (F, the viewer's heart) pops in, so the favourite
  // reads as done; one that was already there when the tile was made just sits there
  let favoritePop = $state(false);
  let wasFavorite = untrack(() => asset.isFavorite);
  $effect(() => {
    const favorite = asset.isFavorite;
    untrack(() => {
      if (favorite && !wasFavorite) {
        favoritePop = true;
      }
      wasFavorite = favorite;
    });
  });
</script>

<!-- Local Omarchy layer: data-peek-video is a video's playback address, so the peek on Space plays it (utils/tile-peek) -->
<div
  class={[
    'group flex overflow-hidden focus-visible:outline-none',
    backgroundColorClass,
    { 'rounded-xl': selected },
    disabled ? 'cursor-not-allowed' : 'cursor-pointer',
  ]}
  style:width="{width}px"
  style:height="{height}px"
  onmouseenter={onMouseEnter}
  onmouseleave={onMouseLeave}
  onfocus={() => {
    if (asset.visibility !== AssetVisibility.Locked) {
      inspectorFeed.point(asset);
    }
  }}
  onblur={() => inspectorFeed.unpoint(asset.id)}
  {@attach longPress({ onLongPress: () => onSelect?.($state.snapshot(asset)) })}
  onkeydown={(evt) => {
    if (evt.key === 'Enter') {
      callClickHandlers();
    } else if (evt.key === 'x') {
      onSelect?.(asset);
    }
    if (document.activeElement === element && evt.key === 'Escape') {
      moveFocus((element) => element.dataset.thumbnailFocusContainer === undefined, 'next');
    }
  }}
  onclick={handleClick}
  bind:this={element}
  data-asset={asset.id}
  data-thumbnail-focus-container
  data-stack-member={stackGroup ? true : undefined}
  data-stack-dimmed={stackDimmed ? true : undefined}
  data-selected={selected || undefined}
  data-month-start={monthMark ? true : undefined}
  data-peek-video={asset.isVideo ? getAssetPlaybackUrl({ id: asset.id, cacheKey: asset.thumbhash }) : undefined}
  data-readonly={readonly || undefined}
  data-disabled={disabled || undefined}
  tabindex={0}
  role="link"
>
  <div class="group absolute inset-y-0" style:width="inherit" style:height="inherit">
    <!-- Local Omarchy layer: ws-tile-media lets the selected state keep the photo full size -->
    <div
      class={[
        'ws-tile-media absolute size-full bg-transparent transition-transform select-none',
        { 'scale-[0.85]': selected },
      ]}
    >
      <ImageThumbnail
        class={['absolute group-focus-visible:rounded-lg', imageClass]}
        brokenAssetClass={['z-1 absolute group-focus-visible:rounded-lg', brokenAssetClass]}
        url={getAssetMediaUrl({ id: asset.id, size: tileMediaSize, cacheKey: asset.thumbhash })}
        altText={$getAltText(asset)}
        widthStyle="{width}px"
        heightStyle="{height}px"
        curve={selected}
        onComplete={(errored) => {
          const rect = element?.getBoundingClientRect();
          skipFade = !rect || rect.bottom < 0 || rect.top > window.innerHeight;
          loaded = true;
          thumbError = errored;
        }}
      />
      {#if asset.isVideo}
        <div class="pointer-events-none absolute size-full group-focus-visible:rounded-lg">
          <VideoThumbnail
            class="group-focus-visible:rounded-lg"
            url={getAssetPlaybackUrl({ id: asset.id, cacheKey: asset.thumbhash })}
            enablePlayback={mouseOver && $playVideoThumbnailOnHover}
            curve={selected}
            durationInSeconds={asset.duration ? asset.duration / 1000 : 0}
            playbackOnIconHover={!$playVideoThumbnailOnHover}
          />
        </div>
      {:else if asset.isImage && asset.livePhotoVideoId}
        <!-- Local Omarchy layer: a Live Photo wears its own mark (live-mark.ts), not a video's play, and only while the
             tile is pointed at or holds the focus (ws-live-badge, omarchy-world.css) -->
        <div class="pointer-events-none absolute size-full group-focus-visible:rounded-lg">
          <VideoThumbnail
            class="group-focus-visible:rounded-lg"
            url={getAssetPlaybackUrl({ id: asset.livePhotoVideoId, cacheKey: asset.thumbhash })}
            enablePlayback={mouseOver && $playVideoThumbnailOnHover}
            pauseIcon={livePhotoMark}
            playIcon={livePhotoMark}
            badgeClass="ws-live-badge"
            showTime={false}
            curve={selected}
            playbackOnIconHover={!$playVideoThumbnailOnHover}
          />
        </div>
      {:else if asset.isImage && asset.duration && mouseOver}
        <!-- GIF -->
        <div class="pointer-events-none absolute size-full">
          <ImageThumbnail
            class={imageClass}
            {brokenAssetClass}
            url={getAssetMediaUrl({ id: asset.id, size: 'original', cacheKey: asset.thumbhash })}
            altText={$getAltText(asset)}
            widthStyle="{width}px"
            heightStyle="{height}px"
            curve={selected}
          />
        </div>
      {/if}

      {#if (!loaded || thumbError) && asset.thumbhash}
        <Thumbhash
          base64ThumbHash={asset.thumbhash}
          data-testid="thumbhash"
          class={[
            'absolute top-0 object-cover group-focus-visible:rounded-lg',
            { 'rounded-xl': selected, hidden: skipFade },
          ]}
          style="width: {width}px; height: {height}px"
          draggable="false"
          fadeOut
        />
      {/if}

      <!-- icon overlay. Local Omarchy layer: ws-tile-overlay keeps its own size on a photo that lifts a lot (omarchy-world.css) -->
      <div class="ws-tile-overlay absolute inset-0 z-2">
        <!-- Gradient overlay on hover -->
        {#if !usingMobileDevice && !disabled && !asset.isVideo}
          <div
            class={[
              'absolute size-full bg-linear-to-b from-black/25 via-[transparent_25%] opacity-0 transition-opacity group-hover:opacity-100',
              { 'rounded-xl group-focus-visible:rounded-lg': selected },
            ]}
          ></div>
        {/if}

        <!-- Local Omarchy layer: the date and the place, captioned on the photo while it has focus -->
        {#if !disabled && (tileDate || tilePlace)}
          <p class={['ws-place', { 'ws-place-fav': showsHeart }]}>
            <span class="ws-place-date">{tileDate}</span>{tileDate && tilePlace ? ' · ' : ''}{tilePlace}
          </p>
        {/if}

        <!-- Local Omarchy layer: a month's first tile keeps its corner for the month mark (ws-month-mark) -->
        <SpaceBadge
          assetId={asset.id}
          enabled={!readonly}
          covered={mouseOver || selected || selectionCandidate || !!monthMark || pinned}
        />
        <!-- Local Omarchy layer: pinned to top of the current album (on the corner chip so it reads over bright photos,
             stepping aside past the selection check or sitting under the month mark instead of vanishing) -->
        {#if pinned}
          <span
            class="ws-tile-badge ws-pin-badge pointer-events-none absolute inset-s-0 top-0 z-2"
            data-aside={!readonly && (mouseOver || selected || selectionCandidate) ? '' : undefined}
            data-below-mark={monthMark ? '' : undefined}
            data-testid="pinned-icon"
            aria-hidden="true"
          >
            <Icon icon={mdiPin} size="16" aria-hidden={true} />
          </span>
        {/if}
        <!-- Favorite asset star -->
        {#if showsHeart}
          <div
            class={['absolute inset-s-2 bottom-2 z-2', { 'ws-favorite-pop': favoritePop }]}
            onanimationend={() => (favoritePop = false)}
          >
            <Icon data-icon-favorite data-testid="favorite-icon" icon={mdiHeart} size="24" class="text-white" />
          </div>
        {/if}

        <!-- Local Omarchy layer: who added it, in a shared album, on the corner badges' chip (ws-tile-badge), where it
             was white under a shadow -->
        {#if !!assetOwner}
          <div class="absolute inset-e-0 bottom-0 z-2 flex max-w-[50%] justify-end">
            <p class="ws-tile-badge ws-tile-badge-name">
              {assetOwner.name}
            </p>
          </div>
        {/if}

        {#if !authManager.isSharedLink && showArchiveIcon && asset.visibility === AssetVisibility.Archive}
          <div class={['absolute inset-s-2 z-2', showsHeart ? 'bottom-10' : 'bottom-2']}>
            <Icon
              data-icon-archive
              data-testid="archive-icon"
              icon={mdiArchiveArrowDownOutline}
              size="24"
              class="text-white"
            />
          </div>
        {/if}

        <!-- Local Omarchy layer: ws-tile-corner (here, on a video's play icon and on a photo stack's badge) is what sits
             at the top corner, which gives way to the month mark on a tile too narrow for both; each badge there is
             one chip, ws-tile-badge (omarchy-world.css) -->
        {#if asset.isImage && asset.projectionType === ProjectionType.EQUIRECTANGULAR}
          <div class="ws-tile-corner absolute inset-e-0 top-0 z-2 flex">
            <span class="ws-tile-badge">
              <Icon icon={mdiRotate360} size="16" />
            </span>
          </div>
        {/if}

        {#if asset.isImage && asset.duration}
          <div class="ws-tile-corner absolute inset-e-0 top-0 z-2 flex">
            <span class="ws-tile-badge">
              <Icon icon={mouseOver ? mdiMotionPauseOutline : mdiFileGifBox} size="16" />
            </span>
          </div>
        {/if}
      </div>

      <!-- lazy show the url on mouse over-->
      <!-- Local Omarchy layer: the link's name through i18n, as the photo's or the video's (was "Thumbnail URL") -->
      {#if !usingMobileDevice && mouseOver && !disableLinkMouseOver}
        <a
          class="absolute inset-y-0 z-2 w-full"
          style:cursor="unset"
          href={currentUrlReplaceAssetId(asset.id)}
          onclick={(evt) => evt.preventDefault()}
          tabindex={-1}
          aria-label={$t('thumbnail_link', { values: { isVideo: asset.isVideo } })}
        >
        </a>
      {/if}
      <!-- Stacked asset. Local Omarchy layer: the badge is a button that expands the stack in place.
           It sits after the hover link (same z-2 layer, later wins) so real clicks reach it;
           (stack-expand-manager) instead of opening the photo; click again to collapse. It is the corner's chip
           (ws-tile-badge), under a video's time (ws-tile-badge-low); a Live Photo's mark is gone at rest, so its stack
           keeps the corner as a still photo's does. -->
      {#if asset.stack && showStackedIcon && !stackBadgeExpands}
        <div
          data-testid="stack-icon"
          class={[
            'ws-tile-badge ws-stack-badge pointer-events-none absolute z-3',
            asset.isVideo ? 'ws-tile-badge-low inset-e-0' : 'ws-tile-corner inset-e-0 top-0',
          ]}
        >
          <p class="ws-tile-badge-text">{asset.stack.assetCount.toLocaleString($locale)}</p>
          <Icon icon={mdiCameraBurst} size="16" />
        </div>
      {:else if asset.stack && showStackedIcon}
        {const stackId = $derived(asset.stack.id)}
        {const expanded = $derived(stackExpandManager.isExpanded(stackId))}
        <button
          type="button"
          data-testid="stack-icon"
          class={[
            'ws-tile-badge ws-stack-badge absolute z-3',
            asset.isVideo ? 'ws-tile-badge-low inset-e-0' : 'ws-tile-corner inset-e-0 top-0',
          ]}
          aria-expanded={expanded}
          aria-label={expanded ? $t('collapse_stack') : $t('expand_stack')}
          title={expanded ? $t('collapse_stack') : $t('expand_stack')}
          onclick={(event) => {
            event.preventDefault();
            event.stopPropagation();
            void stackExpandManager.toggle(stackId, asset.id);
          }}
        >
          <p class="ws-tile-badge-text">{asset.stack.assetCount.toLocaleString($locale)}</p>
          <Icon icon={expanded ? mdiArrowCollapseHorizontal : mdiCameraBurst} size="16" />
        </button>
      {/if}
      {#if stackPlace}
        <span
          class="ws-tile-badge ws-stack-place pointer-events-none absolute inset-s-0 bottom-0 z-3"
          aria-hidden="true"
        >
          {stackPlace.index.toLocaleString($locale)} / {stackPlace.total.toLocaleString($locale)}
        </span>
      {/if}
      <!-- Local Omarchy layer: the month this photo begins (components/timeline/Month.svelte), over the badges; it steps
           aside from the corner while the selection check is there -->
      {#if monthMark}
        <span
          class="ws-month-mark"
          data-aside={!readonly && (mouseOver || selected || selectionCandidate) ? '' : undefined}
          aria-hidden="true"
        >
          {monthMark}
        </span>
      {/if}
    </div>

    {#if selectionCandidate}
      <div
        data-testid="selection-candidate"
        class={['absolute top-0 z-2 size-full bg-immich-primary opacity-40', { 'rounded-xl': selected }]}
        in:fade={{ duration: 100 }}
        out:fade={{ duration: 100 }}
      ></div>
    {/if}

    <!-- Select asset button  -->
    {#if !readonly && (mouseOver || selected || selectionCandidate)}
      <button
        type="button"
        onclick={onIconClickedHandler}
        class={['group/select absolute z-2 p-2 focus:outline-none', { 'cursor-not-allowed': disabled }]}
        role="checkbox"
        tabindex={-1}
        aria-checked={selected}
        {disabled}
      >
        {#if disabled}
          <Icon data-icon-select icon={mdiCheckCircle} size="24" class="text-zinc-800" />
        {:else if selected}
          <div class="rounded-full bg-[#D9DCEF] dark:bg-[#232932]">
            <Icon data-icon-select icon={mdiCheckCircle} size="24" class="text-primary" />
          </div>
        {:else}
          <Icon data-icon-select icon={mdiCheckCircle} size="24" class="text-white/80 group-hover/select:text-white" />
        {/if}
      </button>
    {/if}

    <!-- Preview asset button (visible on hover when any asset is selected) -->
    <!-- Local Omarchy layer: its name through i18n, as the photo's or the video's (was "Preview asset") -->
    {#if mouseOver && onPreview}
      <button
        type="button"
        onclick={(e) => {
          e.stopPropagation();
          e.preventDefault();
          onPreview?.($state.snapshot(asset));
        }}
        class="absolute inset-e-1 bottom-1 z-2 rounded-full bg-black/25 p-1.5 transition-colors hover:bg-black/50 focus:outline-none"
        in:fade={{ duration: 100 }}
        tabindex={-1}
        aria-label={$t('thumbnail_preview', { values: { isVideo: asset.isVideo } })}
      >
        <Icon icon={mdiMagnifyPlusOutline} size="20" class="text-white" />
      </button>
    {/if}

    <!-- Outline on focus -->
    <div
      class={[
        'pointer-events-none absolute z-1 size-full outline-immich-primary group-focus-visible:outline-4 group-focus-visible:-outline-offset-4 dark:outline-immich-dark-primary',
        { 'rounded-xl': selected },
      ]}
      data-outline
    ></div>
  </div>
</div>
