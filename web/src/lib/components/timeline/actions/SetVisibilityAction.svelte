<script lang="ts">
  import MenuOption from '#lib/components/shared-components/context-menu/MenuOption.svelte';
  import { vaultEdition } from '#lib/gallery/edition.ts';
  import { assetMultiSelectManager } from '#lib/managers/asset-multi-select-manager.svelte.ts';
  import { eventManager } from '#lib/managers/event-manager.svelte.ts';
  import { asMutation, executeMutation } from '#lib/queries/client.ts';
  import type { OnSetVisibility } from '#lib/utils/actions.ts';
  import { setLockedWithCompanions } from '#lib/utils/locked-companions.ts';
  import { AssetVisibility } from '@immich/sdk';
  import { Button, modalManager } from '@immich/ui';
  import { mdiLockOpenVariantOutline, mdiLockOutline } from '@mdi/js';
  import { t } from 'svelte-i18n';

  interface Props {
    onVisibilitySet: OnSetVisibility;
    menuItem?: boolean;
    unlock?: boolean;
  }

  let { onVisibilitySet, menuItem = false, unlock = false }: Props = $props();
  let loading = $state(false);

  const setLockedVisibility = async () => {
    const isConfirmed = await modalManager.showDialog({
      // Local Omarchy layer: the dialog is titled by the menu item that opens it ("Move out of the Locked Folder")
      title: unlock ? $t('move_off_locked_folder') : $t('move_to_locked_folder'),
      prompt: unlock ? $t('remove_from_locked_folder_confirmation') : $t('move_to_locked_folder_confirmation'),
      confirmText: $t('move'),
      confirmColor: unlock ? 'danger' : 'primary',
      icon: unlock ? mdiLockOpenVariantOutline : mdiLockOutline,
    });

    if (!isConfirmed) {
      return;
    }

    loading = true;
    const assetIds = assetMultiSelectManager.assets.map(({ id }) => id);
    const visibility = unlock ? AssetVisibility.Timeline : AssetVisibility.Locked;
    // Local Omarchy layer: the stack mates and Live Photo videos move with them
    await executeMutation(
      () =>
        asMutation(setLockedWithCompanions, {
          onSuccess: (moved) => eventManager.emit('AssetsUpdate', { ids: moved, visibility }),
          meta: { error: { toast: 'errors.unable_to_save_settings' } },
        }),
      [assetIds, unlock],
      { onSuccess: (moved) => onVisibilitySet(moved) },
    );
    loading = false;
  };
</script>

<!-- Local Omarchy layer: a vault's Gallery has no Locked Folder; the vault is the lock (gallery/edition) -->
{#if menuItem && !vaultEdition()}
  <MenuOption
    onClick={setLockedVisibility}
    text={unlock ? $t('move_off_locked_folder') : $t('move_to_locked_folder')}
    icon={unlock ? mdiLockOpenVariantOutline : mdiLockOutline}
  />
{:else if !vaultEdition()}
  <Button
    leadingIcon={unlock ? mdiLockOpenVariantOutline : mdiLockOutline}
    disabled={loading}
    size="medium"
    color="secondary"
    variant="ghost"
    onclick={setLockedVisibility}
  >
    {unlock ? $t('move_off_locked_folder') : $t('move_to_locked_folder')}
  </Button>
{/if}
