/* eslint-disable unicorn/prefer-https -- Kioku's own page is http on this computer's own names, which this rule takes for
   a public host */
import type { AlbumResponseDto } from '@immich/sdk';
import { getMoveAlbumToVaultAction } from './album-action';

// Local Omarchy layer: Move album to a vault… is gated as Merge into… is (the owner's own album, never To do, Villa or
// QR) and where Move to a vault… is offered at all; it opens the dialog with the album's id and name only.

const mocks = vi.hoisted(() => ({
  authManager: { authenticated: true, isSharedLink: false, user: { id: 'owner-id', isAdmin: true } },
  openMoveToVault: vi.fn(),
  specialAlbumOf: vi.fn(),
}));
vi.mock('$lib/managers/auth-manager.svelte', () => ({ authManager: mocks.authManager }));
vi.mock('$lib/gallery/vaults/move/open', () => ({ openMoveToVault: mocks.openMoveToVault }));
vi.mock('$lib/managers/special-albums.svelte', () => ({ specialAlbumOf: mocks.specialAlbumOf }));

const $t = ((key: string) => key) as unknown as Parameters<typeof getMoveAlbumToVaultAction>[0];
const album = { id: 'album-id', albumName: 'Synthetic album', assetCount: 3 } as AlbumResponseDto;
const href = vi.hoisted(() => ({ value: 'http://kioku.localhost:2283/albums/album-id' }));

let agent: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  vi.clearAllMocks();
  mocks.specialAlbumOf.mockReturnValue(undefined);
  vi.stubGlobal('location', new URL(href.value));
  agent = vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (X11; Linux x86_64)');
});
afterEach(() => {
  agent.mockRestore();
  vi.unstubAllGlobals();
});

describe('Move album to a vault…', () => {
  it("is offered for the owner's own album on this desktop, and opens the dialog for it", () => {
    const action = getMoveAlbumToVaultAction($t, album, true);
    expect(action.title).toBe('vault_move_album');
    expect(action.$if?.()).toBe(true);
    action.onAction({ action } as never);
    expect(mocks.openMoveToVault).toHaveBeenCalledWith({
      kind: 'album',
      album: { id: 'album-id', albumName: 'Synthetic album' },
    });
  });

  it('is not offered for an album shared with the owner, for To do, Villa or QR, or away from this desktop', () => {
    expect(getMoveAlbumToVaultAction($t, album, false).$if?.()).toBe(false);
    mocks.specialAlbumOf.mockReturnValue({ key: 'todo' });
    expect(getMoveAlbumToVaultAction($t, album, true).$if?.()).toBe(false);
    mocks.specialAlbumOf.mockReturnValue(undefined);
    vi.stubGlobal('location', new URL('https://photos.example.com/albums/album-id'));
    expect(getMoveAlbumToVaultAction($t, album, true).$if?.()).toBe(false);
  });
});
