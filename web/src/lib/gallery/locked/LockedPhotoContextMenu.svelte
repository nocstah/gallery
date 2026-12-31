<script lang="ts">
  import TileContextMenu from '#lib/components/timeline/TileContextMenu.svelte';
  import DeleteAssets from '#lib/components/timeline/actions/DeleteAssetsAction.svelte';
  import DownloadAction from '#lib/components/timeline/actions/DownloadAction.svelte';
  import SetVisibilityAction from '#lib/components/timeline/actions/SetVisibilityAction.svelte';
  import { vaultEdition } from '#lib/gallery/edition.ts';
  import MoveToActions from '#lib/gallery/moves/MoveToActions.svelte';
  import ChangeDate from '#lib/gallery/timeline/actions/ChangeDateAction.svelte';
  import ChangeDescription from '#lib/gallery/timeline/actions/ChangeDescriptionAction.svelte';
  import ChangeLocation from '#lib/gallery/timeline/actions/ChangeLocationAction.svelte';
  import { assetMultiSelectManager } from '#lib/managers/asset-multi-select-manager.svelte.ts';
  import type { TimelineManager } from '#lib/managers/timeline-manager/timeline-manager.svelte.ts';

  let { timelineManager, onRemove }: { timelineManager: TimelineManager; onRemove: (ids: string[]) => void } = $props();
</script>

<TileContextMenu
  grid="#asset-grid"
  findAsset={(id) => timelineManager.getTimelineMonthByAssetId(id)?.findAssetById({ id })}
  assetInteraction={assetMultiSelectManager}
  withStackItems={false}
  hasDownload
  editCount={2 + (vaultEdition() ? 0 : 1)}
>
  {#snippet downloads()}
    <DownloadAction menuItem />
  {/snippet}
  {#snippet edit()}
    <ChangeDate menuItem />
    <ChangeLocation menuItem />
    <ChangeDescription menuItem />
  {/snippet}
  {#snippet more()}
    <SetVisibilityAction menuItem unlock onVisibilitySet={onRemove} />
    <MoveToActions menuItem />
    <DeleteAssets menuItem force onAssetDelete={onRemove} />
  {/snippet}
</TileContextMenu>
