import { AssetVisibility, type AssetResponseDto } from '@immich/sdk';
import { gatherCompanions, measureMove } from './move-set';

const { getAssetInfo, getStack, updateAssets } = vi.hoisted(() => ({
  getAssetInfo: vi.fn(),
  getStack: vi.fn(),
  updateAssets: vi.fn(),
}));
vi.mock('@immich/sdk', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@immich/sdk')>()),
  getAssetInfo,
  getStack,
  updateAssets,
}));

type Fields = Partial<Omit<AssetResponseDto, 'exifInfo'>> & { size?: number };
const asset = ({ size = 0, ...fields }: Fields & { id: string }) =>
  ({
    visibility: AssetVisibility.Timeline,
    isTrashed: false,
    isOffline: false,
    livePhotoVideoId: null,
    stack: null,
    exifInfo: { fileSizeInByte: size },
    ...fields,
  }) as unknown as AssetResponseDto;

const library = new Map<string, AssetResponseDto>();
const add = (fields: Fields & { id: string }) => library.set(fields.id, asset(fields));

beforeEach(() => {
  vi.clearAllMocks();
  library.clear();
  getAssetInfo.mockImplementation(({ id }: { id: string }) =>
    library.has(id) ? Promise.resolve(library.get(id)) : Promise.reject(new Error('not found')),
  );
  getStack.mockImplementation(({ id }: { id: string }) =>
    Promise.resolve({
      id,
      assets: [...library.values()].filter((item) => (item as unknown as { stackOf?: string }).stackOf === id),
    }),
  );
});

describe('gatherCompanions', () => {
  it('takes the stack mates it is told to and every Live Photo video, and changes nothing', async () => {
    add({ id: 'still', livePhotoVideoId: 'still-video', size: 10 });
    add({ id: 'cover', stack: { id: 'stack-one', primaryAssetId: 'cover', assetCount: 3 }, size: 20 });
    for (const [id, visibility, isTrashed] of [
      ['mate', AssetVisibility.Timeline, false],
      ['archived-mate', AssetVisibility.Archive, false],
      ['trashed-mate', AssetVisibility.Timeline, true],
    ] as const) {
      library.set(id, { ...asset({ id, visibility, isTrashed }), stackOf: 'stack-one' } as unknown as AssetResponseDto);
    }
    library.set('cover', { ...library.get('cover')!, stackOf: 'stack-one' } as unknown as AssetResponseDto);
    const { photos, videos, infos } = await gatherCompanions(
      ['still', 'cover', 'gone'],
      (mate) => mate.visibility === AssetVisibility.Timeline,
    );
    expect(photos).toEqual(['still', 'cover', 'gone', 'mate']);
    expect(videos).toEqual(['still-video']);
    expect([...infos.keys()].sort()).toEqual(['cover', 'mate', 'still']);
    expect(updateAssets).not.toHaveBeenCalled();
  });
});

describe('measureMove', () => {
  it('counts what goes, its Live Photo videos’ bytes included, and leaves offline photos out', async () => {
    add({ id: 'still', livePhotoVideoId: 'still-video', size: 1000 });
    add({ id: 'still-video', visibility: AssetVisibility.Hidden, size: 3000 });
    add({ id: 'private', visibility: AssetVisibility.Locked, size: 500 });
    add({ id: 'offline', isOffline: true, size: 7000 });
    const read: number[] = [];
    const measure = await measureMove(['still', 'private', 'offline'], (count) => {
      read.push(count);
    });
    expect(measure).toEqual({ ids: ['still', 'private'], offline: 1, count: 2, locked: 1, bytes: 4500 });
    expect(read.at(-1)).toBe(3);
  });

  it('counts stack mates as photos that go, and never a photo it could not read as one', async () => {
    add({ id: 'cover', stack: { id: 'stack-one', primaryAssetId: 'cover', assetCount: 2 }, size: 1 });
    library.set('mate', { ...asset({ id: 'mate', size: 2 }), stackOf: 'stack-one' } as unknown as AssetResponseDto);
    const measure = await measureMove(['cover', 'missing']);
    // the one it could not read stays in the offer: the move says why it cannot go
    expect(measure).toMatchObject({ ids: ['cover', 'missing'], count: 2, bytes: 3, locked: 0 });
  });
});
