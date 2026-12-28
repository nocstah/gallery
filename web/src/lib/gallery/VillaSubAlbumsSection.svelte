<script lang="ts">
  // Local Omarchy layer: sub-albums and nested folders living inside Villa (backed by the hidden personal Space
  // 'Villa' via managers/album-folders' villaFolders). Renders cleanly above Villa's Pinned strip and photo grid.
  import ButtonContextMenu from '#lib/components/shared-components/context-menu/ButtonContextMenu.svelte';
  import MenuOption from '#lib/components/shared-components/context-menu/MenuOption.svelte';
  import SpaceAlbumFolderBreadcrumb from '#lib/components/spaces/space-album-folder-breadcrumb.svelte';
  import SpaceCollage from '#lib/components/spaces/space-collage.svelte';
  import { villaFolders } from '#lib/managers/album-folders.svelte.ts';
  import { dropTarget } from '#lib/managers/sidebar-drop.svelte.ts';
  import { villaManager } from '#lib/managers/special-albums.svelte.ts';
  import SpaceAlbumFolderNameModal from '#lib/modals/SpaceAlbumFolderNameModal.svelte';
  import SpaceAlbumFolderPickerModal from '#lib/modals/SpaceAlbumFolderPickerModal.svelte';
  import { deleteAlbumMutation, invalidateAlbums, updateAlbumInfoMutation } from '#lib/queries/album.query.ts';
  import { executeMutation } from '#lib/queries/client.ts';
  import { Route } from '#lib/route.ts';
  import { getAssetMediaUrl } from '#lib/utils.ts';
  import {
    canDrop,
    getActiveDragPayload,
    readDragPayload,
    setActiveDragPayload,
    setDragLabel,
    writeDragPayload,
    type DragPayload,
  } from '#lib/utils/space-album-folder-dnd.ts';
  import {
    EMPTY_FOLDER_SUMMARY,
    buildFolderSummaries,
    getFolderContents,
    getFolderPath,
  } from '#lib/utils/space-album-folders.ts';
  import type { SharedSpaceAlbumFolderDto, SharedSpaceLinkedAlbumDto } from '@immich/sdk';
  import { Button, Icon, modalManager } from '@immich/ui';
  import { mdiDotsVertical, mdiFolder, mdiFolderOutline, mdiFolderPlusOutline, mdiImageAlbum, mdiPlus } from '@mdi/js';
  import { onMount } from 'svelte';
  import { t } from 'svelte-i18n';
  import { goto } from '$app/navigation';

  interface Props {
    /** Root Villa album ID (used to build ?folder= navigation URLs). */
    albumId: string;
    /** Active folder inside Villa, or null at the Villa root. */
    activeFolderId: string | null;
  }

  let { albumId, activeFolderId }: Props = $props();

  onMount(() => {
    if (villaManager.offered) {
      void villaFolders.ready();
    }
  });

  const subAlbumsAll = $derived(villaFolders.linked.filter(({ id }) => !villaManager.isAlbum(id)));
  const summaries = $derived(buildFolderSummaries(villaFolders.folders, subAlbumsAll));
  const contents = $derived(getFolderContents(villaFolders.folders, subAlbumsAll, activeFolderId));

  const byName = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });

  const subfolders = $derived(contents.folders.slice().sort((a, b) => byName(a.name, b.name)));
  const subalbums = $derived(contents.albums.slice().sort((a, b) => byName(a.albumName, b.albumName)));
  const path = $derived(getFolderPath(villaFolders.folders, activeFolderId));
  const totalHere = $derived(subfolders.length + subalbums.length);

  let dropFolderId = $state<string | null>(null);

  const openFolder = (folderId: string | null) => {
    const base = Route.viewAlbum({ id: albumId });
    return goto(folderId ? `${base}?folder=${encodeURIComponent(folderId)}` : base);
  };

  const newSubAlbum = async () => {
    const name = await modalManager.show(SpaceAlbumFolderNameModal, {
      title: $t('villa_new_subalbum'),
      icon: mdiImageAlbum,
    });
    if (name) {
      await villaFolders.createAlbumIn(name, activeFolderId);
    }
  };

  const newFolder = async () => {
    const name = await modalManager.show(SpaceAlbumFolderNameModal, { title: $t('space_album_folder_new') });
    if (name) {
      await villaFolders.createFolder(name, activeFolderId);
    }
  };

  const renameFolder = async (folder: SharedSpaceAlbumFolderDto) => {
    const name = await modalManager.show(SpaceAlbumFolderNameModal, {
      title: $t('space_album_folder_rename'),
      initialName: folder.name,
    });
    if (name && name !== folder.name) {
      await villaFolders.renameFolder(folder, name);
    }
  };

  const moveFolder = async (folder: SharedSpaceAlbumFolderDto) => {
    const result = await modalManager.show(SpaceAlbumFolderPickerModal, {
      folders: villaFolders.folders,
      excludeFolderId: folder.id,
      currentFolderId: folder.parentId ?? null,
    });
    if (result) {
      await villaFolders.moveFolder(folder.id, result.folderId);
    }
  };

  const deleteFolder = async (folder: SharedSpaceAlbumFolderDto) => {
    const confirmed = await modalManager.showDialog({
      title: $t('space_album_folder_delete'),
      prompt: $t('album_folder_delete_confirm', { values: { name: folder.name } }),
    });
    if (confirmed) {
      const parentId = folder.parentId ?? null;
      await villaFolders.deleteFolder(folder);
      if (activeFolderId === folder.id) {
        await openFolder(parentId);
      }
    }
  };

  const renameSubAlbum = async (sub: SharedSpaceLinkedAlbumDto) => {
    const name = await modalManager.show(SpaceAlbumFolderNameModal, {
      title: $t('edit_album'),
      initialName: sub.albumName,
      icon: mdiImageAlbum,
    });
    if (name && name !== sub.albumName) {
      await executeMutation(updateAlbumInfoMutation, [{ id: sub.id, updateAlbumDto: { albumName: name } }]);
      await Promise.all([villaFolders.reload(), invalidateAlbums()]);
    }
  };

  const deleteSubAlbum = async (sub: SharedSpaceLinkedAlbumDto) => {
    const confirmed = await modalManager.showDialog({
      title: $t('delete_album'),
      prompt: $t('admin.delete_album_confirmation', { values: { album: sub.albumName } }),
    });
    if (confirmed) {
      await executeMutation(deleteAlbumMutation, [{ id: sub.id }]);
      await Promise.all([villaFolders.reload(), invalidateAlbums()]);
    }
  };

  const handleDrop = async (payload: DragPayload, targetFolderId: string | null) => {
    if (!canDrop(villaFolders.folders, subAlbumsAll, payload, targetFolderId)) {
      return;
    }
    await (payload.kind === 'album'
      ? villaFolders.moveAlbum(payload.id, targetFolderId)
      : villaFolders.moveFolder(payload.id, targetFolderId));
  };

  const canAcceptFolder = (targetId: string) => {
    const payload = getActiveDragPayload();
    return !!payload && canDrop(villaFolders.folders, subAlbumsAll, payload, targetId);
  };
</script>

<section class="ws-villa-sub" data-testid="villa-subalbums-section" data-drop-zone aria-label={$t('villa_subalbums')}>
  <div class="ws-villa-sub-bar">
    {#if activeFolderId}
      <SpaceAlbumFolderBreadcrumb
        {path}
        folders={villaFolders.folders}
        albums={subAlbumsAll}
        rootLabel={$t('villa')}
        canManage
        onNavigate={(id) => void openFolder(id)}
        onDropItem={handleDrop}
      />
    {:else}
      <div class="ws-villa-sub-heading">
        <Icon icon={mdiFolderOutline} size="15" aria-hidden={true} />
        <span>{$t('villa_subalbums')}</span>
        {#if totalHere > 0}
          <span class="ws-villa-sub-count">{totalHere}</span>
        {/if}
      </div>
    {/if}

    <div class="ws-villa-sub-actions">
      <Button
        leadingIcon={mdiPlus}
        size="tiny"
        variant="ghost"
        color="secondary"
        onclick={() => void newSubAlbum()}
        data-testid="villa-new-subalbum"
      >
        {$t('villa_new_subalbum')}
      </Button>
      <Button
        leadingIcon={mdiFolderPlusOutline}
        size="tiny"
        variant="ghost"
        color="secondary"
        onclick={() => void newFolder()}
        data-testid="villa-new-folder"
      >
        {$t('space_album_folder_new')}
      </Button>
    </div>
  </div>

  {#if totalHere > 0}
    <div class="ws-villa-sub-grid" role="list">
      {#each subfolders as folder (folder.id)}
        {const summary = summaries.get(folder.id) ?? EMPTY_FOLDER_SUMMARY}
        {const collageAssets = summary.previewAssetIds.map((id) => ({ id, thumbhash: null }))}
        <div
          class="ws-villa-sub-card group"
          class:ws-villa-sub-drop={dropFolderId === folder.id}
          role="listitem"
          data-testid="villa-folder-card-{folder.id}"
          use:dropTarget={{ kind: 'villa-folder', folder }}
          draggable={true}
          ondragstart={(event) => {
            if (!event.dataTransfer) {
              return;
            }
            const payload: DragPayload = { kind: 'folder', id: folder.id };
            writeDragPayload(event.dataTransfer, payload);
            setActiveDragPayload(payload);
            setDragLabel(event.dataTransfer, folder.name);
          }}
          ondragend={() => setActiveDragPayload(null)}
          ondragover={(event) => {
            if (!canAcceptFolder(folder.id)) {
              return;
            }
            event.preventDefault();
            dropFolderId = folder.id;
          }}
          ondragleave={() => {
            if (dropFolderId === folder.id) {
              dropFolderId = null;
            }
          }}
          ondrop={(event) => {
            event.preventDefault();
            dropFolderId = null;
            const payload = event.dataTransfer && readDragPayload(event.dataTransfer);
            setActiveDragPayload(null);
            if (payload) {
              void handleDrop(payload, folder.id);
            }
          }}
        >
          <div class="ws-villa-sub-menu opacity-0 group-hover:opacity-100 focus-within:opacity-100">
            <ButtonContextMenu
              icon={mdiDotsVertical}
              title={$t('more')}
              color="secondary"
              variant="filled"
              size="small"
              align="top-right"
              direction="left"
              buttonClass="icon-white-drop-shadow"
            >
              <MenuOption text={$t('space_album_folder_rename')} onClick={() => void renameFolder(folder)} />
              <MenuOption text={$t('space_album_folder_move')} onClick={() => void moveFolder(folder)} />
              <MenuOption text={$t('space_album_folder_delete')} onClick={() => void deleteFolder(folder)} />
            </ButtonContextMenu>
          </div>
          <button
            type="button"
            class="ws-villa-sub-link"
            onclick={() => void openFolder(folder.id)}
            data-testid="villa-folder-open-{folder.id}"
          >
            <div class="ws-villa-sub-cover">
              <SpaceCollage assets={collageAssets} emptyIcon={mdiFolderOutline} />
              {#if collageAssets.length > 0}
                <span class="ws-villa-sub-badge" aria-hidden="true">
                  <Icon icon={mdiFolder} size="14" />
                </span>
              {/if}
            </div>
            <div class="ws-villa-sub-meta">
              <span class="ws-villa-sub-name" title={folder.name}>{folder.name}</span>
              <span class="ws-villa-sub-detail">
                {$t('space_album_folder_albums_count', { values: { count: summary.albumCount } })}
              </span>
            </div>
          </button>
        </div>
      {/each}

      {#each subalbums as sub (sub.id)}
        <div
          class="ws-villa-sub-card group"
          role="listitem"
          data-testid="villa-subalbum-card-{sub.id}"
          use:dropTarget={{ kind: 'album', id: sub.id, name: sub.albumName, writable: true }}
          draggable={true}
          ondragstart={(event) => {
            if (!event.dataTransfer) {
              return;
            }
            const payload: DragPayload = { kind: 'album', id: sub.id };
            writeDragPayload(event.dataTransfer, payload);
            setActiveDragPayload(payload);
            setDragLabel(event.dataTransfer, sub.albumName);
          }}
          ondragend={() => setActiveDragPayload(null)}
        >
          <div class="ws-villa-sub-menu opacity-0 group-hover:opacity-100 focus-within:opacity-100">
            <ButtonContextMenu
              icon={mdiDotsVertical}
              title={$t('more')}
              color="secondary"
              variant="filled"
              size="small"
              align="top-right"
              direction="left"
              buttonClass="icon-white-drop-shadow"
            >
              <MenuOption text={$t('edit_album')} onClick={() => void renameSubAlbum(sub)} />
              <MenuOption text={$t('space_album_folder_move')} onClick={() => void villaFolders.pickFolder(sub.id)} />
              <MenuOption text={$t('delete_album')} tone="danger" onClick={() => void deleteSubAlbum(sub)} />
            </ButtonContextMenu>
          </div>
          <a
            href={Route.viewAlbum({ id: sub.id })}
            class="ws-villa-sub-link"
            data-testid="villa-subalbum-open-{sub.id}"
          >
            <div class="ws-villa-sub-cover">
              {#if sub.albumThumbnailAssetId}
                <img
                  src={getAssetMediaUrl({ id: sub.albumThumbnailAssetId })}
                  alt=""
                  class="size-full object-cover"
                  loading="lazy"
                />
              {:else}
                <div class="ws-album-icon-cover size-full" aria-hidden="true">
                  <Icon icon={mdiImageAlbum} size="28" />
                </div>
              {/if}
            </div>
            <div class="ws-villa-sub-meta">
              <span class="ws-villa-sub-name" title={sub.albumName}>{sub.albumName}</span>
              <span class="ws-villa-sub-detail">{$t('items_count', { values: { count: sub.assetCount } })}</span>
            </div>
          </a>
        </div>
      {/each}
    </div>
  {:else if activeFolderId}
    <p class="ws-villa-sub-empty">{$t('villa_folder_empty')}</p>
  {/if}
</section>
