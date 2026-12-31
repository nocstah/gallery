<script lang="ts">
  // Local Omarchy layer: keyboard-first modal for filing photos into Villa sub-albums (Shift+V, right-click "Move to
  // Villa…", selection bar button, or dropping photos onto a Villa folder card). Pre-selects the last destination so
  // Shift+V → Enter files in two keystrokes, and typing a new name creates the sub-album and moves photos in one step.
  import { initInput } from '#lib/actions/focus.ts';
  import { villaFolders } from '#lib/managers/album-folders.svelte.ts';
  import type { SpecialAsset } from '#lib/managers/special-albums.svelte.ts';
  import { getAssetMediaUrl } from '#lib/utils.ts';
  import { Icon, Modal, ModalBody, ModalFooter, Text } from '@immich/ui';
  import { mdiClose, mdiFolderOutline, mdiHomeOutline, mdiImageAlbum, mdiKeyboardReturn, mdiPlus } from '@mdi/js';
  import { t } from 'svelte-i18n';
  import {
    moveAssetsToVillaTarget,
    villaFolderPathLabel,
    villaMoveTargets,
    type VillaMoveResult,
    type VillaMoveTarget,
  } from './villa-move';

  interface Props {
    assets: SpecialAsset[];
    fromAlbumId?: string | null;
    initialFolderId?: string | null;
    onClose: (result?: VillaMoveResult) => void;
  }

  let { assets, fromAlbumId = null, initialFolderId = null, onClose }: Props = $props();

  let search = $state('');
  let folderScopeId = $state<string | null>(initialFolderId);
  let createFolderId = $state<string | null>(initialFolderId);
  let selectedIndex = $state(0);
  let busy = $state(false);

  const byName = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });

  const folderOptions = $derived(
    villaFolders.folders
      .map((folder) => ({ id: folder.id, label: villaFolderPathLabel(folder.id) || folder.name }))
      .sort((a, b) => byName(a.label, b.label)),
  );

  const allTargets = $derived(villaMoveTargets({ excludeAlbumId: fromAlbumId, folderId: folderScopeId }));

  const query = $derived(search.trim());
  const lowerQuery = $derived(query.toLowerCase());

  const filteredTargets = $derived(
    lowerQuery
      ? allTargets.filter(
          (target) =>
            target.name.toLowerCase().includes(lowerQuery) || target.folderPath.toLowerCase().includes(lowerQuery),
        )
      : allTargets,
  );

  const exactMatch = $derived(
    lowerQuery.length > 0 && filteredTargets.some((target) => target.name.toLowerCase() === lowerQuery),
  );
  const showCreateRow = $derived(query.length > 0 && !exactMatch);

  type Row = { kind: 'target'; target: VillaMoveTarget } | { kind: 'create'; name: string };
  const rows = $derived<Row[]>([
    ...filteredTargets.map((target): Row => ({ kind: 'target', target })),
    ...(showCreateRow ? [{ kind: 'create' as const, name: query }] : []),
  ]);

  $effect(() => {
    // Clamp highlight whenever the filtered list shrinks or grows
    if (rows.length === 0) {
      selectedIndex = -1;
    } else if (selectedIndex < 0 || selectedIndex >= rows.length) {
      selectedIndex = 0;
    }
  });

  const activeScopeLabel = $derived(folderScopeId ? villaFolderPathLabel(folderScopeId) : '');

  const selectTarget = async (target: VillaMoveTarget) => {
    if (busy) {
      return;
    }
    busy = true;
    try {
      const result = await moveAssetsToVillaTarget(assets, { id: target.id, name: target.name }, fromAlbumId);
      onClose(result);
    } finally {
      busy = false;
    }
  };

  const createAndMove = async (name: string) => {
    if (busy || !name) {
      return;
    }
    busy = true;
    try {
      const targetFolder = folderScopeId ?? createFolderId;
      const created = await villaFolders.createAlbumIn(name, targetFolder);
      if (!created) {
        return;
      }
      const result = await moveAssetsToVillaTarget(assets, { id: created.id, name: created.albumName }, fromAlbumId);
      onClose(result);
    } finally {
      busy = false;
    }
  };

  const activate = async (row: Row | undefined) => {
    if (!row) {
      return;
    }
    if (row.kind === 'target') {
      await selectTarget(row.target);
    } else {
      await createAndMove(row.name);
    }
  };

  const onkeydown = async (event: KeyboardEvent) => {
    if (event.isComposing) {
      return;
    }
    if (['ArrowDown', 'ArrowUp', 'Enter'].includes(event.key)) {
      event.preventDefault();
    }
    if (event.key === 'ArrowDown' && rows.length > 0) {
      selectedIndex = (selectedIndex + 1) % rows.length;
    } else if (event.key === 'ArrowUp' && rows.length > 0) {
      selectedIndex = (selectedIndex - 1 + rows.length) % rows.length;
    } else if (event.key === 'Enter') {
      await activate(rows[selectedIndex] ?? rows[0]);
    }
  };
</script>

<Modal
  title={$t('villa_move_title', { values: { count: assets.length } })}
  onClose={() => onClose(undefined)}
  size="small"
>
  <ModalBody>
    <div class="ws-villa-move" data-testid="villa-move-modal">
      <input
        class="ws-villa-move-input"
        placeholder={$t('villa_move_search')}
        {onkeydown}
        bind:value={search}
        disabled={busy}
        data-testid="villa-move-search"
        use:initInput
      />

      {#if activeScopeLabel}
        <div class="ws-villa-move-scope">
          <Icon icon={mdiFolderOutline} size="14" aria-hidden={true} />
          <span>{activeScopeLabel}</span>
          <button
            type="button"
            class="ws-villa-move-scope-clear"
            aria-label={$t('clear')}
            onclick={() => {
              folderScopeId = null;
              selectedIndex = 0;
            }}
          >
            <Icon icon={mdiClose} size="14" />
          </button>
        </div>
      {/if}

      {#if showCreateRow && !folderScopeId && folderOptions.length > 0}
        <label class="ws-villa-move-folder-pick">
          <span>{$t('folder')}</span>
          <select bind:value={createFolderId} disabled={busy}>
            <option value={null}>{$t('villa')}</option>
            {#each folderOptions as folder (folder.id)}
              <option value={folder.id}>{folder.label}</option>
            {/each}
          </select>
        </label>
      {/if}

      <div class="ws-villa-move-list immich-scrollbar" role="listbox" aria-label={$t('villa_subalbums')}>
        {#if rows.length === 0}
          <p class="ws-villa-move-empty">{$t('villa_move_empty_hint')}</p>
        {:else}
          {#each rows as row, index (row.kind === 'target' ? row.target.id : `create:${row.name}`)}
            {#if row.kind === 'target'}
              <button
                type="button"
                role="option"
                aria-selected={selectedIndex === index}
                class="ws-villa-move-row"
                class:is-selected={selectedIndex === index}
                disabled={busy}
                onmouseenter={() => (selectedIndex = index)}
                onclick={() => void selectTarget(row.target)}
                data-testid="villa-move-option-{row.target.id}"
              >
                <span class="ws-villa-move-thumb">
                  {#if row.target.thumbnailAssetId}
                    <img
                      src={getAssetMediaUrl({ id: row.target.thumbnailAssetId })}
                      alt=""
                      class="size-full object-cover"
                    />
                  {:else}
                    <Icon icon={row.target.isRoot ? mdiHomeOutline : mdiImageAlbum} size="18" aria-hidden={true} />
                  {/if}
                </span>
                <span class="ws-villa-move-text">
                  <span class="ws-villa-move-name">{row.target.name}</span>
                  {#if row.target.folderPath}
                    <span class="ws-villa-move-path">{row.target.folderPath}</span>
                  {/if}
                </span>
                <span class="ws-villa-move-count">{row.target.assetCount}</span>
              </button>
            {:else}
              <button
                type="button"
                role="option"
                aria-selected={selectedIndex === index}
                class="ws-villa-move-row is-create"
                class:is-selected={selectedIndex === index}
                disabled={busy}
                onmouseenter={() => (selectedIndex = index)}
                onclick={() => void createAndMove(row.name)}
                data-testid="villa-move-create"
              >
                <span class="ws-villa-move-thumb">
                  <Icon icon={mdiPlus} size="18" aria-hidden={true} />
                </span>
                <span class="ws-villa-move-text">
                  <span class="ws-villa-move-name">
                    {$t('villa_move_create', { values: { name: row.name } })}
                  </span>
                  {#if folderScopeId ?? createFolderId}
                    <span class="ws-villa-move-path">{villaFolderPathLabel(folderScopeId ?? createFolderId)}</span>
                  {/if}
                </span>
              </button>
            {/if}
          {/each}
        {/if}
      </div>
    </div>
  </ModalBody>
  <ModalFooter>
    <div class="flex w-full items-center justify-center gap-2">
      <span class="rounded-sm bg-gray-300 p-1 dark:bg-gray-500">
        <Icon icon={mdiKeyboardReturn} size="0.9rem" />
      </span>
      <Text size="tiny">{$t('to_select')}</Text>
    </div>
  </ModalFooter>
</Modal>
