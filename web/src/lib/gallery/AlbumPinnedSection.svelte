<script lang="ts">
  // Local Omarchy layer: pinned photos surfaced at the top of an album, above the chronological grid.
  // Renders with the same Thumbnail component, zoom scale, selection manager, right-click menu, and
  // viewer navigation as the album timeline below.
  import Thumbnail from '#lib/components/assets/thumbnail/Thumbnail.svelte';
  import { albumPins } from '#lib/gallery/album-pins.svelte.ts';
  import { workspaceGap } from '#lib/managers/VirtualScrollManager/VirtualScrollManager.svelte.ts';
  import type { AssetMultiSelectManager } from '#lib/managers/asset-multi-select-manager.svelte.ts';
  import { authManager } from '#lib/managers/auth-manager.svelte.ts';
  import { eventManager } from '#lib/managers/event-manager.svelte.ts';
  import { thumbnailZoomManager } from '#lib/managers/thumbnail-zoom-manager.svelte.ts';
  import { layoutJustifiedRows } from '#lib/managers/timeline-manager/internal/row-cuts.ts';
  import type { TimelineAsset } from '#lib/managers/timeline-manager/types.ts';
  import { getAssetInfoQuery } from '#lib/queries/asset.query.ts';
  import { queryClient } from '#lib/queries/client.ts';
  import { keyboardManager } from '#lib/stores/keyboard-manager.svelte.ts';
  import { mediaQueryManager } from '#lib/stores/media-query-manager.svelte.ts';
  import { navigate } from '#lib/utils/navigation.ts';
  import { toTimelineAsset } from '#lib/utils/timeline-util.ts';
  import { AssetVisibility, isHttpError, type AssetResponseDto, type UserResponseDto } from '@immich/sdk';
  import { Icon } from '@immich/ui';
  import { mdiPin } from '@mdi/js';
  import { onMount, untrack } from 'svelte';
  import { t } from 'svelte-i18n';
  import { SvelteMap } from 'svelte/reactivity';

  interface Props {
    albumId: string;
    assetInteraction: AssetMultiSelectManager;
    albumUsers?: UserResponseDto[];
    showArchiveIcon?: boolean;
    /** Timeline viewport width fallback before clientWidth binds, so initial layout aligns edge to edge. */
    viewportWidth?: number;
    /** Tile gap from the timeline below (respects Compact mode and --ws-gap). */
    spacing?: number;
    /** Seeds newly pinned assets already loaded in the timeline so they render immediately without refetching. */
    resolveAsset?: (id: string) => TimelineAsset | undefined;
    /** Populated with loaded pinned TimelineAssets so TileContextMenu can resolve right-clicks. */
    onAssetsResolved?: (assets: Record<string, TimelineAsset>) => void;
  }

  let {
    albumId,
    assetInteraction,
    albumUsers = [],
    showArchiveIcon = false,
    viewportWidth = 0,
    spacing = undefined,
    resolveAsset,
    onAssetsResolved,
  }: Props = $props();

  const pinnedIds = $derived(albumPins.idsFor(albumId));
  const maxMd = $derived(mediaQueryManager.maxMd);
  let containerWidth = $state(0);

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
    const missing: string[] = [];
    let seededAny = false;
    untrack(() => {
      for (const id of ids) {
        if (loadedAssets.has(id) || skippedIds.has(id)) {
          continue;
        }
        const local = resolveAsset?.(id);
        if (local) {
          if (local.isTrashed || local.visibility === AssetVisibility.Locked) {
            skippedIds.add(id);
          } else {
            loadedAssets.set(local.id, { ...local });
            seededAny = true;
          }
          continue;
        }
        missing.push(id);
      }
    });
    if (seededAny || missing.length === 0) {
      onAssetsResolved?.(untrack(() => snapshotResolved(ids)));
    }
    if (missing.length === 0) {
      return;
    }

    void (async () => {
      const results = await Promise.all(
        missing.map((id) =>
          queryClient
            .query(getAssetInfoQuery({ ...authManager.params, id }))
            .then((dto: AssetResponseDto) => ({ id, dto, permanentError: false }))
            .catch((error: unknown) => ({
              id,
              dto: undefined,
              permanentError: isHttpError(error) && (error.status === 403 || error.status === 404),
            })),
        ),
      );
      if (cancelled) {
        return;
      }
      for (const { id, dto, permanentError } of results) {
        if (!dto) {
          if (permanentError) {
            skippedIds.add(id);
          }
          continue;
        }
        if (dto.isTrashed || dto.visibility === AssetVisibility.Locked) {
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

  // Keep rendered pinned tiles in sync with live edits (favorite, archive, rotate/crop) without waiting for a reload.
  onMount(() => {
    const syncAsset = (next: TimelineAsset) => {
      if (!loadedAssets.has(next.id)) {
        return;
      }
      if (next.isTrashed || next.visibility === AssetVisibility.Locked) {
        loadedAssets.delete(next.id);
      } else {
        loadedAssets.set(next.id, { ...next });
      }
      onAssetsResolved?.(snapshotResolved(pinnedIds));
    };

    return eventManager.on({
      AssetUpdate: (asset) => syncAsset(toTimelineAsset(asset)),
      AssetsUpdate: ({ ids, isFavorite }) => {
        if (isFavorite === undefined) {
          return;
        }
        let changed = false;
        for (const id of ids) {
          const existing = loadedAssets.get(id);
          if (!existing || existing.isFavorite === isFavorite) {
            continue;
          }
          loadedAssets.set(id, { ...existing, isFavorite });
          changed = true;
        }
        if (changed) {
          onAssetsResolved?.(snapshotResolved(pinnedIds));
        }
      },
      AssetsArchive: (ids) => {
        let changed = false;
        for (const id of ids) {
          const existing = loadedAssets.get(id);
          if (!existing || existing.visibility === AssetVisibility.Archive) {
            continue;
          }
          loadedAssets.set(id, { ...existing, visibility: AssetVisibility.Archive });
          changed = true;
        }
        if (changed) {
          onAssetsResolved?.(snapshotResolved(pinnedIds));
        }
      },
      AssetsUnarchive: (assets) => {
        for (const asset of assets) {
          syncAsset(asset);
        }
      },
      AssetsChanged: (assets) => {
        for (const asset of assets) {
          syncAsset(asset);
        }
      },
    });
  });

  const pinnedAssets = $derived(
    pinnedIds.map((id) => loadedAssets.get(id)).filter((asset): asset is TimelineAsset => !!asset),
  );

  const rowHeight = $derived(Math.round((maxMd ? 100 : 235) * thumbnailZoomManager.scale));
  const tileSpacing = $derived(spacing ?? thumbnailZoomManager.spacingFor(workspaceGap()));
  const gridWidth = $derived(Math.floor(containerWidth || viewportWidth || 0));
  const layout = $derived(
    layoutJustifiedRows(
      pinnedAssets.map((asset) => asset.ratio),
      { width: gridWidth, rowHeight, spacing: tileSpacing },
    ),
  );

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

    <div
      class="ws-album-pinned-grid"
      data-image-grid
      bind:clientWidth={containerWidth}
      style:height="{layout.height}px"
    >
      {#each pinnedAssets as asset, index (asset.id)}
        {const box = $derived(layout.boxes[index])}
        <div
          class="ws-album-pinned-tile"
          data-asset-id={asset.id}
          style:top="{box.top}px"
          style:inset-inline-start="{box.left}px"
          style:width="{box.width}px"
          style:height="{box.height}px"
        >
          <Thumbnail
            {asset}
            {albumUsers}
            {showArchiveIcon}
            showStackedIcon={true}
            stackBadgeExpands={false}
            pinned={true}
            thumbnailWidth={box.width}
            thumbnailHeight={box.height}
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
