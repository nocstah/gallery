<script lang="ts">
  // Local Omarchy layer: Move to…, for the selection: one registration line in each photo menu and selection ⋮ (the
  // Locked Folder, Photos), and one item here for each place a move can go. Today that is a photo vault
  // (gallery/vaults/move). Another kind of destination, such as another of Kioku's libraries, adds its own rows here,
  // before the vault's, sharing what is moved (move-set.ts) but handing it over its own way; the pages keep one line.
  import MoveToVaultAction from '$lib/gallery/vaults/move/MoveToVaultAction.svelte';

  let { menuItem = false }: { menuItem?: boolean } = $props();
</script>

<MoveToVaultAction {menuItem} />
