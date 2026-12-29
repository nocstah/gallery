<script lang="ts">
  // Local Omarchy layer: "Move to Villa…" action for the right-click photo menu (with up to 8 direct one-click
  // sub-album items inside the Move to submenu for instant filing) and the selection control bar inside Villa / Villa
  // sub-albums.
  import MenuOption from '#lib/components/shared-components/context-menu/MenuOption.svelte';
  import { villaFolders } from '#lib/managers/album-folders.svelte.ts';
  import { assetMultiSelectManager } from '#lib/managers/asset-multi-select-manager.svelte.ts';
  import { villaManager } from '#lib/managers/special-albums.svelte.ts';
  import { IconButton } from '@immich/ui';
  import { mdiFolderMoveOutline, mdiHomeOutline, mdiImageAlbum, mdiTimerSand } from '@mdi/js';
  import { t } from 'svelte-i18n';
  import { moveAssetsToVillaTarget, openVillaMoveModal, villaMoveTargets, type VillaMoveTarget } from './villa-move';

  interface Props {
    /** Current Villa album ID (root Villa or a Villa sub-album). */
    albumId: string;
    /** Active Villa folder when browsing /villa?folder=<id>, used as the default create folder. */
    activeFolderId?: string | null;
    menuItem?: boolean;
  }

  let { albumId, activeFolderId = null, menuItem = false }: Props = $props();

  const MAX_QUICK_ITEMS = 8;

  // Touch reactive villaFolders state so the menu stays live when sub-albums are created or moved
  const quickTargets = $derived.by(() => {
    void villaFolders.linked;
    void villaFolders.folders;
    return villaMoveTargets({ excludeAlbumId: albumId }).slice(0, MAX_QUICK_ITEMS);
  });

  let loading = $state(false);

  const openPicker = () => {
    const picked = assetMultiSelectManager.getOwnedAssets();
    if (loading || picked.length === 0 || !villaManager.offered) {
      return;
    }
    void (async () => {
      loading = true;
      try {
        const result = await openVillaMoveModal(picked, {
          fromAlbumId: albumId,
          initialFolderId: activeFolderId,
        });
        if (result) {
          assetMultiSelectManager.clear();
        }
      } finally {
        loading = false;
      }
    })();
  };

  const moveDirectly = (target: VillaMoveTarget) => {
    const picked = assetMultiSelectManager.getOwnedAssets();
    return () => {
      if (loading || picked.length === 0 || !villaManager.offered) {
        return;
      }
      void (async () => {
        loading = true;
        try {
          const result = await moveAssetsToVillaTarget(picked, { id: target.id, name: target.name }, albumId);
          if (result) {
            assetMultiSelectManager.clear();
          }
        } finally {
          loading = false;
        }
      })();
    };
  };
</script>

{#if villaManager.offered}
  {#if menuItem}
    <MenuOption
      icon={mdiFolderMoveOutline}
      text={$t('villa_move_to_ellipsis')}
      shortcutLabel="⇧V"
      onClick={openPicker}
      testId="villa-move-picker"
    />
    {#each quickTargets as target (target.id)}
      <MenuOption
        icon={target.isRoot ? mdiHomeOutline : mdiImageAlbum}
        text={$t('villa_move_to_named', { values: { name: target.name } })}
        subtitle={target.folderPath}
        onClick={moveDirectly(target)}
        testId="villa-move-direct-{target.id}"
      />
    {/each}
  {:else}
    <IconButton
      shape="round"
      color="secondary"
      variant="ghost"
      aria-label={$t('villa_move_to_ellipsis')}
      icon={loading ? mdiTimerSand : mdiFolderMoveOutline}
      onclick={openPicker}
      data-testid="villa-move-bar-button"
    />
  {/if}
{/if}
