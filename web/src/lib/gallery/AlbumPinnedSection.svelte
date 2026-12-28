<script lang="ts">
  // Local Omarchy layer: pinned photos surfaced at the top of an album, above the chronological grid.
  // Renders with the same Thumbnail component, zoom scale, selection manager, right-click menu, and
  // viewer navigation as the album timeline below.
  import Thumbnail from '#lib/components/assets/thumbnail/Thumbnail.svelte';
  import { albumPins } from '#lib/gallery/album-pins.svelte.ts';
  import type { AssetMultiSelectManager } from '#lib/managers/asset-multi-select-manager.svelte.ts';
  import { authManager } from '#lib/managers/auth-manager.svelte.ts';
  import { thumbnailZoomManager } from '#lib/managers/thumbnail-zoom-manager.svelte.ts';
  import type { TimelineAsset } from '#lib/managers/timeline-manager/types.ts';
  import { getAssetInfoQuery } from '#lib/queries/asset.query.ts';
  import { queryClient } from '#lib/queries/client.ts';
  import { keyboardManager } from '#lib/stores/keyboard-manager.svelte.ts';
  import { mediaQueryManager } from '#lib/stores/media-query-manager.svelte.ts';
  import { navigate } from '#lib/utils/navigation.ts';
  import { toTimelineAsset } from '#lib/utils/timeline-util.ts';
  import { AssetVisibility, type AssetResponseDto, type UserResponseDto } from '@immich/sdk';
  import { Icon } from '@immich/ui';
  import { mdiPin } from '@mdi/js';
  import { untrack } from 'svelte';
  import { t } from 'svelte-i18n';
  import { SvelteMap } from 'svelte/reactivity';

  interface Props {
    albumId: string;
    assetInteraction: AssetMultiSelectManager;
    albumUsers?: UserResponseDto[];
    showArchiveIcon?: boolean;
    /** Populated with loaded pinned TimelineAssets so TileContextMenu can resolve right-clicks. */
    onAssetsResolved?: (assets: Record<string, TimelineAsset>) => void;
  }

  let { albumId, assetInteraction, albumUsers = [], showArchiveIcon = false, onAssetsResolved }: Props = $props();

  const pinnedIds = $derived(albumPins.idsFor(albumId));
  const maxMd = $derived(mediaQueryManager.maxMd);

  let loadedAssets = new SvelteMap<string, TimelineAsset>();
  // Plain (non-reactive) tracking so writes inside the fetch effect never re-trigger the effect.
  let loadedForAlbum: string | undefined;
  // eslint-disable-next-line svelte/prefer-svelte-reactivity
  const skippedIds = new Set<string>();
  const toSet = (items: string[]) => new Set(items);

  const snapshotResolved = (ids: string[]): Record<string, TimelineAsset> => {
    const current: Record<string, TimelineAsset> = {};
    for (const id of ids) {
      const asset = loadedAssets.get(id);
      if (asset) {
        current[id] = asset;
      }
    }
    return current;
  };

  // Fetch full AssetResponseDto for pinned IDs not yet cached in `loadedAssets`.
  $effect(() => {
    const currentAlbumId = albumId;
    const ids = pinnedIds;

    if (loadedForAlbum !== currentAlbumId) {
      loadedForAlbum = currentAlbumId;
      loadedAssets.clear();
      skippedIds.clear();
    }

    const activeIds = toSet(ids);
    for (const id of skippedIds) {
      if (!activeIds.has(id)) {
        skippedIds.delete(id);
      }
    }

    if (ids.length === 0) {
      onAssetsResolved?.({});
      return;
    }

    let cancelled = false;
    const missing = untrack(() => ids.filter((id) => !loadedAssets.has(id) && !skippedIds.has(id)));
    if (missing.length === 0) {
      onAssetsResolved?.(untrack(() => snapshotResolved(ids)));
      return;
    }

    void (async () => {
      const results = await Promise.all(
        missing.map((id) =>
          queryClient
            .query(getAssetInfoQuery({ ...authManager.params, id }))
            .then((dto: AssetResponseDto) => ({ id, dto }))
            .catch(() => ({ id, dto: undefined })),
        ),
      );
      if (cancelled) {
        return;
      }
      for (const { id, dto } of results) {
        if (!dto || dto.isTrashed || dto.visibility === AssetVisibility.Locked) {
          skippedIds.add(id);
          continue;
        }
        loadedAssets.set(dto.id, toTimelineAsset(dto));
      }
      onAssetsResolved?.(untrack(() => snapshotResolved(ids)));
    })();

    return () => {
      cancelled = true;
    };
  });

  const pinnedAssets = $derived(
    pinnedIds.map((id) => loadedAssets.get(id)).filter((asset): asset is TimelineAsset => !!asset),
  );

  const rowHeight = $derived(Math.max(88, Math.min(280, Math.round((maxMd ? 110 : 196) * thumbnailZoomManager.scale))));

  const tileWidthFor = (asset: TimelineAsset) => {
    const ratio = Number.isFinite(asset.ratio) && asset.ratio > 0 ? Math.max(0.6, Math.min(2.4, asset.ratio)) : 1;
    return Math.round(rowHeight * ratio);
  };

  const toggleSelect = (asset: TimelineAsset) => {
    if (assetInteraction.hasSelectedAsset(asset.id)) {
      assetInteraction.removeAssetFromMultiselectGroup(asset.id);
      assetInteraction.setAssetSelectionStart(null);
    } else {
      assetInteraction.selectAsset(asset);
      assetInteraction.setAssetSelectionStart(asset);
    }
  };

  const handleTileClick = (asset: TimelineAsset) => {
    if (assetInteraction.selectionActive || keyboardManager.shift) {
      toggleSelect(asset);
      return;
    }
    void navigate({ targetRoute: 'current', assetId: asset.id });
  };
</script>

{#if pinnedAssets.length > 0}
  <section class="ws-album-pinned" data-testid="album-pinned-section" aria-label={$t('album_photo_pinned')}>
    <header class="ws-album-pinned-header">
      <Icon icon={mdiPin} size="14" aria-hidden={true} />
      <span>{$t('album_photo_pinned')}</span>
      <span class="ws-album-pinned-count">{pinnedAssets.length}</span>
    </header>

    <div class="ws-album-pinned-grid">
      {#each pinnedAssets as asset (asset.id)}
        {const width = tileWidthFor(asset)}
        <div class="ws-album-pinned-tile" style:width="{width}px" style:height="{rowHeight}px">
          <Thumbnail
            {asset}
            {albumUsers}
            {showArchiveIcon}
            showStackedIcon={true}
            pinned={true}
            thumbnailWidth={width}
            thumbnailHeight={rowHeight}
            selected={assetInteraction.hasSelectedAsset(asset.id)}
            selectionCandidate={assetInteraction.hasSelectionCandidate(asset.id)}
            onClick={handleTileClick}
            onSelect={toggleSelect}
            onPreview={assetInteraction.selectionActive
              ? (clicked) => void navigate({ targetRoute: 'current', assetId: clicked.id })
              : undefined}
          />
        </div>
      {/each}
    </div>
  </section>
{/if}
