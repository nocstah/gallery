<script lang="ts">
  // Local Omarchy layer: a right-click menu for photos, like Google Photos / Finder. Right-clicking a photo
  // selects it (unless it is already part of the selection) and opens this menu at the cursor; the items
  // are the selection actions the page passes in, so they act on everything selected. A single photo that
  // belongs to a stack also gets the stack's own items: its cover expands or collapses it, any other photo
  // can become the cover or collapse it (timeline only). Works on any photo grid: the page says where the grid is and how to
  // find a photo by id, so search results get it too. Shift+right-click falls through to the browser's own menu.
  //
  // Grouped into three crisp zones (~6–10 top-level rows max on the busiest views):
  //   1. Quick 1-click actions (Favorite, Pin to top, Restore, Show in Photos)
  //   2. 1-level submenus (Move to, Albums, Stack, Download & share, Edit/Rotate) — each hides when empty and
  //      auto-promotes to a direct 1-click row when it holds only a single item
  //   3. Contextual exits & destructive actions (Fix match, Mark done / Remove from Villa, Remove from album/Space, Delete)
  import { stackPick } from '#lib/components/curator/stack-pick.svelte.ts';
  import ContextMenu from '#lib/components/shared-components/context-menu/ContextMenu.svelte';
  import MenuOption from '#lib/components/shared-components/context-menu/MenuOption.svelte';
  import { curatorOffers } from '#lib/gallery/libraries/library-context.svelte.ts';
  import MenuSubmenu from '#lib/gallery/menu/MenuSubmenu.svelte';
  import { createSubmenuContext } from '#lib/gallery/menu/submenu-context.svelte.ts';
  import { tileMenuNavigation } from '#lib/gallery/menu/tile-menu-navigation.ts';
  import type { AssetMultiSelectManager } from '#lib/managers/asset-multi-select-manager.svelte.ts';
  import { authManager } from '#lib/managers/auth-manager.svelte.ts';
  import { languageManager } from '#lib/managers/language-manager.svelte.ts';
  import { shareVideos } from '#lib/managers/share-video-manager.svelte.ts';
  import { stackExpandManager } from '#lib/managers/stack-expand-manager.svelte.ts';
  import { thumbnailZoomManager } from '#lib/managers/thumbnail-zoom-manager.svelte.ts';
  import type { TimelineAsset } from '#lib/managers/timeline-manager/types.ts';
  import { optionClickCallbackStore, selectedIdStore } from '#lib/stores/context-menu.store.ts';
  import { getAssetMediaUrl } from '#lib/utils.ts';
  import { copySubject } from '#lib/utils/copy-subject.ts';
  import { curatorIsMine } from '#lib/utils/curator.ts';
  import { revealInPhotos } from '#lib/utils/reveal.ts';
  import { canShareVideo } from '#lib/utils/share-video.ts';
  import { fromTimelinePlainDateTime } from '#lib/utils/timeline-util.ts';
  import { AssetMediaSize, AssetVisibility, getAssetInfo } from '@immich/sdk';
  import {
    mdiArrowCollapseHorizontal,
    mdiArrowExpandHorizontal,
    mdiContentCut,
    mdiDownloadOutline,
    mdiExportVariant,
    mdiFolderMoveOutline,
    mdiImageAlbum,
    mdiImageCheckOutline,
    mdiImageMultipleOutline,
    mdiImageSearch,
    mdiPencilOutline,
    mdiRotateRight,
    mdiSendOutline,
    mdiStarFourPointsOutline,
    mdiWhatsapp,
  } from '@mdi/js';
  import type { Snippet } from 'svelte';
  import { locale, t } from 'svelte-i18n';
  import { goto } from '$app/navigation';

  interface Props {
    /** the photo grid the menu serves, as a selector */
    grid: string;
    findAsset: (id: string) => TimelineAsset | undefined;
    /** the stack items (expand, collapse, make cover), which only the timeline can show the result of */
    withStackItems?: boolean;
    /** Show in Photos for one photo (utils/reveal): grids other than Photos' own timeline, an album or search results */
    reveal?: boolean;
    assetInteraction: AssetMultiSelectManager;
    /** Group 1 — quick 1-click actions (Restore, Favorite, Pin to top) */
    children?: Snippet;
    /** Albums submenu items (Add to album, New album, optional Set as album cover) */
    albums?: Snippet;
    albumsCount?: number;
    /** Move to submenu items (Villa sub-albums, To do / Villa / QR, Move to <library>, Archive, Locked Folder) */
    move?: Snippet;
    moveCount?: number;
    moveShortcut?: string;
    /** Bulk stack items (Stack, Unstack), merged with single-photo stack items in Stack ▸ */
    stack?: Snippet;
    stackCount?: number;
    /** Primary Download action item, combined with WhatsApp / Telegram / Copy subject and Share */
    downloads?: Snippet;
    hasDownload?: boolean;
    /** Create shared link action, grouped with downloads in Download & share ▸ */
    share?: Snippet;
    hasShare?: boolean;
    /** Edit submenu items (Rotate, Tag, Change date/location/description, optional Set as space cover) */
    edit?: Snippet;
    editCount?: number;
    /** When edit holds only Rotate actions (e.g. Archive), show "Rotate" with rotate icon instead of "Edit" */
    editVariant?: 'edit' | 'rotate';
    /** Group 3 — contextual exits and destructive actions (Fix match, Mark done, Remove from album/Space, Unlock, Delete) */
    more?: Snippet;
  }

  let {
    grid,
    findAsset,
    withStackItems = true,
    reveal = false,
    assetInteraction,
    children,
    albums,
    albumsCount = 2,
    move,
    moveCount = 2,
    moveShortcut = '',
    stack,
    stackCount = 0,
    downloads,
    hasDownload = true,
    share,
    hasShare = false,
    edit,
    editCount = 2,
    editVariant = 'edit',
    more,
  }: Props = $props();

  const submenu = createSubmenuContext();

  let isOpen = $state(false);
  let position = $state({ x: 0, y: 0 });
  let menuContainer: HTMLUListElement | undefined = $state();
  const uid = $props.id();
  const menuId = `tile-context-menu-${uid}`;

  type StackMenu = { stackId: string; assetId: string; isCover: boolean };
  let stackMenu = $state<StackMenu | undefined>();
  // Local Omarchy layer: subject lift for one of the owner's own photos
  let liftAsset = $state<TimelineAsset | undefined>();
  // Local Omarchy layer: the photo Show in Photos would open Photos at (one of the owner's own, not in the trash)
  let revealAsset = $state<TimelineAsset | undefined>();
  let selectedByMenu = false;
  let opening = 0;

  const resolveStack = async (asset: TimelineAsset): Promise<StackMenu | undefined> => {
    const user = authManager.authenticated ? authManager.user : undefined;
    if (!user || asset.ownerId !== user.id) {
      return;
    }
    if (asset.stack) {
      return { stackId: asset.stack.id, assetId: asset.id, isCover: true };
    }
    const stackId = stackExpandManager.stackOf(asset.id);
    if (stackId) {
      return { stackId, assetId: asset.id, isCover: false };
    }
    if (!thumbnailZoomManager.expandStacks) {
      return;
    }
    // with every stack spread out the timeline carries no stack data, so ask the server
    try {
      const { stack } = await getAssetInfo({ id: asset.id });
      if (stack && stack.primaryAssetId !== asset.id) {
        return { stackId: stack.id, assetId: asset.id, isCover: false };
      }
    } catch {
      // no stack items then
    }
  };

  const open = async (asset: TimelineAsset, x: number, y: number) => {
    const token = ++opening;
    submenu.close();
    // the stack items act on one photo
    const next = withStackItems && assetInteraction.assets.length === 1 ? await resolveStack(asset) : undefined;
    if (token !== opening) {
      return;
    }
    stackMenu = next;
    const user = authManager.authenticated ? authManager.user : undefined;
    // subject lift is Curator's, so it is offered to Curator's owner only (curatorIsMine), where this library's Curator
    // has its live tools (gallery/libraries); a photo in the trash is not copied from, as no video there is sent
    liftAsset =
      assetInteraction.assets.length === 1 &&
      asset.isImage &&
      !asset.isTrashed &&
      asset.visibility !== AssetVisibility.Locked &&
      user &&
      asset.ownerId === user.id &&
      curatorIsMine() &&
      curatorOffers('live')
        ? asset
        : undefined;
    revealAsset =
      reveal &&
      assetInteraction.assets.length === 1 &&
      user &&
      asset.ownerId === user.id &&
      !asset.isTrashed &&
      asset.visibility !== AssetVisibility.Locked
        ? asset
        : undefined;
    position = { x, y };
    isOpen = true;
    requestAnimationFrame(() => menuContainer?.focus());
  };

  // Local Omarchy layer: the menu's header says what it acts on: the photo (thumbnail, day, place) or the selection
  // (up to three thumbnails fanned, the count, the days it spans)
  const picked = $derived(isOpen ? assetInteraction.assets : []);
  const day = (asset: TimelineAsset, withYear = true) =>
    fromTimelinePlainDateTime(asset.localDateTime).toLocaleString(
      {
        weekday: withYear ? 'short' : undefined,
        month: 'short',
        day: 'numeric',
        year: withYear ? 'numeric' : undefined,
      },
      { locale: $locale ?? undefined },
    );
  const headline = $derived.by(() => {
    if (picked.length === 0) {
      return undefined;
    }
    if (picked.length === 1) {
      const [asset] = picked;
      return { title: day(asset), detail: [asset.city, asset.country].filter(Boolean).join(', ') };
    }
    // the earliest and the latest of them, in one pass (a selection can hold the whole library)
    let [first, last] = [picked[0], picked[0]];
    let [firstAt, lastAt] = [Infinity, -Infinity];
    for (const asset of picked) {
      const at = fromTimelinePlainDateTime(asset.localDateTime).toMillis();
      if (at < firstAt) {
        [first, firstAt] = [asset, at];
      }
      if (at > lastAt) {
        [last, lastAt] = [asset, at];
      }
    }
    const from = day(first, false);
    const to = day(last);
    return {
      title: $t('selected_count', { values: { count: picked.length } }),
      detail: from === day(last, false) ? to : `${from} – ${to}`,
    };
  });

  const onStackAction = (action: () => unknown) => {
    if (selectedByMenu) {
      assetInteraction.clear();
    }
    void action();
  };

  // Local Omarchy layer: the picked videos (and Live Photos' clips) made ready for a chat app by Curator and saved, when
  // all of them are the owner's and there are few enough to wait for (managers/share-video-manager).
  const SHARE_AT_MOST = 10;
  const shareable = $derived.by(() => {
    if (picked.length === 0 || picked.length > SHARE_AT_MOST) {
      return [];
    }
    return picked.every(canShareVideo) ? picked : [];
  });
  // MenuOption closes the menu before calling us, which clears `picked` and `shareable`. Capture the clips when
  // rendering the item, not after that close, so right-click downloads actually start.
  const shareClips = (app: 'whatsapp' | 'telegram') => {
    const clips = shareable;
    return () =>
      onStackAction(() => {
        for (const clip of clips) {
          shareVideos.start(clip.id, app, day(clip));
        }
      });
  };

  const submenuMode = (count: number): 'hidden' | 'inline' | 'submenu' =>
    count <= 0 ? 'hidden' : count === 1 ? 'inline' : 'submenu';

  const albumsMode = $derived(albums ? submenuMode(albumsCount) : 'hidden');
  const moveMode = $derived(move ? submenuMode(moveCount) : 'hidden');
  const editMode = $derived(edit ? submenuMode(editCount) : 'hidden');

  const singleStackCount = $derived.by(() => {
    if (!stackMenu) {
      return 0;
    }
    let count = 0;
    if (curatorIsMine() && curatorOffers('picks')) {
      count++;
    }
    if (stackMenu.isCover) {
      count++;
    } else {
      count++;
      if (stackExpandManager.isExpanded(stackMenu.stackId)) {
        count++;
      }
    }
    return count;
  });
  const totalStackCount = $derived(singleStackCount + (stack ? stackCount : 0));
  const stackMode = $derived(submenuMode(totalStackCount));

  const downloadCount = $derived(downloads && hasDownload ? 1 : 0);
  const shareCount = $derived(share && hasShare ? 1 : 0);
  const extraExportCount = $derived((shareable.length > 0 ? 2 : 0) + (liftAsset ? 1 : 0));
  const totalExportCount = $derived(downloadCount + shareCount + extraExportCount);
  const exportMode = $derived(submenuMode(totalExportCount));
  const exportText = $derived(shareCount > 0 ? $t('menu_download_and_share') : $t('download'));
  const exportIcon = $derived(shareCount > 0 ? mdiExportVariant : mdiDownloadOutline);

  const close = () => {
    // also drops an open that is still waiting on the server
    opening++;
    submenu.close();
    if (!isOpen) {
      return;
    }
    isOpen = false;
    $selectedIdStore = undefined;
  };

  const onContextMenu = (event: MouseEvent) => {
    if (event.shiftKey || !(event.target instanceof Element)) {
      return;
    }
    const tile = event.target.closest<HTMLElement>('[data-thumbnail-focus-container][data-asset]');
    const id = tile?.dataset.asset;
    if (!tile || !id || !document.querySelector(grid)?.contains(tile)) {
      return;
    }
    const asset = findAsset(id);
    if (!asset) {
      return;
    }
    event.preventDefault();
    selectedByMenu = !assetInteraction.hasSelectedAsset(id);
    if (selectedByMenu) {
      assetInteraction.clear();
      assetInteraction.selectAsset(asset);
    }
    void open(asset, event.clientX, event.clientY);
  };

  const onDocumentClick = (event: MouseEvent) => {
    if (!isOpen || !(event.target instanceof Node)) {
      return;
    }
    if (menuContainer?.contains(event.target)) {
      return;
    }
    if (event.target instanceof Element && event.target.closest('[data-submenu-portal]')) {
      return;
    }
    close();
  };

  // Hovering a regular root item schedules closing any open submenu (cancelled if the pointer enters the submenu panel)
  $effect(() => {
    const root = menuContainer;
    if (!isOpen || !root) {
      return;
    }
    const onMouseOver = (event: MouseEvent) => {
      if (!(event.target instanceof Element)) {
        return;
      }
      const item = event.target.closest<HTMLElement>('[role="menuitem"]');
      if (item && root.contains(item) && !item.dataset.submenuTrigger) {
        submenu.scheduleCloseOnSibling();
      }
    };
    root.addEventListener('mouseover', onMouseOver);
    return () => root.removeEventListener('mouseover', onMouseOver);
  });

  $effect(() => {
    if (isOpen) {
      $optionClickCallbackStore = close;
    }
  });

  // the menu belongs to the selection: when it goes away (Esc, the bar's ×), so does the menu
  $effect(() => {
    if (!assetInteraction.selectionActive) {
      close();
    }
  });

  $effect(() => () => submenu.destroy());
</script>

<svelte:document oncontextmenu={onContextMenu} onclick={onDocumentClick} />
<svelte:window onscroll={close} onresize={close} />

<div
  class="ws-tile-menu"
  {@attach tileMenuNavigation({
    closeDropdown: close,
    container: menuContainer,
    isOpen,
    rtl: languageManager.rtl,
    submenu,
    selectedId: $selectedIdStore,
    selectionChanged: (id) => ($selectedIdStore = id),
  })}
>
  {#if isOpen}
    <ContextMenu
      direction="right"
      ariaActiveDescendant={$selectedIdStore}
      ariaLabel={$t('menu')}
      bind:menuElement={menuContainer}
      id={menuId}
      isVisible={isOpen}
      x={position.x}
      y={position.y}
      portal
    >
      {#if headline}
        <li class="ws-menu-head" role="presentation">
          <span class="ws-menu-thumbs" data-count={Math.min(picked.length, 3)} aria-hidden="true">
            {#each picked.slice(0, 3) as item (item.id)}
              <img
                src={getAssetMediaUrl({ id: item.id, size: AssetMediaSize.Thumbnail, cacheKey: item.thumbhash })}
                alt=""
                draggable="false"
              />
            {/each}
          </span>
          <span class="ws-menu-title">
            <strong>{headline.title}</strong>
            {#if headline.detail}<small>{headline.detail}</small>{/if}
          </span>
        </li>
      {/if}

      <!-- Zone 1: quick 1-click actions -->
      {@render children?.()}
      {#if revealAsset}
        {const shown = $derived(revealAsset)}
        <!-- Local Omarchy layer: the photo in Photos (or Archive), selected there and ready to act on (utils/reveal) -->
        <MenuOption
          icon={mdiImageSearch}
          text={shown.visibility === AssetVisibility.Archive ? $t('show_in_archive') : $t('show_in_photos')}
          onClick={() => onStackAction(() => revealInPhotos(shown.id))}
        />
      {/if}

      <hr />

      <!-- Zone 2: grouped 1-level submenus (empty hidden, solo auto-promoted) -->
      {#if albums && albumsMode !== 'hidden'}
        <MenuSubmenu icon={mdiImageAlbum} text={$t('albums')} mode={albumsMode} testId="submenu-albums">
          {@render albums()}
        </MenuSubmenu>
      {/if}

      {#if move && moveMode !== 'hidden'}
        <MenuSubmenu
          icon={mdiFolderMoveOutline}
          text={$t('move_to')}
          shortcutLabel={moveShortcut}
          mode={moveMode}
          testId="submenu-move"
        >
          {@render move()}
        </MenuSubmenu>
      {/if}

      {#if stackMode !== 'hidden'}
        <MenuSubmenu icon={mdiImageMultipleOutline} text={$t('stack')} mode={stackMode} testId="submenu-stack">
          {#if stackMenu}
            {const menu = $derived(stackMenu)}
            <!-- Local Omarchy layer: Curator picks the stack's best photo, for Curator's owner only (curatorIsMine), where
               this library's Curator picks (gallery/libraries); the viewer opens on the stack with the card -->
            {#if curatorIsMine() && curatorOffers('picks')}
              <MenuOption
                icon={mdiStarFourPointsOutline}
                text={$t('stack_pick')}
                onClick={() =>
                  onStackAction(async () => {
                    stackPick.open(menu.stackId);
                    await goto(`/photos/${menu.assetId}`);
                  })}
              />
            {/if}
            {#if menu.isCover}
              {const expanded = $derived(stackExpandManager.isExpanded(menu.stackId))}
              <MenuOption
                icon={expanded ? mdiArrowCollapseHorizontal : mdiArrowExpandHorizontal}
                text={expanded ? $t('collapse_stack') : $t('expand_stack')}
                onClick={() => onStackAction(() => stackExpandManager.toggle(menu.stackId, menu.assetId))}
              />
            {:else}
              <MenuOption
                icon={mdiImageCheckOutline}
                text={$t('make_stack_cover')}
                onClick={() => onStackAction(() => stackExpandManager.makeCover(menu.stackId, menu.assetId))}
              />
              {#if stackExpandManager.isExpanded(menu.stackId)}
                <!-- folds the stack from any of its photos, so the cover need not be found first -->
                <MenuOption
                  icon={mdiArrowCollapseHorizontal}
                  text={$t('collapse_stack')}
                  onClick={() => onStackAction(() => stackExpandManager.toggle(menu.stackId, menu.assetId))}
                />
              {/if}
            {/if}
          {/if}
          {#if singleStackCount > 0 && stack && stackCount > 0}
            <hr />
          {/if}
          {#if stack && stackCount > 0}
            {@render stack()}
          {/if}
        </MenuSubmenu>
      {/if}

      {#if exportMode !== 'hidden'}
        <MenuSubmenu icon={exportIcon} text={exportText} mode={exportMode} testId="submenu-download-share">
          {#if downloads && hasDownload}
            {@render downloads()}
          {/if}
          {#if shareable.length > 0}
            <MenuOption
              icon={mdiWhatsapp}
              text={$t('download_for_app', { values: { app: 'WhatsApp' } })}
              onClick={shareClips('whatsapp')}
            />
            <MenuOption
              icon={mdiSendOutline}
              text={$t('download_for_app', { values: { app: 'Telegram' } })}
              onClick={shareClips('telegram')}
            />
          {/if}
          {#if liftAsset}
            {const lifted = $derived(liftAsset)}
            <MenuOption
              icon={mdiContentCut}
              text={$t('copy_subject')}
              onClick={() => onStackAction(() => copySubject(lifted.id, 'photo'))}
            />
          {/if}
          {#if share && hasShare}
            {#if downloadCount + extraExportCount > 0}
              <hr />
            {/if}
            {@render share()}
          {/if}
        </MenuSubmenu>
      {/if}

      {#if edit && editMode !== 'hidden'}
        <MenuSubmenu
          icon={editVariant === 'rotate' ? mdiRotateRight : mdiPencilOutline}
          text={editVariant === 'rotate' ? $t('rotate') : $t('edit')}
          mode={editMode}
          testId="submenu-edit"
        >
          {@render edit()}
        </MenuSubmenu>
      {/if}

      <hr />

      <!-- Zone 3: contextual exits and destructive actions -->
      {@render more?.()}
    </ContextMenu>
  {/if}
</div>

<style>
  /* the menu itself lives at the end of <body> (ContextMenu portal): no grow-in, so it is simply there at the cursor,
     and above everything else on the page */
  :global(div[data-menu-portal]) {
    z-index: 2147483000;
    transition: none !important;
  }
  :global(div[data-menu-portal] > ul[role='menu']) {
    min-width: 14rem;
  }
  .ws-menu-head {
    display: flex;
    gap: 0.75rem;
    align-items: center;
    padding: 0.375rem calc(0.5rem + 6px) 0.625rem;
    margin: 0 -6px 0;
    border-bottom: 1px solid var(--ws-hairline);
    list-style: none;
  }
  .ws-menu-thumbs {
    position: relative;
    flex: none;
    width: 2.5rem;
    height: 2.5rem;
  }
  .ws-menu-thumbs img {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
    border-radius: var(--ws-radius, 0px);
    box-shadow:
      0 0 0 1.5px var(--immich-ui-light),
      0 2px 6px rgb(0 0 0 / 0.3);
  }
  /* a selection fans out behind the first photo */
  .ws-menu-thumbs img:nth-child(1) {
    z-index: 3;
  }
  .ws-menu-thumbs img:nth-child(2) {
    z-index: 2;
    transform: translateX(-3px) rotate(-9deg) scale(0.94);
  }
  .ws-menu-thumbs img:nth-child(3) {
    z-index: 1;
    transform: translateX(3px) rotate(9deg) scale(0.94);
  }
  .ws-menu-title {
    display: grid;
    min-width: 0;
    line-height: 1.25;
  }
  .ws-menu-title strong {
    font-size: 0.8125rem;
    font-weight: 600;
    color: var(--immich-ui-dark);
  }
  .ws-menu-title small {
    overflow: hidden;
    font-size: var(--ws-text-data);
    color: var(--ws-menu-muted, var(--immich-ui-muted));
    text-overflow: ellipsis;
    white-space: nowrap;
  }
</style>
