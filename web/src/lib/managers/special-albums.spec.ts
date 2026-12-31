import '#lib/gallery/__mocks__/sdk.mock.ts';
import { sdkMock } from '#lib/gallery/__mocks__/sdk.mock.ts';
import { villaFolders } from '#lib/managers/album-folders.svelte.ts';
import { eventManager } from '#lib/managers/event-manager.svelte.ts';
import {
  isAnyVillaAlbum,
  isVillaSubAlbum,
  offeredSpecialAlbums,
  planDone,
  planMove,
  qrManager,
  resolveSpecialAlbums,
  specialOwnerOf,
  todoManager,
  villaManager,
  villaTotalCount,
  type From,
} from '#lib/managers/special-albums.svelte.ts';
import { AssetVisibility, type SharedSpaceLinkedAlbumDto } from '@immich/sdk';

const auth = vi.hoisted(() => ({
  authManager: { authenticated: true, isSharedLink: false, user: { isAdmin: true, id: 'me' }, params: {} },
}));
vi.mock('#lib/managers/auth-manager.svelte.ts', () => auth);

// Local Omarchy layer: To do is everyone's; Villa and QR are the owner's own ("Hide Villa and QR, keep To do")
describe('special albums offered to the account signed in', () => {
  afterEach(() => {
    auth.authManager.user.isAdmin = true;
  });

  it('offers the owner all three', () => {
    expect(offeredSpecialAlbums()).toEqual([todoManager, villaManager, qrManager]);
  });

  it('offers a family account To do alone', () => {
    auth.authManager.user.isAdmin = false;

    expect(offeredSpecialAlbums()).toEqual([todoManager]);
    expect(villaManager.offered).toBe(false);
    expect(qrManager.offered).toBe(false);
  });

  it('never asks Gallery for Villa or QR on a family account, so an album of theirs by the name stays an album', async () => {
    auth.authManager.user.isAdmin = false;
    sdkMock.getAllAlbums.mockClear();

    await villaManager.lookUp();
    await qrManager.lookUp();

    expect(sdkMock.getAllAlbums).not.toHaveBeenCalled();
    expect(villaManager.albumId).toBeUndefined();
    expect(villaManager.isAlbum('villa-of-theirs')).toBe(false);
  });

  it("offers none of them in a vault's Gallery, To do included, and asks Gallery nothing about them", async () => {
    vi.stubEnv('VITE_KIOKU_EDITION', 'vault');
    sdkMock.getAllAlbums.mockClear();
    try {
      expect(offeredSpecialAlbums()).toEqual([]);
      await todoManager.lookUp();
      await expect(todoManager.move([{ id: 'photo', visibility: AssetVisibility.Timeline }])).resolves.toBeUndefined();
      expect(sdkMock.getAllAlbums).not.toHaveBeenCalled();
      expect(sdkMock.addAssetsToAlbum).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('moves nothing into Villa for a family account', async () => {
    auth.authManager.user.isAdmin = false;

    await expect(villaManager.move([{ id: 'photo', visibility: AssetVisibility.Timeline }])).resolves.toBeUndefined();
    expect(sdkMock.addAssetsToAlbum).not.toHaveBeenCalled();
  });
});

// Local Omarchy layer: a special album (To do, Villa) takes photos out of Photos, and taking them out of it puts each
// back where it came from, unless another special album still holds it
describe('special albums', () => {
  const visibility = new Map<string, string | undefined>([
    ['photos', AssetVisibility.Timeline],
    ['archived', AssetVisibility.Archive],
    ['locked', AssetVisibility.Locked],
  ]);

  it('archives what was in Photos and notes where each photo came from', () => {
    const { notes, archive } = planMove(['photos', 'archived'], visibility, new Set(['photos', 'archived']));
    expect(archive).toEqual(['photos']);
    expect(notes).toEqual([
      { id: 'photos', from: 'timeline' },
      { id: 'archived', from: 'archive' },
    ]);
  });

  it('keeps the note of a photo already in the album, and hides one that was unarchived meanwhile', () => {
    const { notes, archive } = planMove(['photos', 'archived'], visibility, new Set());
    expect(archive).toEqual(['photos']);
    expect(notes).toEqual([{ id: 'photos', from: 'timeline' }]);
  });

  it('notes Photos as the origin of a photo another special album took out of there', () => {
    const elsewhere = new Map<string, From | undefined>([['archived', 'timeline']]);
    const { notes, archive } = planMove(['archived'], visibility, new Set(['archived']), elsewhere);
    expect(archive).toEqual([]);
    expect(notes).toEqual([{ id: 'archived', from: 'timeline' }]);
  });

  it('never touches a photo in the Locked Folder', () => {
    expect(planMove(['locked'], visibility, new Set(['locked']))).toEqual({ notes: [], archive: [] });
  });

  const now = new Map<string, string | undefined>([
    ['photos', AssetVisibility.Archive],
    ['archived', AssetVisibility.Archive],
    ['locked', AssetVisibility.Locked],
    ['unnoted', AssetVisibility.Archive],
    ['unarchived', AssetVisibility.Timeline],
  ]);
  const notes = new Map<string, From | undefined>([
    ['photos', 'timeline'],
    ['archived', 'archive'],
    ['locked', 'timeline'],
    ['unnoted', undefined],
    ['unarchived', 'timeline'],
  ]);

  it('puts back in Photos only what came from there and is still archived', () => {
    expect(planDone([...now.keys()], now, notes)).toEqual(['photos']);
  });

  it('keeps a photo out of Photos while another special album holds it', () => {
    const elsewhere = new Map<string, From | undefined>([['photos', 'timeline']]);
    expect(planDone([...now.keys()], now, notes, elsewhere)).toEqual([]);
  });
});

// Local Omarchy layer: the user pages' layout and the sidebar both ask (an error page's sidebar has no user layout
// around it); each special album is looked up once a page load, whoever asks first
describe('resolveSpecialAlbums', () => {
  it('looks each offered special album up once, however many ask', async () => {
    sdkMock.getAllAlbums.mockReset();
    sdkMock.getAllAlbums.mockImplementation(({ name }: { name?: string } = {}) =>
      Promise.resolve([{ id: `${name}-album`, assetCount: 36 }] as never),
    );

    resolveSpecialAlbums();
    resolveSpecialAlbums();

    await vi.waitFor(() => expect(qrManager.albumId).toBe('QR-album'));
    expect(sdkMock.getAllAlbums).toHaveBeenCalledTimes(3);
    expect(todoManager.count).toBe(36);
    expect(villaManager.isAlbum('Villa-album')).toBe(true);
  });

  it('resets cached special album ids and counts on AuthLogout and ignores stale lookups', async () => {
    let resolveLookup!: (albums: never) => void;
    sdkMock.getAllAlbums.mockReset();
    sdkMock.getAllAlbums.mockReturnValueOnce(new Promise((resolve) => (resolveLookup = resolve)) as never);

    const pending = todoManager.lookUp();
    eventManager.emit('AuthLogout');

    expect(todoManager.albumId).toBeUndefined();
    expect(todoManager.count).toBeUndefined();
    expect(villaManager.albumId).toBeUndefined();
    expect(qrManager.albumId).toBeUndefined();

    resolveLookup([{ id: 'stale-todo', assetCount: 9 }] as never);
    await pending;

    expect(todoManager.albumId).toBeUndefined();
    expect(todoManager.count).toBeUndefined();
  });
});

describe('ownership enforcement in move() and done() (M4)', () => {
  beforeEach(() => {
    eventManager.emit('AuthLogout');
    vi.clearAllMocks();
    auth.authManager.authenticated = true;
    auth.authManager.user = { isAdmin: true, id: 'me' };
  });

  it('refuses to move someone else’s photo even when visibility is already present', async () => {
    await expect(
      todoManager.move([{ id: 'foreign', visibility: AssetVisibility.Timeline, ownerId: 'partner' }], { quiet: true }),
    ).resolves.toBeUndefined();

    expect(sdkMock.getAssetInfo).not.toHaveBeenCalled();
    expect(sdkMock.addAssetsToAlbum).not.toHaveBeenCalled();
    expect(sdkMock.updateAssets).not.toHaveBeenCalled();
  });

  it('verifies ownership via getAssetInfo when visibility is present without ownerId', async () => {
    sdkMock.getAssetInfo.mockResolvedValue({
      id: 'foreign',
      ownerId: 'partner',
      visibility: AssetVisibility.Timeline,
    } as never);

    await expect(
      todoManager.move([{ id: 'foreign', visibility: AssetVisibility.Timeline }], { quiet: true }),
    ).resolves.toBeUndefined();

    expect(sdkMock.getAssetInfo).toHaveBeenCalledWith({ id: 'foreign' });
    expect(sdkMock.addAssetsToAlbum).not.toHaveBeenCalled();
  });

  it('refuses to mutate someone else’s photo in done() and respects offered()', async () => {
    await expect(
      todoManager.done([{ id: 'foreign', visibility: AssetVisibility.Archive, ownerId: 'partner' }]),
    ).resolves.toBeUndefined();

    expect(sdkMock.removeAssetFromAlbum).not.toHaveBeenCalled();
    expect(sdkMock.untagAssets).not.toHaveBeenCalled();
    expect(sdkMock.updateAssets).not.toHaveBeenCalled();

    auth.authManager.user = { isAdmin: false, id: 'family' };
    await expect(
      villaManager.done([{ id: 'mine', visibility: AssetVisibility.Archive, ownerId: 'family' }]),
    ).resolves.toBeUndefined();
    expect(sdkMock.getAllAlbums).not.toHaveBeenCalled();
    expect(sdkMock.removeAssetFromAlbum).not.toHaveBeenCalled();
  });
});

describe('Villa sub-albums: move, fileBetween, and multi-album done()', () => {
  beforeEach(() => {
    eventManager.emit('AuthLogout');
    vi.clearAllMocks();
    auth.authManager.authenticated = true;
    auth.authManager.user = { isAdmin: true, id: 'me' };
    villaManager.albumId = 'villa-root';
    villaManager.count = 10;
    villaFolders.spaceId = 'villa-space';
    villaFolders.linked = [
      { id: 'sub-construction', albumName: 'Construction', folderId: null, assetCount: 4 } as SharedSpaceLinkedAlbumDto,
      { id: 'sub-design', albumName: 'Design', folderId: null, assetCount: 3 } as SharedSpaceLinkedAlbumDto,
    ];
    sdkMock.upsertTags.mockResolvedValue([{ id: 'tag-villa', name: 'Villa' }] as never);
    sdkMock.tagAssets.mockImplementation(
      ({ bulkIdsDto }) => Promise.resolve(bulkIdsDto.ids.map((id: string) => ({ id, success: true }))) as never,
    );
    sdkMock.untagAssets.mockImplementation(
      ({ bulkIdsDto }) => Promise.resolve(bulkIdsDto.ids.map((id: string) => ({ id, success: true }))) as never,
    );
    sdkMock.addAssetsToAlbum.mockImplementation(
      ({ bulkIdsDto }) => Promise.resolve(bulkIdsDto.ids.map((id: string) => ({ id, success: true }))) as never,
    );
    sdkMock.removeAssetFromAlbum.mockImplementation(
      ({ bulkIdsDto }) => Promise.resolve(bulkIdsDto.ids.map((id: string) => ({ id, success: true }))) as never,
    );
    sdkMock.getAssetMetadata.mockResolvedValue([{ key: 'omarchy-villa', value: { from: 'timeline' } }] as never);
    sdkMock.updateAssets.mockResolvedValue(undefined as never);
    sdkMock.updateBulkAssetMetadata.mockResolvedValue(undefined as never);
    sdkMock.deleteBulkAssetMetadata.mockResolvedValue(undefined as never);
    sdkMock.getSharedSpaceAlbumFolders.mockResolvedValue([] as never);
    sdkMock.getSharedSpaceAlbums.mockResolvedValue(villaFolders.linked as never);
  });

  it('identifies Villa sub-albums and computes combined total count', () => {
    expect(isVillaSubAlbum('sub-construction')).toBe(true);
    expect(isVillaSubAlbum('villa-root')).toBe(false);
    expect(isAnyVillaAlbum('villa-root')).toBe(true);
    expect(isAnyVillaAlbum('sub-construction')).toBe(true);
    expect(specialOwnerOf('sub-construction')).toBe(villaManager);
    expect(villaTotalCount()).toBe(17);
  });

  it('archives and tags photos when moving straight into a Villa sub-album', async () => {
    const moved = await villaManager.move([{ id: 'p1', visibility: AssetVisibility.Timeline, ownerId: 'me' }], {
      targetAlbumId: 'sub-construction',
      targetAlbumName: 'Construction',
    });

    expect(moved?.albumId).toBe('sub-construction');
    expect(sdkMock.addAssetsToAlbum).toHaveBeenCalledWith({
      id: 'sub-construction',
      bulkIdsDto: { ids: ['p1'] },
    });
    expect(sdkMock.updateAssets).toHaveBeenCalledWith({
      assetBulkUpdateDto: { ids: ['p1'], visibility: AssetVisibility.Archive },
    });
    expect(villaManager.count).toBe(10);
  });

  it('files photos from root Villa to Construction without flashing back to Photos', async () => {
    const filed = await villaManager.fileBetween('villa-root', 'sub-construction', 'Construction', [
      { id: 'p1', visibility: AssetVisibility.Archive, ownerId: 'me' },
    ]);

    expect(filed).toEqual({ added: ['p1'], removed: ['p1'], count: 1 });
    expect(sdkMock.addAssetsToAlbum).toHaveBeenCalledWith({ id: 'sub-construction', bulkIdsDto: { ids: ['p1'] } });
    expect(sdkMock.removeAssetFromAlbum).toHaveBeenCalledWith({ id: 'villa-root', bulkIdsDto: { ids: ['p1'] } });
    expect(sdkMock.updateAssets).not.toHaveBeenCalled();
    expect(villaManager.count).toBe(9);
  });

  it('keeps a photo archived and tagged Villa in done() while another Villa album still holds it', async () => {
    sdkMock.getAllAlbums.mockResolvedValue([{ id: 'sub-construction' }, { id: 'sub-design' }] as never);

    const result = await villaManager.done([{ id: 'p1', visibility: AssetVisibility.Archive, ownerId: 'me' }], {
      fromAlbumId: 'sub-construction',
    });

    expect(result).toEqual({ back: [], removed: ['p1'] });
    expect(sdkMock.removeAssetFromAlbum).toHaveBeenCalledWith({
      id: 'sub-construction',
      bulkIdsDto: { ids: ['p1'] },
    });
    expect(sdkMock.untagAssets).not.toHaveBeenCalled();
    expect(sdkMock.updateAssets).not.toHaveBeenCalled();
  });

  it('returns a photo to Photos in done() once removed from the last Villa album holding it', async () => {
    sdkMock.getAllAlbums.mockResolvedValue([{ id: 'sub-construction' }] as never);

    const result = await villaManager.done([{ id: 'p1', visibility: AssetVisibility.Archive, ownerId: 'me' }], {
      fromAlbumId: 'sub-construction',
    });

    expect(result).toEqual({ back: ['p1'], removed: ['p1'] });
    expect(sdkMock.untagAssets).toHaveBeenCalledWith({ id: 'tag-villa', bulkIdsDto: { ids: ['p1'] } });
    expect(sdkMock.updateAssets).toHaveBeenCalledWith({
      assetBulkUpdateDto: { ids: ['p1'], visibility: AssetVisibility.Timeline },
    });
  });
});
