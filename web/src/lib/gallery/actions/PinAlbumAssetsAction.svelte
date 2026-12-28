<script lang="ts">
  import MenuOption from '#lib/components/shared-components/context-menu/MenuOption.svelte';
  import { albumPins } from '#lib/gallery/album-pins.svelte.ts';
  import { assetMultiSelectManager } from '#lib/managers/asset-multi-select-manager.svelte.ts';
  import { IconButton } from '@immich/ui';
  import { mdiPinOffOutline, mdiPinOutline, mdiTimerSand } from '@mdi/js';
  import { t } from 'svelte-i18n';

  interface Props {
    albumId: string;
    menuItem?: boolean;
  }

  let { albumId, menuItem = false }: Props = $props();

  const selectedIds = $derived(assetMultiSelectManager.assets.map((asset) => asset.id));
  const allPinned = $derived(albumPins.areAllPinned(albumId, selectedIds));
  const text = $derived(allPinned ? $t('album_photo_unpin') : $t('album_photo_pin'));
  const icon = $derived(allPinned ? mdiPinOffOutline : mdiPinOutline);

  let loading = $state(false);

  const handleTogglePin = async () => {
    if (loading) {
      return;
    }
    const ids = [...selectedIds];
    if (ids.length === 0) {
      return;
    }
    loading = true;
    try {
      const ok = allPinned ? await albumPins.unpin(albumId, ids) : await albumPins.pin(albumId, ids);
      if (ok) {
        assetMultiSelectManager.clear();
      }
    } finally {
      loading = false;
    }
  };
</script>

{#if menuItem}
  <MenuOption {text} {icon} onClick={handleTogglePin} />
{:else if loading}
  <IconButton
    shape="round"
    color="secondary"
    variant="ghost"
    aria-label={$t('loading')}
    icon={mdiTimerSand}
    onclick={() => {}}
  />
{:else}
  <IconButton shape="round" color="secondary" variant="ghost" aria-label={text} {icon} onclick={handleTogglePin} />
{/if}
