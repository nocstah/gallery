<script lang="ts">
  import SidebarNavItem from '#lib/components/sidebar/sidebar-nav-item.svelte';
  import { VAULT_CHOOSER_URI, canLaunchVaultChooser } from '#lib/gallery/vaults/launcher.ts';
  import { lastMove } from '#lib/gallery/vaults/move/last-move.svelte.ts';
  import { openMoveToVault } from '#lib/gallery/vaults/move/open.ts';
  import { authManager } from '#lib/managers/auth-manager.svelte.ts';
  import { sidebarModeStore } from '#lib/stores/sidebar-mode.svelte.ts';
  import { Icon } from '@immich/ui';
  import { mdiRepeat, mdiSafeSquareOutline, mdiTrayArrowUp } from '@mdi/js';
  import { onMount } from 'svelte';
  import { t } from 'svelte-i18n';
  import { persisted } from 'svelte-persisted-store';
  import { page } from '$app/state';

  // Local Omarchy layer: Vaults opens the vault chooser. Beneath it, Continue a move picks up a move into the vault
  // unlocked there (it carries no selection, so it says nothing about any photo), and Move again hands the last
  // selection this tab moved to the chooser once more.
  const open = persisted<boolean>('vaults-open', false, {});

  let userAgent = $state('');
  onMount(() => {
    userAgent = navigator.userAgent;
  });
  const available = $derived(
    canLaunchVaultChooser(page.url, userAgent, authManager.authenticated && authManager.user.isAdmin),
  );
  const collapsed = $derived(sidebarModeStore.layout === 'rail' && !sidebarModeStore.railExpanded);
  const again = $derived(lastMove());
</script>

{#if available}
  <SidebarNavItem title={$t('photo_vaults')} href={VAULT_CHOOSER_URI} icon={mdiSafeSquareOutline} bind:expanded={$open}>
    {#snippet items()}
      <span class="hidden md:block">
        {@render row(
          $t('vault_move_resume'),
          mdiTrayArrowUp,
          () => void openMoveToVault({ kind: 'resume' }),
          'vault-move-resume',
        )}
        {#if again}
          {@render row($t('vault_move_again'), mdiRepeat, () => void openMoveToVault(again), 'vault-move-again')}
        {/if}
      </span>
    {/snippet}
  </SidebarNavItem>
{/if}

<!-- laid out like the rows under Shared (shared-links-row) -->
{#snippet row(label: string, icon: string, onclick: () => void, testId: string)}
  <button
    type="button"
    {onclick}
    title={collapsed ? label : undefined}
    data-testid={testId}
    class="flex place-items-center gap-4 rounded-e-full py-3 text-start transition-[padding,margin,width] delay-100 duration-100 hover:cursor-pointer hover:bg-subtle hover:text-immich-primary dark:text-immich-dark-fg dark:hover:bg-immich-dark-gray dark:hover:text-immich-dark-primary {collapsed
      ? 'ms-4 w-12 ps-3'
      : 'mx-3 w-[calc(100%-1.5rem)] ps-12 md:pe-4'}"
  >
    <div class="flex size-6 items-center justify-center">
      <Icon {icon} size="1.25em" aria-hidden={true} />
    </div>
    <div class="truncate text-sm font-medium" class:grow={!collapsed} class:w-0={collapsed} class:opacity-0={collapsed}>
      {label}
    </div>
  </button>
{/snippet}
