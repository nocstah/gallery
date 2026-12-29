// Local Omarchy layer: counts visible items inside each TileContextMenu submenu so 0-item submenus hide themselves
// and 1-item submenus auto-promote to direct 1-click top-level items.
import { canMoveFrom, moveTargets } from '#lib/gallery/moves/move-gates.ts';
import { authManager } from '#lib/managers/auth-manager.svelte.ts';
import type { TimelineAsset } from '#lib/managers/timeline-manager/types.ts';
import { isEnabled } from '#lib/utils.ts';
import type { ActionItem } from '@immich/ui';
import type { ReadonlyURL } from '$app/state';

export const countEnabledActions = (...actions: (ActionItem | undefined)[]): number =>
  actions.filter((action) => !!action && !!action.icon && isEnabled(action)).length;

export const countMoveLibraryTargets = (
  url: ReadonlyURL,
  assets: TimelineAsset[],
  userAgent = typeof navigator === 'undefined' ? '' : navigator.userAgent,
): number => {
  const owner = authManager.authenticated && !authManager.isSharedLink ? authManager.user : undefined;
  return canMoveFrom(url, userAgent, owner, assets) ? moveTargets().length : 0;
};
