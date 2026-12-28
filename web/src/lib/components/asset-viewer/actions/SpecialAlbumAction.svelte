<script lang="ts">
  // Local Omarchy layer: Move to a special album (To do, Villa: managers/special-albums) from the viewer, or take a photo
  // in it out again (Mark done); the album's key does the same. When the photo leaves the page's view (Photos once it is
  // archived, Archive once it is back in Photos) the viewer moves on to the next one first, as Archive does; in the
  // album itself the album page does that.
  import MenuOption from '#lib/components/shared-components/context-menu/MenuOption.svelte';
  import { assetViewerManager } from '#lib/managers/asset-viewer-manager.svelte.ts';
  import { eventManager } from '#lib/managers/event-manager.svelte.ts';
  import { isVillaSubAlbum, villaManager, type SpecialAlbumManager } from '#lib/managers/special-albums.svelte.ts';
  import { refreshAssets } from '#lib/utils/asset-refresh.ts';
  import { toTimelineAsset } from '#lib/utils/timeline-util.ts';
  import { AssetVisibility, type AlbumResponseDto, type AssetResponseDto } from '@immich/sdk';
  import { shortcut } from '@immich/ui';
  import { t } from 'svelte-i18n';

  interface Props {
    special: SpecialAlbumManager;
    asset: AssetResponseDto;
    album?: AlbumResponseDto;
  }

  let { special, asset, album }: Props = $props();

  const inAlbum = $derived(special.isAlbum(album?.id) || (special === villaManager && isVillaSubAlbum(album?.id)));
  const inside = $derived(inAlbum || (asset.tags ?? []).some((tag) => tag.value === special.name));

  let busy = false;

  const takeOut = async () => {
    const target = { id: asset.id, visibility: asset.visibility, ownerId: asset.ownerId };
    const fromAlbumId = inAlbum ? album?.id : undefined;
    if (inAlbum) {
      await special.done([target], { fromAlbumId });
      return;
    }
    const returning = await special.wouldReturn(target, { fromAlbumId });
    if (returning) {
      assetViewerManager.emit('AssetLeave', { asset, reason: 'archive' });
    }
    const result = await special.done([target], { fromAlbumId });
    if (result && returning) {
      eventManager.emit('AssetsUnarchive', [{ ...toTimelineAsset(asset), visibility: AssetVisibility.Timeline }]);
    }
  };

  const move = async () => {
    const leaving = asset.visibility === AssetVisibility.Timeline;
    if (leaving) {
      assetViewerManager.emit('AssetLeave', { asset, reason: 'archive' });
    }
    const moved = await special.move([{ id: asset.id, visibility: asset.visibility, ownerId: asset.ownerId }]);
    if (moved && leaving) {
      eventManager.emit('AssetsArchive', [asset.id]);
    }
  };

  const run = async () => {
    if (busy) {
      return;
    }
    busy = true;
    const id = asset.id;
    try {
      await (inside ? takeOut() : move());
      // the viewer's own copy (its tags, so the menu flips between Move and the way out)
      await refreshAssets([id]);
    } finally {
      busy = false;
    }
  };
</script>

<svelte:document {@attach shortcut({ shortcut: { key: special.shortcut }, onShortcut: run })} />

<MenuOption
  icon={inside ? special.doneIcon : special.icon}
  text={$t(inside ? special.words.done : special.words.move)}
  onClick={run}
  shortcutLabel={special.shortcut.toUpperCase()}
/>
