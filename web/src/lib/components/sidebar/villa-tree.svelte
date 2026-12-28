<script lang="ts">
  // Local Omarchy layer: Villa's sub-albums and nested folders in the sidebar, using the same AlbumTree component as
  // Albums (scope='villa'), with spring-loaded drag-and-drop and remembered open folders.
  import OnEvents from '#lib/components/OnEvents.svelte';
  import AlbumTree, { type TreeAlbum } from '#lib/components/sidebar/album-tree.svelte';
  import { villaFolders } from '#lib/managers/album-folders.svelte.ts';
  import { villaManager } from '#lib/managers/special-albums.svelte.ts';
  import { Route } from '#lib/route.ts';
  import { pinnedAlbums } from '#lib/stores/pinned-albums.svelte.ts';
  import { sidebarModeStore } from '#lib/stores/sidebar-mode.svelte.ts';
  import { onMount } from 'svelte';
  import { t } from 'svelte-i18n';
  import { page } from '$app/state';

  const reload = () => {
    if (villaManager.offered) {
      void villaFolders.reload();
    }
  };

  onMount(() => {
    if (villaManager.offered) {
      void villaFolders.ready();
    }
  });

  const albums = $derived<TreeAlbum[]>(
    villaFolders.linked
      .filter(({ id }) => !villaManager.isAlbum(id))
      .map(({ id, albumName, folderId = null }) => ({
        id,
        name: albumName,
        folderId,
      })),
  );

  const onVillaPage = $derived(page.url.pathname === villaManager.route || villaManager.isAlbumPath(page.url.pathname));
  const activeFolderId = $derived(onVillaPage ? page.url.searchParams.get('folder') : null);
  const activeAlbumId = $derived.by(() => {
    const id = /^\/albums\/([^/]+)/.exec(page.url.pathname)?.[1] ?? null;
    if (!id || pinnedAlbums.has(id) || villaManager.isAlbum(id)) {
      return null;
    }
    return villaFolders.hasAlbum(id) ? id : null;
  });

  const folderHref = (folderId: string) =>
    villaManager.albumId
      ? `${Route.viewAlbum({ id: villaManager.albumId })}?folder=${encodeURIComponent(folderId)}`
      : `${villaManager.route}?folder=${encodeURIComponent(folderId)}`;

  const collapsed = $derived(sidebarModeStore.layout === 'rail' && !sidebarModeStore.railExpanded);
</script>

<OnEvents
  onAlbumCreate={reload}
  onAlbumUpdate={reload}
  onAlbumDelete={reload}
  onAlbumAddAssets={reload}
  onAlbumRemoveAssets={reload}
/>

{#if !collapsed && (villaFolders.folders.length > 0 || albums.length > 0)}
  <AlbumTree
    scope="villa"
    label={$t('villa')}
    folders={villaFolders.folders}
    {albums}
    {folderHref}
    albumHref={(id) => Route.viewAlbum({ id })}
    {activeFolderId}
    {activeAlbumId}
    canAdd
    pinnable
  />
{/if}
