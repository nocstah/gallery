// Local Omarchy layer: what a move takes out of Kioku, whatever it goes into (today a photo vault, gallery/vaults/move;
// a library's own move could share it). A photo goes with everything that is the same picture: the rest of its stack
// and each Live Photo's video half. Read only: nothing here changes Kioku, and it only counts, so a photo it cannot read is
// passed over. The Locked Folder's own move in and out (utils/locked-companions) gathers for itself and stops instead.
import { getAssetInfo, getStack, type AssetResponseDto } from '@immich/sdk';

/** run(item) for each item, `size` at a time. */
export const inBatches = async <T, R>(items: T[], size: number, run: (item: T) => Promise<R>): Promise<R[]> => {
  const out: R[] = [];
  for (let index = 0; index < items.length; index += size) {
    out.push(...(await Promise.all(items.slice(index, index + size).map((item) => run(item)))));
  }
  return out;
};

export type Companions = {
  /** the given photos, then the stack mates taken with them */
  photos: string[];
  /** every Live Photo video of those photos */
  videos: string[];
  /** what Kioku showed of each photo read: the given ones (unless gone) and the mates */
  infos: Map<string, AssetResponseDto>;
};

/**
The photos `ids` with the stack mates `takeMate` accepts and their Live Photo videos, read 8 at a time. Kioku's API
shows a stack's timeline and archived members only, so this never finds a Locked mate; a move into a vault looks those
up on its own side. `onRead` hears how many photos have been read so far.
*/
export const gatherCompanions = async (
  ids: string[],
  takeMate: (mate: AssetResponseDto) => boolean,
  onRead?: (read: number) => void,
): Promise<Companions> => {
  const photos = new Set(ids);
  const videos = new Set<string>();
  const stacks = new Set<string>();
  const infos = new Map<string, AssetResponseDto>();
  const addVideo = (asset: AssetResponseDto) => asset.livePhotoVideoId && videos.add(asset.livePhotoVideoId);

  let read = 0;
  const found = await inBatches(ids, 8, async (id) => {
    const info = await getAssetInfo({ id }).catch(() => undefined);
    onRead?.(++read);
    return info;
  });
  for (const info of found) {
    if (!info) {
      continue;
    }
    infos.set(info.id, info);
    addVideo(info);
    if (info.stack) {
      stacks.add(info.stack.id);
    }
  }
  const stackInfos = await inBatches([...stacks], 8, (id) => getStack({ id }).catch(() => undefined));
  for (const stack of stackInfos) {
    for (const mate of stack?.assets ?? []) {
      if (photos.has(mate.id) || mate.isTrashed || !takeMate(mate)) {
        continue;
      }
      photos.add(mate.id);
      infos.set(mate.id, mate);
      addVideo(mate);
    }
  }
  return { photos: [...photos], videos: [...videos], infos };
};

/** A move's numbers, for its dialog: counts and bytes only, never a name. */
export type MoveMeasure = {
  /** the chosen photos that can go: the owner's own, not trashed, not offline */
  ids: string[];
  /** chosen photos left out, because Kioku cannot find their files */
  offline: number;
  /** photos and videos as the timeline shows them (Live Photo videos aside): the chosen ones and their stack mates */
  count: number;
  /** of them, how many are in the Locked Folder */
  locked: number;
  /** the size of every original going, Live Photo videos included, as far as Kioku has measured them */
  bytes: number;
};

/** What moving `ids` takes, read through the owner's own session: every stack mate the API shows, every video half. */
export const measureMove = async (ids: string[], onRead?: (read: number) => void): Promise<MoveMeasure> => {
  const { photos, videos, infos } = await gatherCompanions(ids, () => true, onRead);
  const offline = new Set(ids.filter((id) => infos.get(id)?.isOffline));
  // counted only as read; one that could not be read stays in the offer, for the move to say why it cannot go
  const going = photos.filter((id) => !offline.has(id) && infos.has(id));
  const videoInfos = await inBatches(
    videos.filter((id) => !infos.has(id)),
    8,
    (id) => getAssetInfo({ id }).catch(() => undefined),
  );
  for (const info of videoInfos) {
    if (info) {
      infos.set(info.id, info);
    }
  }
  const size = (id: string) => infos.get(id)?.exifInfo?.fileSizeInByte ?? 0;
  const goingVideos = videos.filter((id) => going.some((photo) => infos.get(photo)?.livePhotoVideoId === id));
  return {
    ids: ids.filter((id) => !offline.has(id)),
    offline: offline.size,
    count: going.length,
    locked: going.filter((id) => infos.get(id)?.visibility === 'locked').length,
    bytes: [...going, ...goingVideos].reduce((sum, id) => sum + size(id), 0),
  };
};
