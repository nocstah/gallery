// Local Omarchy layer: Move album to a vault…, in an album's ⋮ (services/album.service's getAlbumActions). Gated as
// Merge into… is, the owner's own album and never To do, Villa or QR, and where Move to a vault… is offered at all.
// Only the owner's own photos in it move; photos other people added stay.
import type { AlbumResponseDto } from '@immich/sdk';
import type { ActionItem } from '@immich/ui';
import { mdiSafeSquareOutline } from '@mdi/js';
import type { MessageFormatter } from 'svelte-i18n';
import { canMoveToVault } from '$lib/gallery/vaults/move/handoff';
import { openMoveToVault } from '$lib/gallery/vaults/move/open';
import { authManager } from '$lib/managers/auth-manager.svelte';
import { specialAlbumOf } from '$lib/managers/special-albums.svelte';

export const getMoveAlbumToVaultAction = (
  $t: MessageFormatter,
  album: AlbumResponseDto,
  isOwned: boolean,
): ActionItem => ({
  title: $t('vault_move_album'),
  icon: mdiSafeSquareOutline,
  $if: () =>
    isOwned &&
    !specialAlbumOf(album.id) &&
    canMoveToVault(
      new URL(location.href),
      navigator.userAgent,
      authManager.authenticated ? authManager.user : undefined,
      [],
      { album: true, sharedLink: authManager.isSharedLink },
    ),
  onAction: () => void openMoveToVault({ kind: 'album', album: { id: album.id, albumName: album.albumName } }),
});
