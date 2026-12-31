<script lang="ts">
  // Local Omarchy layer: Move to a vault…, for the selection, in the photo menus and the selection's ⋮
  // (gallery/moves/MoveToActions). Offered on this desktop's Kioku to its owner, for photos all the owner's own and
  // none of them trashed (canMoveToVault); the dialog then counts them and hands them to the vault chooser.
  import MenuOption from '#lib/components/shared-components/context-menu/MenuOption.svelte';
  import { canMoveToVault } from '#lib/gallery/vaults/move/handoff.ts';
  import { openMoveToVault } from '#lib/gallery/vaults/move/open.ts';
  import { assetMultiSelectManager } from '#lib/managers/asset-multi-select-manager.svelte.ts';
  import { authManager } from '#lib/managers/auth-manager.svelte.ts';
  import { Button } from '@immich/ui';
  import { mdiSafeSquareOutline } from '@mdi/js';
  import { onMount } from 'svelte';
  import { t } from 'svelte-i18n';
  import { page } from '$app/state';

  let { menuItem = false }: { menuItem?: boolean } = $props();

  let userAgent = $state('');
  onMount(() => {
    userAgent = navigator.userAgent;
  });
  const available = $derived(
    canMoveToVault(
      page.url,
      userAgent,
      authManager.authenticated ? authManager.user : undefined,
      assetMultiSelectManager.assets,
      { sharedLink: authManager.isSharedLink },
    ),
  );

  const move = () =>
    void openMoveToVault({ kind: 'selection', ids: assetMultiSelectManager.assets.map(({ id }) => id) });
</script>

{#if available}
  {#if menuItem}
    <MenuOption icon={mdiSafeSquareOutline} text={$t('vault_move_to')} onClick={move} testId="vault-move-to" />
  {:else}
    <Button leadingIcon={mdiSafeSquareOutline} size="medium" color="secondary" variant="ghost" onclick={move}>
      {$t('vault_move_to')}
    </Button>
  {/if}
{/if}
