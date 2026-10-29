// Local Omarchy layer: moving a photo into or out of the Locked Folder takes everything that is the same picture
// with it: the rest of its stack (bursts, the edit beside the original) and each Live Photo's video half. Gallery
// moves only the ids it is given, which left copies in the timeline and the video halves outside the PIN.
import { AssetVisibility, updateAssets } from '@immich/sdk';
import { gatherCompanions } from '$lib/gallery/moves/move-set';

/**
 * Locks (or unlocks) `ids` together with their stack mates and Live Photo videos. Returns every photo that moved
 * (the given ids and their stack mates), for the page to take out of view; the video halves never show anyway.
 * Unlocking returns the video halves to hidden, where Gallery keeps them, not to the timeline.
 */
export const setLockedWithCompanions = async (ids: string[], unlock: boolean): Promise<string[]> => {
  const seen = new Set([AssetVisibility.Timeline, AssetVisibility.Archive]);
  // only mates on the side being left: in the timeline or archive when locking, in the folder when unlocking
  const { photos: moved, videos } = await gatherCompanions(ids, (mate) =>
    unlock ? mate.visibility === AssetVisibility.Locked : seen.has(mate.visibility),
  );
  await updateAssets({
    assetBulkUpdateDto: { ids: moved, visibility: unlock ? AssetVisibility.Timeline : AssetVisibility.Locked },
  });
  if (videos.length > 0) {
    await updateAssets({
      assetBulkUpdateDto: { ids: videos, visibility: unlock ? AssetVisibility.Hidden : AssetVisibility.Locked },
    });
  }
  return moved;
};
