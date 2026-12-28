// Local Omarchy layer: moving a photo into or out of the Locked Folder takes everything that is the same picture
// with it: the rest of its stack (bursts, the edit beside the original) and each Live Photo's video half. Gallery
// moves only the ids it is given, which left copies in the timeline and the video halves outside the PIN.
import { AssetVisibility, getAssetInfo, getStack, updateAssets, type AssetResponseDto } from '@immich/sdk';

// eight requests at a time
const BATCH = 8;

type CompanionStack = {
  id: string;
  primaryAssetId?: string;
  assets?: readonly AssetResponseDto[];
};

export type CompanionSeed = {
  id: string;
  livePhotoVideoId?: string | null;
  visibility?: AssetVisibility;
  isTrashed?: boolean;
  stack?: CompanionStack | null;
};

const inBatches = async <T, R>(items: T[], run: (item: T) => Promise<R>): Promise<R[]> => {
  const out: R[] = [];
  for (let index = 0; index < items.length; index += BATCH) {
    out.push(...(await Promise.all(items.slice(index, index + BATCH).map((item) => run(item)))));
  }
  return out;
};

/**
Locks (or unlocks) `ids` together with their stack mates and Live Photo videos. Returns every photo that moved
(the given ids and their stack mates), for the page to take out of view; the video halves never show anyway.
Unlocking returns the video halves to hidden, where Gallery keeps them, not to the timeline.

Fails closed on any companion lookup error so a transient failure never locks or unlocks only a partial subset.
*/
export const setLockedWithCompanions = async (
  ids: string[],
  unlock: boolean,
  known?: readonly CompanionSeed[],
): Promise<string[]> => {
  const uniqueIds = [...new Set(ids)];
  if (uniqueIds.length === 0) {
    return [];
  }

  const seen = new Set([AssetVisibility.Timeline, AssetVisibility.Archive]);
  const photos = new Set(uniqueIds);
  const videos = new Set<string>();
  const stacks = new Set<string>();
  const candidatePrimaries = new Set<string>();
  const inspected = new Set<string>();

  const addVideo = (asset: { livePhotoVideoId?: string | null }) => {
    if (asset.livePhotoVideoId) {
      videos.add(asset.livePhotoVideoId);
    }
  };

  const includeMate = (mate: AssetResponseDto) => {
    inspected.add(mate.id);
    // only mates on the side being left: in the timeline or archive when locking, in the folder when unlocking
    const onSide = unlock ? mate.visibility === AssetVisibility.Locked : seen.has(mate.visibility);
    if (mate.isTrashed || !onSide) {
      return;
    }
    photos.add(mate.id);
    addVideo(mate);
  };

  const inspectStackHint = (stack: CompanionStack | null | undefined) => {
    if (!stack) {
      return;
    }
    stacks.add(stack.id);
    if (stack.primaryAssetId) {
      candidatePrimaries.add(stack.primaryAssetId);
    }
    if (stack.assets) {
      for (const mate of stack.assets) {
        includeMate(mate);
      }
    }
  };

  if (known) {
    for (const seed of known) {
      if (!photos.has(seed.id)) {
        continue;
      }
      addVideo(seed);
      inspectStackHint(seed.stack);
    }
  }

  const infos = await inBatches(uniqueIds, async (id) => {
    const info = await getAssetInfo({ id });
    if (!info) {
      throw new Error(`Unable to inspect asset ${id} before changing lock visibility`);
    }
    return info;
  });
  for (const info of infos) {
    inspected.add(info.id);
    addVideo(info);
    inspectStackHint(info.stack as CompanionStack | null | undefined);
  }

  const stackInfos = await inBatches([...stacks], async (id) => {
    const stack = await getStack({ id });
    if (!stack) {
      throw new Error(`Unable to inspect stack ${id} before changing lock visibility`);
    }
    return stack;
  });
  for (const stack of stackInfos) {
    if (stack.primaryAssetId) {
      candidatePrimaries.add(stack.primaryAssetId);
    }
    for (const mate of stack.assets ?? []) {
      includeMate(mate);
    }
  }

  // `getStack` only returns Timeline-visibility stack members on Gallery v6.0.1; if a stack's primary asset was
  // omitted (e.g. archived or locked), inspect it directly so we don't leave it behind.
  const missingPrimaries = [...candidatePrimaries].filter((id) => !inspected.has(id) && !photos.has(id));
  if (missingPrimaries.length > 0) {
    const primaryInfos = await inBatches(missingPrimaries, async (id) => {
      const info = await getAssetInfo({ id });
      if (!info) {
        throw new Error(`Unable to inspect stack primary asset ${id} before changing lock visibility`);
      }
      return info;
    });
    for (const primary of primaryInfos) {
      includeMate(primary);
    }
  }

  for (const id of photos) {
    videos.delete(id);
  }

  const moved = [...photos];
  const videoIds = [...videos];

  if (!unlock) {
    const allToLock = videoIds.length > 0 ? [...moved, ...videoIds] : moved;
    await updateAssets({
      assetBulkUpdateDto: { ids: allToLock, visibility: AssetVisibility.Locked },
    });
    return moved;
  }

  await updateAssets({
    assetBulkUpdateDto: { ids: moved, visibility: AssetVisibility.Timeline },
  });
  if (videoIds.length > 0) {
    await updateAssets({
      assetBulkUpdateDto: { ids: videoIds, visibility: AssetVisibility.Hidden },
    });
  }
  return moved;
};
