import type { AlbumResponseDto, UserAdminResponseDto } from '@immich/sdk';

// Local Omarchy layer: albums pinned to the sidebar, per account in this browser (stores/pinned-albums)
const mocks = vi.hoisted(() => ({
  getAlbumInfo: vi.fn(),
  auth: { authenticated: true, isSharedLink: false, user: { id: 'user-a' } as { id: string } | undefined },
}));
vi.mock('#lib/managers/auth-manager.svelte.ts', () => ({ authManager: mocks.auth }));
vi.mock('@immich/sdk', async (original) => ({
  ...(await original<typeof import('@immich/sdk')>()),
  getAlbumInfo: mocks.getAlbumInfo,
  isHttpError: (error: unknown) => !!(error as { __http?: boolean })?.__http,
}));

const LEGACY_KEY = 'gallery.pinnedAlbums';
const keyFor = (userId: string) => `gallery.pinnedAlbums.v2.${userId}`;
const album = (id: string, albumName = id) => ({ id, albumName }) as AlbumResponseDto;
const httpError = (status: number) => Object.assign(new Error(`HTTP ${status}`), { __http: true, status, data: {} });

// the store reads what is pinned when it is made, so each test makes it afresh
const fresh = async () => {
  vi.resetModules();
  const [{ pinnedAlbums }, { eventManager }] = await Promise.all([
    import('#lib/stores/pinned-albums.svelte.ts'),
    import('#lib/managers/event-manager.svelte.ts'),
  ]);
  return { pinnedAlbums, eventManager };
};
const pinnedAfterReload = async () => {
  const { pinnedAlbums } = await fresh();
  return pinnedAlbums.ids;
};

describe('pinned albums', () => {
  beforeEach(() => {
    localStorage.clear();
    mocks.getAlbumInfo.mockReset();
    mocks.auth.authenticated = true;
    mocks.auth.isSharedLink = false;
    mocks.auth.user = { id: 'user-a' };
  });

  it('keeps the pins in the order pinned, once each, scoped to the signed-in user', async () => {
    const { pinnedAlbums: pins } = await fresh();
    pins.pin('bali');
    pins.pin('malta');
    pins.pin('bali');
    expect(pins.ids).toEqual(['bali', 'malta']);
    expect(JSON.parse(localStorage.getItem(keyFor('user-a'))!)).toEqual(['bali', 'malta']);
    expect(localStorage.getItem(LEGACY_KEY)).toBeNull();

    pins.toggle('bali');
    expect(pins.has('bali')).toBe(false);
    pins.toggle('bali');
    expect(pins.ids).toEqual(['malta', 'bali']);

    // and after a reload
    expect(await pinnedAfterReload()).toEqual(['malta', 'bali']);
  });

  it('starts empty from storage it cannot read and clears legacy unscoped keys', async () => {
    localStorage.setItem(LEGACY_KEY, JSON.stringify(['legacy-leak']));
    localStorage.setItem(keyFor('user-a'), '{not json');
    expect(await pinnedAfterReload()).toEqual([]);
    expect(localStorage.getItem(LEGACY_KEY)).toBeNull();

    localStorage.setItem(keyFor('user-a'), JSON.stringify({ bali: true }));
    expect(await pinnedAfterReload()).toEqual([]);
    localStorage.setItem(keyFor('user-a'), JSON.stringify(['bali', 7, 'bali', 'malta']));
    expect(await pinnedAfterReload()).toEqual(['bali', 'malta']);
  });

  it('still pins for the page when storage is blocked', async () => {
    const { pinnedAlbums: pins } = await fresh();
    const blocked = vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    expect(() => pins.pin('bali')).not.toThrow();
    expect(pins.ids).toEqual(['bali']);
    blocked.mockRestore();
  });

  it('shows the pinned albums Gallery names, in the order pinned', async () => {
    localStorage.setItem(keyFor('user-a'), JSON.stringify(['malta', 'bali']));
    const { pinnedAlbums: pins } = await fresh();
    mocks.getAlbumInfo.mockImplementation(({ id }: { id: string }) => Promise.resolve(album(id, id.toUpperCase())));
    await pins.load();
    expect(pins.shown.map(({ albumName }) => albumName)).toEqual(['MALTA', 'BALI']);

    // asked once each
    await pins.load();
    expect(mocks.getAlbumInfo).toHaveBeenCalledTimes(2);
  });

  it('lets an album that is gone leave the list, and keeps one Gallery could not be asked about', async () => {
    localStorage.setItem(keyFor('user-a'), JSON.stringify(['gone', 'offline', 'bali']));
    const { pinnedAlbums: pins } = await fresh();
    mocks.getAlbumInfo.mockImplementation(({ id }: { id: string }) => {
      if (id === 'gone') {
        return Promise.reject(httpError(400));
      }
      if (id === 'offline') {
        return Promise.reject(new TypeError('Failed to fetch'));
      }
      return Promise.resolve(album(id));
    });
    await pins.load();
    expect(pins.ids).toEqual(['offline', 'bali']);
    expect(pins.shown.map(({ id }) => id)).toEqual(['bali']);
  });

  it('follows an album renamed or deleted elsewhere on the page', async () => {
    localStorage.setItem(keyFor('user-a'), JSON.stringify(['bali']));
    const { pinnedAlbums: pins } = await fresh();
    mocks.getAlbumInfo.mockResolvedValue(album('bali', 'Bali'));
    await pins.load();
    pins.remember(album('bali', 'Bali 2023'));
    pins.remember(album('elsewhere', 'Not pinned'));
    expect(pins.shown.map(({ albumName }) => albumName)).toEqual(['Bali 2023']);
    pins.forget('bali');
    expect(pins.ids).toEqual([]);
    expect(pins.shown).toEqual([]);
  });

  it('resets on AuthLogout, isolates accounts, and never deletes User A pins on stale 403/account switch', async () => {
    localStorage.setItem(keyFor('user-a'), JSON.stringify(['secret-a']));
    localStorage.setItem(keyFor('user-b'), JSON.stringify(['album-b']));
    const { pinnedAlbums: pins, eventManager } = await fresh();

    let rejectSecret!: (error: unknown) => void;
    mocks.getAlbumInfo.mockImplementation(({ id }: { id: string }) => {
      if (id === 'secret-a') {
        return new Promise<AlbumResponseDto>((_, reject) => (rejectSecret = reject));
      }
      return Promise.resolve(album(id, 'User B Album'));
    });

    const loadA = pins.load();
    eventManager.emit('AuthLogout');
    expect(pins.ids).toEqual([]);
    expect(pins.shown).toEqual([]);

    // User B signs in while User A's in-flight request fails with 403
    mocks.auth.user = { id: 'user-b' };
    eventManager.emit('AuthUserLoaded', { id: 'user-b' } as UserAdminResponseDto);
    rejectSecret(httpError(403));
    await loadA;

    // User A's storage must stay intact and User B sees only User B's pins
    expect(JSON.parse(localStorage.getItem(keyFor('user-a'))!)).toEqual(['secret-a']);
    expect(pins.ids).toEqual(['album-b']);
    await pins.load();
    expect(pins.shown.map(({ id }) => id)).toEqual(['album-b']);
  });

  it('fails closed when unauthenticated or viewing a shared link', async () => {
    mocks.auth.authenticated = false;
    mocks.auth.user = undefined;
    const { pinnedAlbums: pins } = await fresh();
    pins.pin('bali');
    expect(pins.ids).toEqual([]);
    expect(localStorage.length).toBe(0);

    mocks.auth.authenticated = true;
    mocks.auth.user = { id: 'user-a' };
    mocks.auth.isSharedLink = true;
    pins.pin('bali');
    expect(pins.ids).toEqual([]);
    expect(localStorage.length).toBe(0);
  });
});
