<script lang="ts">
  // Local Omarchy layer: Move to vault's dialog (gallery/vaults/move). Counts only: how many photos and videos go and
  // their size, read through the owner's own session, and never a vault. Locked Folder photos need the PIN again,
  // which unlocks only the move's own session, and Continue waits for it. Continue is a real link to the vault chooser,
  // so the browser opens the chooser inside the click; in the same click the offer is handed over (handoff.ts). The
  // chooser shows what the move takes and where it goes, and nothing is removed here before a vault has checked every
  // copy.
  import { measureMove, type MoveMeasure } from '#lib/gallery/moves/move-set.ts';
  import {
    VAULT_MOVE_URI,
    createMoveSession,
    dropMoveSession,
    handOffMove,
    unlockMoveSession,
    type HandOffResult,
    type MoveOffer,
    type MoveSession,
  } from '#lib/gallery/vaults/move/handoff.ts';
  import { rememberMove, type MoveRequest } from '#lib/gallery/vaults/move/last-move.svelte.ts';
  import { getByteUnitString } from '#lib/utils/byte-units.ts';
  import { Button, HStack, Modal, ModalBody, ModalFooter, PinInput, Text } from '@immich/ui';
  import { mdiSafeSquareOutline } from '@mdi/js';
  import { onDestroy, onMount } from 'svelte';
  import { locale, t } from 'svelte-i18n';

  type Props = { request: MoveRequest; onClose: (result?: HandOffResult) => void };

  const { request, onClose }: Props = $props();

  let measure = $state<MoveMeasure | undefined>();
  let failed = $state(false);
  // the move's own session, once the PIN step has made it; the hand-off takes it over
  let session: MoveSession | undefined;
  let pin = $state('');
  let pinState = $state<'none' | 'checking' | 'accepted' | 'wrong'>('none');
  let handing = $state<'idle' | 'waiting' | HandOffResult>('idle');

  const resume = $derived(request.kind === 'resume');
  // Locked Folder photos need the PIN; Continue a move asks for it in case its move has some.
  const needsPin = $derived(request.kind === 'selection' && (measure?.locked ?? 0) > 0);
  const counted = $derived(request.kind !== 'selection' || (!!measure && measure.ids.length > 0));
  const ready = $derived(
    handing === 'idle' && counted && (!needsPin || pinState === 'accepted') && pinState !== 'checking',
  );

  onMount(async () => {
    if (request.kind !== 'selection') {
      return;
    }
    try {
      measure = await measureMove(request.ids);
    } catch {
      failed = true;
    }
  });

  // A session made for the PIN and never handed over goes with the dialog. One handed over is the chooser's, or, if
  // nothing took it, the hand-off has deleted it already.
  onDestroy(() => {
    const held = session;
    session = undefined;
    if (held) {
      void dropMoveSession(held);
    }
  });

  const checkPin = async (code: string) => {
    pinState = 'checking';
    try {
      session ??= await createMoveSession();
      await unlockMoveSession(session, code);
      pinState = 'accepted';
    } catch {
      pinState = 'wrong';
      pin = '';
    }
  };

  const offer = (): MoveOffer => ({
    assets: request.kind === 'selection' ? (measure?.ids ?? []) : [],
    albums: request.kind === 'album' ? [request.album.id] : [],
    locked: pinState === 'accepted',
    resume,
    counts: measure ? { photos: measure.count, bytes: measure.bytes, locked: measure.locked } : {},
  });

  // The link's own default action opens the chooser; this hands the offer over in the same click.
  const continueMove = async () => {
    if (!ready) {
      return;
    }
    handing = 'waiting';
    try {
      const own = session ?? (await createMoveSession());
      session = undefined;
      const result = await handOffMove(offer(), own);
      if (result === 'accepted') {
        rememberMove(request);
      }
      handing = result;
    } catch {
      handing = 'refused';
    }
  };

  const outcome = {
    accepted: 'vault_move_accepted',
    busy: 'vault_move_busy',
    refused: 'vault_move_refused',
    unanswered: 'vault_move_unanswered',
  } as const satisfies Record<HandOffResult, string>;
  const title = $derived(
    resume ? $t('vault_move_resume') : request.kind === 'album' ? $t('vault_move_album') : $t('vault_move_to'),
  );
  const close = () => onClose(handing === 'idle' || handing === 'waiting' ? undefined : handing);
</script>

<Modal {title} icon={mdiSafeSquareOutline} onClose={close} size="small">
  <ModalBody>
    <div class="ws-vault-move" data-testid="vault-move-dialog">
      {#if handing !== 'idle'}
        <Text size="small" role="status">
          {handing === 'waiting' ? $t('vault_move_waiting') : $t(outcome[handing])}
        </Text>
      {:else}
        {#if request.kind === 'resume'}
          <Text size="small">{$t('vault_move_resume_prompt')}</Text>
        {:else if request.kind === 'album'}
          <Text size="small">{$t('vault_move_album_prompt', { values: { name: request.album.albumName } })}</Text>
        {:else if failed}
          <Text size="small" role="alert">{$t('vault_move_unreadable')}</Text>
        {:else if !measure}
          <Text size="small" role="status">{$t('vault_move_counting')}</Text>
        {:else}
          <Text size="small">
            {$t('vault_move_prompt', {
              values: { count: measure.count, size: getByteUnitString(measure.bytes, $locale ?? undefined) },
            })}
          </Text>
          {#if measure.offline > 0}
            <Text size="small">{$t('vault_move_offline', { values: { count: measure.offline } })}</Text>
          {/if}
        {/if}
        {#if !resume}
          <Text size="small">{$t('vault_move_keeps')}</Text>
          <p class="ws-vault-move-note">{$t('vault_move_never')}</p>
        {/if}
        {#if resume || needsPin}
          <Text size="small">
            {resume
              ? $t('vault_move_resume_pin')
              : $t('vault_move_locked', { values: { count: measure?.locked ?? 0 } })}
          </Text>
          {#if pinState === 'accepted'}
            <Text size="small" color="success" role="status">{$t('vault_move_pin_accepted')}</Text>
          {:else}
            <div class="ws-vault-move-pin" data-testid="vault-move-pin">
              <PinInput password bind:value={pin} onComplete={checkPin} />
            </div>
            {#if pinState === 'wrong'}
              <Text size="small" color="danger" role="alert">{$t('wrong_pin_code')}</Text>
            {/if}
          {/if}
        {/if}
      {/if}
    </div>
  </ModalBody>
  <ModalFooter>
    <HStack fullWidth>
      {#if handing === 'idle'}
        <Button shape="round" color="secondary" fullWidth onclick={close}>{$t('cancel')}</Button>
        {#if ready}
          <!-- a real link, as the Vaults entry is: the browser opens the vault chooser inside the click -->
          <Button
            shape="round"
            fullWidth
            href={VAULT_MOVE_URI}
            onclick={() => void continueMove()}
            data-testid="vault-move-continue"
          >
            {$t('vault_move_continue')}
          </Button>
        {:else}
          <Button shape="round" fullWidth disabled>{$t('vault_move_continue')}</Button>
        {/if}
      {:else}
        <Button shape="round" fullWidth disabled={handing === 'waiting'} onclick={close}>{$t('done')}</Button>
      {/if}
    </HStack>
  </ModalFooter>
</Modal>

<style>
  .ws-vault-move {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }
  .ws-vault-move-note {
    font-size: var(--ws-text-meta, 0.8125rem);
    line-height: 1.5;
    color: var(--immich-ui-muted);
  }
  .ws-vault-move-pin {
    display: flex;
    justify-content: center;
  }
</style>
