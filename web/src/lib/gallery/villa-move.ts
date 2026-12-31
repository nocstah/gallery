// Local Omarchy layer: fast filing of photos into Villa sub-albums (drag onto cards, right-click menu, Shift+V
// quick-mover modal, and fullscreen viewer). Moving within Villa uses villaManager.fileBetween so photos never flash
// back into Photos; filing from Photos or another view uses villaManager.move (archives, tags Villa, notes origin).
import { villaFolders } from '#lib/managers/album-folders.svelte.ts';
import { authManager } from '#lib/managers/auth-manager.svelte.ts';
import {
  isAnyVillaAlbum,
  isVillaSubAlbum,
  villaManager,
  type SpecialAsset,
} from '#lib/managers/special-albums.svelte.ts';
import { getFolderPath } from '#lib/utils/space-album-folders.ts';
import { modalManager } from '@immich/ui';
import { t } from 'svelte-i18n';
import { get } from 'svelte/store';
import VillaMoveModal from './VillaMoveModal.svelte';

const KEY_PREFIX = 'kioku.lastVillaTarget.v1';

const storageKey = () =>
  authManager.authenticated && !authManager.isSharedLink ? `${KEY_PREFIX}.${authManager.user.id}` : undefined;

export const rememberVillaTarget = (albumId: string) => {
  const key = storageKey();
  if (!key) {
    return;
  }
  try {
    localStorage.setItem(key, albumId);
  } catch {
    // storage blocked: picker keeps alphabetical order
  }
};

export const lastVillaTargetId = (): string | undefined => {
  const key = storageKey();
  if (!key) {
    return undefined;
  }
  try {
    return localStorage.getItem(key) ?? undefined;
  } catch {
    return undefined;
  }
};

export interface VillaMoveTarget {
  id: string;
  name: string;
  folderId: string | null;
  folderPath: string;
  thumbnailAssetId: string | null;
  assetCount: number;
  isRoot?: boolean;
}

export interface VillaMoveResult {
  albumId: string;
  albumName: string;
  archived: string[];
  removed: string[];
}

const byName = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });

/** Human-readable breadcrumb path of a folder inside Villa (e.g. "Construction › Electrical"), or "" at root. */
export const villaFolderPathLabel = (folderId: string | null | undefined): string => {
  if (!folderId) {
    return '';
  }
  const path = getFolderPath(villaFolders.folders, folderId);
  return path.map(({ name }) => name).join(' › ');
};

/** Set of folderId and all its descendant folder IDs inside Villa. */
export const villaFolderSubtree = (folderId: string): Set<string> => {
  const ids = new Set<string>([folderId]);
  let growing = true;
  while (growing) {
    growing = false;
    for (const folder of villaFolders.folders) {
      if (!folder.parentId || !ids.has(folder.parentId) || ids.has(folder.id)) {
        continue;
      }
      ids.add(folder.id);
      growing = true;
    }
  }
  return ids;
};

/**
Builds the ordered list of Villa destinations for the quick-mover modal and right-click menu.
Last-used target leads (for Shift+V → Enter); inside a Villa sub-album, Villa root is also offered.
*/
export const villaMoveTargets = (
  options: { excludeAlbumId?: string | null; folderId?: string | null } = {},
): VillaMoveTarget[] => {
  const { excludeAlbumId = null, folderId = null } = options;
  const subtree = folderId ? villaFolderSubtree(folderId) : undefined;
  const targets: VillaMoveTarget[] = [];

  for (const sub of villaFolders.linked) {
    if (villaManager.isAlbum(sub.id) || sub.id === excludeAlbumId) {
      continue;
    }
    const placedFolderId = villaFolders.folderOf(sub.id);
    if (subtree && (!placedFolderId || !subtree.has(placedFolderId))) {
      continue;
    }
    targets.push({
      id: sub.id,
      name: sub.albumName,
      folderId: placedFolderId,
      folderPath: villaFolderPathLabel(placedFolderId),
      thumbnailAssetId: sub.albumThumbnailAssetId ?? null,
      assetCount: sub.assetCount,
    });
  }

  targets.sort((a, b) => byName(a.name, b.name));

  // When inside a Villa sub-album and not scoped to a subfolder, offer Villa root so photos can move back up
  if (!folderId && isVillaSubAlbum(excludeAlbumId) && villaManager.albumId) {
    targets.push({
      id: villaManager.albumId,
      name: get(t)(villaManager.words.label),
      folderId: null,
      folderPath: '',
      thumbnailAssetId: null,
      assetCount: villaManager.count ?? 0,
      isRoot: true,
    });
  }

  const lastId = lastVillaTargetId();
  if (lastId) {
    const index = targets.findIndex((item) => item.id === lastId);
    if (index > 0) {
      const [recent] = targets.splice(index, 1);
      targets.unshift(recent);
    }
  }

  return targets;
};

/**
Moves or files photos into a Villa destination (root or sub-album), remembering the destination for next time.
- From another Villa album: atomic `fileBetween` (keeps photos archived & tagged Villa, removes from source album).
- From Photos or any non-Villa view: `villaManager.move` (archives, tags Villa, records origin).
*/
export const moveAssetsToVillaTarget = async (
  assets: SpecialAsset[],
  target: { id: string; name: string },
  fromAlbumId?: string | null,
): Promise<VillaMoveResult | undefined> => {
  if (!villaManager.offered || assets.length === 0) {
    return undefined;
  }
  if (fromAlbumId && isAnyVillaAlbum(fromAlbumId) && fromAlbumId !== target.id) {
    const filed = await villaManager.fileBetween(fromAlbumId, target.id, target.name, assets);
    if (!filed) {
      return undefined;
    }
    rememberVillaTarget(target.id);
    return { albumId: target.id, albumName: target.name, archived: [], removed: filed.removed };
  }
  const isRoot = villaManager.isAlbum(target.id);
  const moved = await villaManager.move(
    assets,
    isRoot ? undefined : { targetAlbumId: target.id, targetAlbumName: target.name },
  );
  if (!moved) {
    return undefined;
  }
  rememberVillaTarget(target.id);
  return { albumId: target.id, albumName: target.name, archived: moved.archived, removed: [] };
};

/** Opens the keyboard-first Villa sub-album quick-mover modal and returns what was moved, if anything. */
export const openVillaMoveModal = async (
  assets: SpecialAsset[],
  options: { fromAlbumId?: string | null; initialFolderId?: string | null } = {},
): Promise<VillaMoveResult | undefined> => {
  if (!villaManager.offered || assets.length === 0) {
    return undefined;
  }
  await Promise.all([villaFolders.ready(), villaManager.ready()]);
  return (await modalManager.show(VillaMoveModal, {
    assets,
    fromAlbumId: options.fromAlbumId ?? null,
    initialFolderId: options.initialFolderId ?? null,
  })) as VillaMoveResult | undefined;
};
