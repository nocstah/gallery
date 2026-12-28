import { villaFolders } from '#lib/managers/album-folders.svelte.ts';
import { villaManager, type SpecialAsset } from '#lib/managers/special-albums.svelte.ts';
import type { SharedSpaceAlbumFolderDto, SharedSpaceLinkedAlbumDto } from '@immich/sdk';
import {
  lastVillaTargetId,
  moveAssetsToVillaTarget,
  rememberVillaTarget,
  villaFolderPathLabel,
  villaMoveTargets,
} from './villa-move';

const auth = vi.hoisted(() => ({
  authManager: { authenticated: true, isSharedLink: false, user: { id: 'me', isAdmin: true }, params: {} },
}));

vi.mock('#lib/managers/auth-manager.svelte.ts', () => auth);

const folder = (id: string, name: string, parentId: string | null = null) =>
  ({ id, name, parentId, spaceId: 'villa-space' }) as SharedSpaceAlbumFolderDto;

const linked = (id: string, albumName: string, folderId: string | null = null, assetCount = 3) =>
  ({ id, albumName, folderId, assetCount, albumThumbnailAssetId: null }) as SharedSpaceLinkedAlbumDto;

describe('villa-move helpers', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    villaManager.reset();
    villaManager.albumId = 'villa-root';
    villaManager.count = 439;
    villaFolders.reset();
    villaFolders.spaceId = 'villa-space';
    villaFolders.folders = [
      folder('f-const', 'Construction'),
      folder('f-elec', 'Electrical', 'f-const'),
      folder('f-docs', 'Documents'),
    ];
    villaFolders.linked = [
      linked('a-design', 'Design', null, 12),
      linked('a-wiring', 'Wiring', 'f-elec', 5),
      linked('a-roof', 'Roof', 'f-const', 8),
      linked('a-permits', 'Permits', 'f-docs', 2),
    ];
  });

  it('formats nested Villa folder breadcrumb paths', () => {
    expect(villaFolderPathLabel(null)).toBe('');
    expect(villaFolderPathLabel('f-const')).toBe('Construction');
    expect(villaFolderPathLabel('f-elec')).toBe('Construction › Electrical');
  });

  it('orders sub-albums alphabetically, promotes the last target first, and offers Villa root inside sub-albums', () => {
    const fromRoot = villaMoveTargets({ excludeAlbumId: 'villa-root' });
    expect(fromRoot.map((t) => t.name)).toEqual(['Design', 'Permits', 'Roof', 'Wiring']);
    expect(fromRoot.find((t) => t.id === 'a-wiring')?.folderPath).toBe('Construction › Electrical');

    rememberVillaTarget('a-wiring');
    expect(lastVillaTargetId()).toBe('a-wiring');

    const fromSub = villaMoveTargets({ excludeAlbumId: 'a-roof' });
    expect(fromSub[0].id).toBe('a-wiring');
    expect(fromSub.some((t) => t.id === 'a-roof')).toBe(false);
    expect(fromSub.some((t) => t.id === 'villa-root' && t.isRoot)).toBe(true);
  });

  it('scopes targets to a folder and its descendant folders when folderId is given', () => {
    const inConstruction = villaMoveTargets({ excludeAlbumId: 'villa-root', folderId: 'f-const' });
    expect(inConstruction.map((t) => t.id)).toEqual(['a-roof', 'a-wiring']);
  });

  it('uses fileBetween when moving within Villa and villaManager.move when filing from Photos', async () => {
    const fileBetween = vi
      .spyOn(villaManager, 'fileBetween')
      .mockResolvedValue({ added: ['p1'], removed: ['p1'], count: 1 });
    const move = vi
      .spyOn(villaManager, 'move')
      .mockResolvedValue({ albumId: 'a-design', added: ['p2'], archived: ['p2'], count: 1 });

    const p1 = { id: 'p1', ownerId: 'me' } as SpecialAsset;
    const within = await moveAssetsToVillaTarget([p1], { id: 'a-design', name: 'Design' }, 'villa-root');
    expect(fileBetween).toHaveBeenCalledWith('villa-root', 'a-design', 'Design', [p1]);
    expect(within).toEqual({ albumId: 'a-design', albumName: 'Design', archived: [], removed: ['p1'] });
    expect(lastVillaTargetId()).toBe('a-design');

    const p2 = { id: 'p2', ownerId: 'me' } as SpecialAsset;
    const fromPhotos = await moveAssetsToVillaTarget([p2], { id: 'a-design', name: 'Design' }, null);
    expect(move).toHaveBeenCalledWith([p2], { targetAlbumId: 'a-design', targetAlbumName: 'Design' });
    expect(fromPhotos).toEqual({ albumId: 'a-design', albumName: 'Design', archived: ['p2'], removed: [] });
  });
});
