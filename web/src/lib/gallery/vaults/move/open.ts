// Local Omarchy layer: opens Move to vault's dialog (MoveToVaultDialog) for a selection, an album or Continue a move.
import { modalManager } from '@immich/ui';
import MoveToVaultDialog from '$lib/gallery/vaults/move/MoveToVaultDialog.svelte';
import type { MoveRequest } from '$lib/gallery/vaults/move/last-move.svelte';

export const openMoveToVault = (request: MoveRequest) => modalManager.show(MoveToVaultDialog, { request });
