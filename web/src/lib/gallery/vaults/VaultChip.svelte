<script lang="ts">
  import { vaultEdition } from '#lib/gallery/edition.ts';
  import { Icon } from '@immich/ui';
  import { mdiLockOutline } from '@mdi/js';
  import { t } from 'svelte-i18n';

  // Local Omarchy layer: subtle indicator beside the mark in the vault edition so an open private vault
  // window is visually unmistakable from Main and ordinary unencrypted libraries.
  const isVault = $derived(vaultEdition());
</script>

{#if isVault}
  <span class="ws-vault-chip-room" data-testid="vault-chip">
    <span class="ws-vault-chip" title={$t('vault_chip')}>
      <Icon icon={mdiLockOutline} size="0.8rem" aria-hidden={true} />
      <span class="ws-vault-chip-name">{$t('vault_chip')}</span>
    </span>
  </span>
{/if}

<style>
  .ws-vault-chip-room {
    container-type: inline-size;
    display: flex;
    flex: 1 1 0;
    align-items: center;
    min-width: 0;
    padding-inline: 0.25rem 0.5rem;
  }
  .ws-vault-chip {
    display: inline-flex;
    gap: 0.3rem;
    align-items: center;
    max-width: 100%;
    padding: 0.125rem 0.45rem;
    border: 1px solid var(--immich-ui-primary);
    border-radius: var(--ws-radius);
    background: color-mix(in oklab, var(--immich-ui-primary) 14%, var(--immich-ui-light));
    color: var(--immich-ui-dark);
    font-size: var(--ws-text-meta);
    font-weight: 600;
    line-height: 1.25;
    white-space: nowrap;
  }
  .ws-vault-chip-name {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  @container (max-width: 4.5rem) {
    .ws-vault-chip-name {
      display: none;
    }
  }
  @media (max-width: 639px) {
    .ws-vault-chip-room {
      display: none;
    }
  }
</style>
