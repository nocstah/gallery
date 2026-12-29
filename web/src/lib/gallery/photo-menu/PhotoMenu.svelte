<script lang="ts">
  // Local Omarchy layer: Kioku's right-click menu on a page's photos (TileContextMenu) with that page's own actions, as
  // its selection bar offers them (photo-menu.ts), grouped into the same crisp submenus as Photos and Albums:
  // quick actions (Restore, Favorite, Show in Photos), submenus (Albums, Move to, Stack, Download & share, Edit/Rotate —
  // auto-promoted when solo, hidden when empty), and exits/destructive actions (Fix match, Remove from album/Space, Delete).
  import ActionMenuItem from '#lib/components/ActionMenuItem.svelte';
  import MenuOption from '#lib/components/shared-components/context-menu/MenuOption.svelte';
  import TileContextMenu from '#lib/components/timeline/TileContextMenu.svelte';
  import DeleteAssets from '#lib/components/timeline/actions/DeleteAssetsAction.svelte';
  import DownloadAction from '#lib/components/timeline/actions/DownloadAction.svelte';
  import RemoveFromSpaceAction from '#lib/components/timeline/actions/RemoveFromSpaceAction.svelte';
  import RotateAction from '#lib/components/timeline/actions/RotateAction.svelte';
  import SetVisibilityAction from '#lib/components/timeline/actions/SetVisibilityAction.svelte';
  import SpecialAlbumAction from '#lib/components/timeline/actions/SpecialAlbumAction.svelte';
  import ArchiveAction from '#lib/gallery/actions/ArchiveAction.svelte';
  import FavoriteAction from '#lib/gallery/actions/FavoriteAction.svelte';
  import type { OnArchive, OnFavorite } from '#lib/gallery/actions/on-archive.ts';
  import { vaultEdition } from '#lib/gallery/edition.ts';
  import { countEnabledActions, countMoveLibraryTargets } from '#lib/gallery/menu/menu-counts.ts';
  import MoveToActions from '#lib/gallery/moves/MoveToActions.svelte';
  import ChangeDate from '#lib/gallery/timeline/actions/ChangeDateAction.svelte';
  import ChangeDescription from '#lib/gallery/timeline/actions/ChangeDescriptionAction.svelte';
  import ChangeLocation from '#lib/gallery/timeline/actions/ChangeLocationAction.svelte';
  import { assetMultiSelectManager } from '#lib/managers/asset-multi-select-manager.svelte.ts';
  import { offeredSpecialAlbums } from '#lib/managers/special-albums.svelte.ts';
  import type { TimelineAsset } from '#lib/managers/timeline-manager/types.ts';
  import { getAssetBulkActions } from '#lib/services/asset.service.ts';
  import { getStackBulkActions } from '#lib/services/stack.service.ts';
  import type { OnDelete, OnRestore, OnSetVisibility, OnUndoDelete } from '#lib/utils/actions.ts';
  import type { AlbumResponseDto, PersonResponseDto } from '@immich/sdk';
  import { mdiAccountMultipleCheckOutline, mdiImageOutline } from '@mdi/js';
  import { t } from 'svelte-i18n';
  import { page } from '$app/state';
  import RestoreMenuItem from './RestoreMenuItem.svelte';
  import { offeredActions, type PhotoMenuAction, type PhotoMenuOffer } from './photo-menu';

  type Props = {
    /** the photo grid the menu serves, as a selector */
    grid: string;
    findAsset: (id: string) => TimelineAsset | undefined;
    /** what the page's selection bar offers */
    offer: PhotoMenuOffer;
    /** Show in Photos (or Archive) for one of the viewer's own photos, where that is somewhere else */
    reveal?: boolean;
    /** the grid is a timeline, which shows what Stack and Unstack did (search results do not) */
    stacks?: boolean;
    /** the name a download of several photos is saved under */
    downloadName?: string;
    /** the person whose page this is: Move to <library> names them */
    person?: PersonResponseDto;
    /** the album whose page this is: Remove from album, and its cover */
    album?: AlbumResponseDto;
    /** the Space whose page this is: Remove from Space, its cover, and Share and Add to album from it */
    spaceId?: string;
    /** #734: the selection the viewer may edit, where a Space's bar works it out */
    editableSelectedAssetIds?: string[];
    /** #1018: Share makes the link against this Space */
    shareSpaceId?: string;
    onFavorite?: OnFavorite;
    onArchive?: OnArchive;
    onVisibilitySet?: OnSetVisibility;
    onAssetDelete?: OnDelete;
    onUndoDelete?: OnUndoDelete;
    onRestore?: OnRestore;
    /** Fix incorrect match: the person page's own */
    onFixMatch?: () => void;
    onSetCover?: () => void;
    /** after Remove from album or Space */
    onRemove?: (assetIds: string[]) => void;
  };

  let {
    grid,
    findAsset,
    offer,
    reveal = false,
    stacks = false,
    downloadName,
    person,
    album,
    spaceId,
    editableSelectedAssetIds,
    shareSpaceId,
    onFavorite,
    onArchive,
    onVisibilitySet,
    onAssetDelete,
    onUndoDelete,
    onRestore,
    onFixMatch,
    onSetCover,
    onRemove,
  }: Props = $props();

  const offered = $derived(offeredActions(offer, assetMultiSelectManager.isAllUserOwned));
  const has = (action: PhotoMenuAction) => offered.has(action);

  // the bulk items: Remove from album goes through the menu's own album (the menu's offer already decided who may)
  const bulkOptions = $derived({
    editableSelectedAssetIds,
    shareSpaceId,
    fromSpaceId: spaceId,
    removeFromAlbum: album ? { album, onRemove } : undefined,
  });

  const Actions = $derived(getAssetBulkActions($t, undefined, bulkOptions));
  const Stacks = $derived(getStackBulkActions($t));

  const canSetAlbumCover = $derived(
    has('setCover') && !!onSetCover && !!album && assetMultiSelectManager.assets.length === 1,
  );
  const canSetSpaceCover = $derived(
    has('setCover') && !!onSetCover && !album && assetMultiSelectManager.assets.length === 1,
  );

  const albumsCount = $derived(
    (has('addToAlbum') ? countEnabledActions(Actions.AddToAlbum) : 0) +
      (has('newAlbum') ? countEnabledActions(Actions.NewAlbum) : 0) +
      (canSetAlbumCover ? 1 : 0),
  );

  const moveCount = $derived(
    (has('specialAlbums') && assetMultiSelectManager.isAllUserOwned ? offeredSpecialAlbums().length : 0) +
      (has('move') ? countMoveLibraryTargets(page.url, assetMultiSelectManager.assets) : 0) +
      (has('archive') || has('unarchive') ? 1 : 0) +
      (has('setVisibility') && !!onVisibilitySet && !vaultEdition() ? 1 : 0),
  );

  const stackCount = $derived(has('stack') && stacks ? countEnabledActions(Stacks.Stack, Stacks.Unstack) : 0);

  const hasDownload = $derived(has('download'));
  const hasShare = $derived(has('share') && countEnabledActions(Actions.CreateSharedLink) > 0);

  const nonRotateEditCount = $derived(
    (canSetSpaceCover ? 1 : 0) +
      (has('tag') ? countEnabledActions(Actions.Tag) : 0) +
      (has('changeDate') ? 1 : 0) +
      (has('changeLocation') && !vaultEdition() ? 1 : 0) +
      (has('changeDescription') ? 1 : 0),
  );
  const editCount = $derived((has('rotate') ? 3 : 0) + nonRotateEditCount);
  const editVariant = $derived<'edit' | 'rotate'>(has('rotate') && nonRotateEditCount === 0 ? 'rotate' : 'edit');
</script>

<TileContextMenu
  {grid}
  {findAsset}
  withStackItems={false}
  {reveal}
  assetInteraction={assetMultiSelectManager}
  {albumsCount}
  {moveCount}
  {stackCount}
  {hasDownload}
  {hasShare}
  {editCount}
  {editVariant}
>
  {#if has('restore')}
    <RestoreMenuItem {onRestore} />
  {/if}
  {#if has('favorite')}
    <FavoriteAction menuItem removeFavorite={assetMultiSelectManager.isAllFavorite} {onFavorite} />
  {/if}
  {#if has('unfavorite')}
    <FavoriteAction menuItem removeFavorite {onFavorite} />
  {/if}

  {#snippet albums()}
    {#if has('addToAlbum')}
      <ActionMenuItem action={Actions.AddToAlbum} hint />
    {/if}
    {#if has('newAlbum')}
      <ActionMenuItem action={Actions.NewAlbum} hint />
    {/if}
    {#if canSetAlbumCover && onSetCover}
      <hr />
      <MenuOption text={$t('set_as_album_cover')} icon={mdiImageOutline} onClick={onSetCover} />
    {/if}
  {/snippet}

  {#snippet move()}
    {#if has('specialAlbums') && assetMultiSelectManager.isAllUserOwned}
      {#each offeredSpecialAlbums() as special (special.key)}
        <SpecialAlbumAction {special} menuItem {onArchive} />
      {/each}
    {/if}
    {#if has('move')}
      <hr />
      <MoveToActions menuItem {person} />
    {/if}
    {#if has('archive') || has('unarchive') || (has('setVisibility') && onVisibilitySet)}
      <hr />
      {#if has('archive')}
        <ArchiveAction menuItem unarchive={assetMultiSelectManager.isAllArchived} {onArchive} />
      {/if}
      {#if has('unarchive')}
        <ArchiveAction menuItem unarchive {onArchive} />
      {/if}
      {#if has('setVisibility') && onVisibilitySet}
        <SetVisibilityAction menuItem {onVisibilitySet} />
      {/if}
    {/if}
  {/snippet}

  {#snippet stack()}
    {#if has('stack') && stacks}
      <ActionMenuItem action={Stacks.Stack} />
      <ActionMenuItem action={Stacks.Unstack} />
    {/if}
  {/snippet}

  {#snippet downloads()}
    {#if has('download')}
      <DownloadAction menuItem filename={downloadName} />
    {/if}
  {/snippet}

  {#snippet share()}
    {#if has('share')}
      <ActionMenuItem action={Actions.CreateSharedLink} />
    {/if}
  {/snippet}

  {#snippet edit()}
    {#if canSetSpaceCover && onSetCover}
      <MenuOption text={$t('set_as_space_cover')} icon={mdiImageOutline} onClick={onSetCover} />
      <hr />
    {/if}
    {#if has('rotate')}
      <RotateAction {editableSelectedAssetIds} />
      <hr />
    {/if}
    {#if has('tag')}
      <ActionMenuItem action={Actions.Tag} hint />
    {/if}
    {#if has('changeDate')}
      <ChangeDate menuItem {editableSelectedAssetIds} />
    {/if}
    {#if has('changeLocation')}
      <ChangeLocation menuItem {editableSelectedAssetIds} />
    {/if}
    {#if has('changeDescription')}
      <ChangeDescription menuItem {editableSelectedAssetIds} />
    {/if}
  {/snippet}

  {#snippet more()}
    {#if has('fixMatch') && onFixMatch}
      <MenuOption icon={mdiAccountMultipleCheckOutline} text={$t('fix_incorrect_match')} onClick={onFixMatch} />
    {/if}
    {#if has('removeFromAlbum') && album}
      <ActionMenuItem action={Actions.RemoveFromAlbum} />
    {/if}
    {#if has('removeFromSpace') && spaceId}
      <RemoveFromSpaceAction menuItem {spaceId} {onRemove} />
    {/if}
    {#if has('delete') && onAssetDelete}
      <DeleteAssets menuItem {onAssetDelete} {onUndoDelete} />
    {/if}
    {#if has('deletePermanently') && onAssetDelete}
      <DeleteAssets menuItem force {onAssetDelete} />
    {/if}
  {/snippet}
</TileContextMenu>
