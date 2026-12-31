<script lang="ts">
  // Local Omarchy layer: Shift+V ("Move to Villa…") in the fullscreen photo viewer. Inside Villa (root or a
  // sub-album), moves the photo cleanly into another Villa sub-album (or back to Villa root) and lets
  // TimelineAssetViewer advance on AlbumRemoveAssets. From Photos/Archive, files the photo straight into a Villa
  // sub-album and advances on AssetLeave when archiving out of the timeline.
  import MenuOption from '#lib/components/shared-components/context-menu/MenuOption.svelte';
  import { assetViewerManager } from '#lib/managers/asset-viewer-manager.svelte.ts';
  import { eventManager } from '#lib/managers/event-manager.svelte.ts';
  import { isAnyVillaAlbum, villaManager } from '#lib/managers/special-albums.svelte.ts';
  import { refreshAssets } from '#lib/utils/asset-refresh.ts';
  import { AssetVisibility, type AlbumResponseDto, type AssetResponseDto } from '@immich/sdk';
  import { modalManager, shortcut } from '@immich/ui';
  import { mdiFolderMoveOutline } from '@mdi/js';
  import { t } from 'svelte-i18n';
  import { openVillaMoveModal } from './villa-move';

  interface Props {
    asset: AssetResponseDto;
    album?: AlbumResponseDto;
  }

  let { asset, album }: Props = $props();

  let busy = false;

  const run = async () => {
    if (busy || !villaManager.offered || modalManager.isOpen()) {
      return;
    }
    busy = true;
    const current = asset;
    const fromAlbumId = album?.id && isAnyVillaAlbum(album.id) ? album.id : null;
    try {
      const moved = await openVillaMoveModal(
        [{ id: current.id, visibility: current.visibility, ownerId: current.ownerId }],
        { fromAlbumId },
      );
      if (!moved) {
        return;
      }
      if (!fromAlbumId && moved.archived.includes(current.id) && current.visibility === AssetVisibility.Timeline) {
        assetViewerManager.emit('AssetLeave', { asset: current, reason: 'archive' });
        eventManager.emit('AssetsArchive', moved.archived);
      }
      await refreshAssets([current.id]);
    } finally {
      busy = false;
    }
  };
</script>

<svelte:document {@attach shortcut({ shortcut: { key: 'V', shift: true }, onShortcut: run })} />

<MenuOption icon={mdiFolderMoveOutline} text={$t('villa_move_to_ellipsis')} onClick={run} shortcutLabel="⇧V" />
