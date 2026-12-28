// Local Omarchy layer: Merge into… (the owner: "add the merge into option"). Gallery has no album merge, so one album's
// photos join another and then the album is deleted; its photos stay in Photos. It is deleted only once every one of
// them is in the other album. Gallery cannot bring a deleted album back, so the Undo makes it again as it was: name,
// description, date, cover, order, photos and its place on the Albums page (folder, hidden from my timeline), as a new
// album under a new link, and takes out of the other album the photos the merge put there. A link or people it was
// shared with cannot come back; the confirmation says so.
import { albumPins } from '#lib/gallery/album-pins.svelte.ts';
import { albumFolders } from '#lib/managers/album-folders.svelte.ts';
import { authManager } from '#lib/managers/auth-manager.svelte.ts';
import { eventManager } from '#lib/managers/event-manager.svelte.ts';
import { specialAlbumOf } from '#lib/managers/special-albums.svelte.ts';
import { undoManager } from '#lib/managers/undo-manager.svelte.ts';
import AlbumPickerModal from '#lib/modals/AlbumPickerModal.svelte';
import { Route } from '#lib/route.ts';
import { isAlbumEditor } from '#lib/utils/album-utils.ts';
import { handleError } from '#lib/utils/handle-error.ts';
import { getFormatter } from '#lib/utils/i18n.ts';
import { toastUndoable } from '#lib/utils/undoable.ts';
import {
  BulkIdErrorReason,
  addAssetsToAlbum,
  createAlbum,
  deleteAlbum,
  getAlbumInfo,
  getTimeBucket,
  getTimeBuckets,
  removeAssetFromAlbum,
  updateAlbumInfo,
  type AlbumResponseDto,
  type BulkIdResponseDto,
} from '@immich/sdk';
import { modalManager, toastManager } from '@immich/ui';
import { goto } from '$app/navigation';
import { page } from '$app/state';

/**
Every photo of an album, month by month as its page loads them (Immich v4's `GET /albums/:id` no longer returns an
`assets` array or `withoutAssets` option). Deduplicates IDs and fails closed if any bucket returns fewer items than
reported.
*/
export const albumAssetIds = async (albumId: string) => {
  const seen = new Set<string>();
  const buckets = await getTimeBuckets({ ...authManager.params, albumId });
  for (const { timeBucket, count } of buckets) {
    const bucket = await getTimeBucket({ ...authManager.params, albumId, timeBucket });
    if (bucket.id.length < count) {
      throw new Error(`Incomplete album bucket ${timeBucket}: expected ${count}, received ${bucket.id.length}`);
    }
    for (const id of bucket.id) {
      seen.add(id);
    }
  }
  return [...seen];
};

const succeeded = (results: BulkIdResponseDto[]) => results.filter(({ success }) => success).map(({ id }) => id);

/** Merges `source` into `target`, with an Undo; resolves with whether it did. */
export const mergeAlbum = async (source: AlbumResponseDto, target: AlbumResponseDto) => {
  const $t = await getFormatter();
  const values = { source: source.albumName, target: target.albumName };
  try {
    await albumFolders.ready();
    const place = albumFolders.placeOf(source.id);
    try {
      await albumPins.load(source.id);
    } catch {
      // keep locally known pins if loading fails
    }
    const pinnedInSource = albumPins.idsFor(source.id);

    const ids = await albumAssetIds(source.id);
    // Verify completeness against fresh server metadata before mutating target or deleting source.
    const fresh = await getAlbumInfo({ ...authManager.params, id: source.id });
    if (!fresh || ids.length < fresh.assetCount) {
      toastManager.warning($t('album_merge_failed', { values }));
      return false;
    }

    const results =
      ids.length > 0 ? await addAssetsToAlbum({ ...authManager.params, id: target.id, bulkIdsDto: { ids } }) : [];
    const added = succeeded(results);
    // a photo the other album already holds is safe there; any other refusal keeps the album as it is
    if (results.some(({ success, error }) => !success && error !== BulkIdErrorReason.Duplicate)) {
      if (added.length > 0) {
        await removeAssetFromAlbum({ id: target.id, bulkIdsDto: { ids: added } });
      }
      toastManager.warning($t('album_merge_failed', { values }));
      return false;
    }

    // Delete source BEFORE navigating so a failed delete rolls back newly added assets without navigating away.
    try {
      await deleteAlbum({ id: source.id });
    } catch (error) {
      if (added.length > 0) {
        try {
          await removeAssetFromAlbum({ id: target.id, bulkIdsDto: { ids: added } });
        } catch {
          // surface the original delete failure
        }
      }
      throw error;
    }

    if (pinnedInSource.length > 0) {
      try {
        await albumPins.unpin(source.id, pinnedInSource, { notify: false });
      } catch {
        // ensure local state forgets the deleted album's pins even if metadata cleanup fails
      }
      albumPins.forgetAssets(source.id, pinnedInSource);
    }

    // Navigate from the deleted album's page to target BEFORE emitting AlbumDelete, so the source page's
    // onAlbumDelete handler does not redirect back to /albums.
    if (page.url.pathname.startsWith(Route.viewAlbum({ id: source.id }))) {
      await goto(Route.viewAlbum({ id: target.id }));
    }
    eventManager.emit('AlbumDelete', source);
    if (added.length > 0) {
      eventManager.emit('AlbumAddAssets', { assetIds: added, albumIds: [target.id] });
    }

    const label = $t('album_merged', { values });
    let undone = false;
    let recreated: AlbumResponseDto | undefined;
    let metadataApplied = false;
    let refiled = false;
    let pinsRestored = false;
    let removedFromTarget = false;

    const entry = undoManager.record(
      label,
      async () => {
        if (undone) {
          return;
        }
        recreated ??= await createAlbum({
          createAlbumDto: { albumName: fresh.albumName, description: fresh.description, assetIds: ids },
        });
        if (!metadataApplied) {
          const cover = fresh.albumThumbnailAssetId;
          await updateAlbumInfo({
            id: recreated.id,
            updateAlbumDto: {
              createdAt: fresh.createdAt,
              isActivityEnabled: fresh.isActivityEnabled,
              order: fresh.order,
              ...(cover && ids.includes(cover) && { albumThumbnailAssetId: cover }),
            },
          });
          metadataApplied = true;
        }
        if (place && !refiled) {
          await albumFolders.refile(recreated.id, place);
          refiled = true;
        }
        if (pinnedInSource.length > 0 && !pinsRestored) {
          try {
            await albumPins.pin(recreated.id, pinnedInSource, { notify: false });
          } catch {
            // do not fail the album restore if optional pin restoration fails
          }
          pinsRestored = true;
        }
        if (added.length > 0 && !removedFromTarget) {
          await removeAssetFromAlbum({ id: target.id, bulkIdsDto: { ids: added } });
          eventManager.emit('AlbumRemoveAssets', { assetIds: added, albumIds: [target.id] });
          removedFromTarget = true;
        }
        undone = true;
        // only once it sits in its folder: the Albums page files a new album into the folder that is open
        eventManager.emit('AlbumCreate', recreated);
        return $t('album_merge_undone', { values });
      },
      $t('errors.failed_to_create_album'),
    );
    toastUndoable(label, entry);
    return true;
  } catch (error) {
    handleError(error, $t('album_merge_failed', { values }));
    return false;
  }
};

/**
Merge into…: the album to merge into (never the album itself, To do, Villa, QR, or one I can't add to), then the
merge once confirmed. Resolves with whether it merged.
*/
export const pickAndMerge = async (source: AlbumResponseDto) => {
  const $t = await getFormatter();
  const me = authManager.user.id;
  // typed here: outside a .svelte file the modal's own result type does not reach tsc
  const picked = (await modalManager.show(AlbumPickerModal, {
    title: $t('album_merge_into'),
    exclude: (album: AlbumResponseDto) =>
      album.id === source.id || !!specialAlbumOf(album.id) || !isAlbumEditor(album, me),
  })) as AlbumResponseDto[] | undefined;
  const target = picked?.[0];
  if (!target) {
    return false;
  }

  const prompt = $t('album_merge_confirm', {
    values: { source: source.albumName, target: target.albumName, count: source.assetCount },
  });
  const confirmed = await modalManager.showDialog({
    title: $t('album_merge_into'),
    prompt: source.shared || source.hasSharedLink ? `${prompt} ${$t('album_merge_shared')}` : prompt,
    confirmText: $t('merge'),
  });
  return confirmed ? mergeAlbum(source, target) : false;
};
