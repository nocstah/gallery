<script lang="ts">
  // Local Omarchy layer: Move to…, for the selection: one registration line in each photo menu and selection ⋮
  // (Photos, an album, a person's page, the Locked Folder), and one row here for each place a move can go: each other
  // library of Kioku's, in the context's order (MoveDialog), then a photo vault (gallery/vaults/move), so each menu
  // keeps its one line. A library's row shows only where a move can start: the page conditions (move-gates), and a
  // selection with photos of the owner's own and none in the trash or the Locked Folder, so the Locked Folder's menus
  // show the vault's row alone; the vault's row gates itself (canMoveToVault). On a person's page a library move names
  // that person too, so the destination can say where its face recognition put them.
  import MenuOption from '#lib/components/shared-components/context-menu/MenuOption.svelte';
  import type { Library } from '#lib/gallery/libraries/library-file.ts';
  import MoveToVaultAction from '#lib/gallery/vaults/move/MoveToVaultAction.svelte';
  import { assetMultiSelectManager } from '#lib/managers/asset-multi-select-manager.svelte.ts';
  import { authManager } from '#lib/managers/auth-manager.svelte.ts';
  import type { PersonResponseDto } from '@immich/sdk';
  import { Button, modalManager } from '@immich/ui';
  import { mdiImageMove } from '@mdi/js';
  import { onMount } from 'svelte';
  import { t } from 'svelte-i18n';
  import { page } from '$app/state';
  import MoveDialog from './MoveDialog.svelte';
  import { canMoveFrom, isOwnPerson, movePerson, moveTargets } from './move-gates';

  type Props = {
    menuItem?: boolean;
    /** the person whose page this is: the move names them */
    person?: PersonResponseDto;
  };

  let { menuItem = false, person }: Props = $props();

  let userAgent = $state('');
  onMount(() => {
    userAgent = navigator.userAgent;
  });

  const owner = $derived(authManager.authenticated && !authManager.isSharedLink ? authManager.user : undefined);
  const selection = $derived(canMoveFrom(page.url, userAgent, owner, assetMultiSelectManager.assets));
  const targets = $derived(selection ? moveTargets() : []);

  // the selection as the row was drawn, since a right-click menu closes before its row's action runs (a row is drawn
  // only with a selection)
  const move = (destination: Library) => {
    const chosen = selection;
    return () => {
      if (!chosen) {
        return;
      }
      void modalManager.show(MoveDialog, {
        request: {
          kind: 'selection',
          ids: chosen.ids,
          notOwned: chosen.notOwned,
          ...(person && isOwnPerson(person) && { person: movePerson(person) }),
        },
        destination,
      });
    };
  };
</script>

{#if selection}
  {#each targets as destination (destination.id)}
    {#if menuItem}
      <MenuOption
        icon={mdiImageMove}
        text={$t('moves_move_to', { values: { library: destination.name } })}
        onClick={move(destination)}
        testId="move-to-library"
      />
    {:else}
      <Button leadingIcon={mdiImageMove} size="medium" color="secondary" variant="ghost" onclick={move(destination)}>
        {$t('moves_move_to', { values: { library: destination.name } })}
      </Button>
    {/if}
  {/each}
{/if}
<MoveToVaultAction {menuItem} />
