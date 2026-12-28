import { loadLibraryContext, resetLibraryContext } from '#lib/gallery/libraries/library-context.svelte.ts';
import { curator } from '#lib/utils/curator.ts';
import type { MemoryCard } from '#lib/utils/memory-cards.ts';
import { assetFactory } from '#test/kioku/factories/asset-factory.ts';
import { SECOND_CURATOR_FEATURES, secondOffering, serving } from '#test/kioku/factories/library-context-factory.ts';
import { BRIGHT, DIM } from '#test/kioku/thumbhash.ts';
import {
  AssetTypeEnum,
  MemoryType,
  getAlbumInfo,
  getAssetInfo,
  searchAssets,
  type MemoryResponseDto,
  type SearchResponseDto,
} from '@immich/sdk';
import '@testing-library/jest-dom';
import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { goto } from '$app/navigation';
import RoomPlayer from './RoomPlayer.svelte';
import { albumReel, memoryReel, type RoomRequest } from './room-reels';
import { loadAlbumAssets, loadToday } from './room-source';

const { mockAuth } = vi.hoisted(() => ({
  mockAuth: {
    authenticated: true,
    user: { id: 'me', isAdmin: true },
    params: {},
    preferences: { memories: { enabled: true, duration: 5 } },
  },
}));

vi.mock('$app/navigation', () => ({
  goto: vi.fn(() => Promise.resolve()),
  afterNavigate: vi.fn(),
  beforeNavigate: vi.fn(),
}));

vi.mock('#lib/managers/auth-manager.svelte.ts', () => ({ authManager: mockAuth }));

vi.mock('#lib/utils/curator.ts', async (original) => ({
  ...(await original<typeof import('#lib/utils/curator.ts')>()),
  curatorIsMine: () => mockAuth.authenticated && mockAuth.user.isAdmin,
  curator: {
    story: vi.fn(() => Promise.resolve({ story: null })),
    memoryMusic: vi.fn(() => Promise.resolve({ tracks: [] })),
    memoryFacts: vi.fn(() => Promise.resolve({ memories: {} })),
  },
}));

vi.mock('./room-source', () => ({
  loadToday: vi.fn(),
  loadAlbumAssets: vi.fn(),
  loadYear: vi.fn(),
}));

vi.mock('@immich/sdk', async (original) => ({
  ...(await original<typeof import('@immich/sdk')>()),
  getAlbumInfo: vi.fn(),
  getAssetInfo: vi.fn(),
  searchAssets: vi.fn(),
}));

const memory = (id: string, year: number, count = 3): MemoryResponseDto =>
  ({
    id,
    ownerId: 'me',
    type: MemoryType.OnThisDay,
    data: { year },
    isSaved: false,
    memoryAt: '2026-10-18T00:00:00.000Z',
    createdAt: '2026-10-18T00:00:00.000Z',
    updatedAt: '2026-10-18T00:00:00.000Z',
    assets: Array.from({ length: count }, (_, index) =>
      assetFactory.build({
        id: `${id}-${index}`,
        type: AssetTypeEnum.Image,
        width: 4000,
        height: 3000,
        localDateTime: `${year}-10-18T10:00:00.000Z`,
        // nothing known of its light: no photo passes the gate before the TV, so the film opens as it always did
        thumbhash: null,
      }),
    ),
  }) as MemoryResponseDto;

const today: RoomRequest = { kind: 'today' };

const film = () => screen.getByTestId('memory-film');

const playing = async (title: string) => {
  await waitFor(() => expect(film()).toHaveAttribute('aria-label', title), { timeout: 3000 });
  await waitFor(() => expect(film()).toHaveAttribute('data-playing'));
};

describe('RoomPlayer', () => {
  let requested: ReturnType<typeof vi.fn>;
  let released: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    mockAuth.user.isAdmin = true;
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(() => Promise.resolve());
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined);
    released = vi.fn(() => Promise.resolve());
    requested = vi.fn(() => Promise.resolve({ released: false, release: released }));
    Object.defineProperty(navigator, 'wakeLock', { value: { request: requested }, configurable: true });
    vi.mocked(searchAssets).mockResolvedValue({ assets: { items: [] } } as unknown as SearchResponseDto);
    vi.mocked(getAssetInfo).mockImplementation(({ id }) =>
      Promise.resolve({
        id,
        localDateTime: '2025-10-18T10:00:00.000Z',
        people: [{ id: 'p', name: 'Anna', isHidden: false }],
        exifInfo: { city: 'Siem Reap', country: 'Cambodia' },
      } as never),
    );
  });

  afterEach(() => {
    Reflect.deleteProperty(navigator, 'wakeLock');
    vi.clearAllMocks();
    vi.restoreAllMocks();
  });

  it("plays today's memories one after another, ↓ to the next and round again", async () => {
    vi.mocked(loadToday).mockResolvedValue([memoryReel(memory('m1', 2025)), memoryReel(memory('m2', 2019))]);
    render(RoomPlayer, { request: today });

    await playing('October 2025');
    expect(film()).toHaveAttribute('data-dress', 'room');

    await fireEvent.keyDown(document, { key: 'ArrowDown' });
    await playing('October 2019');
    await fireEvent.keyDown(document, { key: 'ArrowDown' });
    await playing('October 2025');
    await fireEvent.keyDown(document, { key: 'ArrowUp' });
    await playing('October 2019');
  });

  // Local Omarchy layer: a film opens on its best bright photo (room-opening.ts), the rest in their order
  it('opens a film on a bright photo a camera took where its first is dim, the others in their order', async () => {
    const lit = memory('m1', 2025, 3);
    lit.assets = lit.assets.map((asset, index) => ({
      ...asset,
      isFavorite: false,
      livePhotoVideoId: null,
      originalMimeType: 'image/heic',
      thumbhash: index === 0 ? DIM : BRIGHT,
    }));
    vi.mocked(searchAssets).mockImplementation(({ metadataSearchDto }) =>
      Promise.resolve({
        assets: { items: (metadataSearchDto.filter?.or ?? []).map(({ id }) => ({ id: id?.eq })) },
      } as unknown as SearchResponseDto),
    );
    vi.mocked(loadToday).mockResolvedValue([memoryReel(lit)]);
    render(RoomPlayer, { request: today });
    await playing('October 2025');

    // the camera's data is asked of the photos the gate would let in once they have it
    expect(searchAssets).toHaveBeenCalledWith(
      {
        metadataSearchDto: {
          withSharedSpaces: true,
          filter: { or: [{ id: { eq: 'm1-1' } }, { id: { eq: 'm1-2' } }], make: { ne: null } },
          size: 2,
        },
      },
      { signal: expect.any(AbortSignal) },
    );
    const shown = () =>
      [...document.querySelectorAll<HTMLElement>('.film-layer')].sort(
        (a, b) => Number(b.style.zIndex) - Number(a.style.zIndex),
      )[0]?.dataset.assetId;
    await waitFor(() => expect(shown()).toBe('m1-1'));
    await fireEvent.keyDown(document, { key: 'ArrowRight' });
    await waitFor(() => expect(shown()).toBe('m1-0'));
    await fireEvent.keyDown(document, { key: 'ArrowRight' });
    await waitFor(() => expect(shown()).toBe('m1-2'));
  });

  // Local Omarchy layer: the evening opens on a film that passes the gate (the owner's "Room's front door")
  it('plays a film whose opening fails the gate after the others, when another passes it', async () => {
    const lit = memory('m2', 2019);
    lit.assets = lit.assets.map((asset) => ({
      ...asset,
      isFavorite: true,
      originalMimeType: 'image/heic',
      thumbhash: BRIGHT,
    }));
    vi.mocked(loadToday).mockResolvedValue([memoryReel(memory('m1', 2025)), memoryReel(lit)]);
    render(RoomPlayer, { request: today });

    await playing('October 2019');
    expect(screen.getByTestId('room-next')).toHaveTextContent('October 2025');
    await fireEvent.keyDown(document, { key: 'ArrowDown' });
    await playing('October 2025');
    await fireEvent.keyDown(document, { key: 'ArrowDown' });
    await playing('October 2019');
  });

  it('says what comes next, and goes there on a press', async () => {
    vi.mocked(loadToday).mockResolvedValue([memoryReel(memory('m1', 2025)), memoryReel(memory('m2', 2019))]);
    render(RoomPlayer, { request: today });
    await playing('October 2025');

    const next = screen.getByTestId('room-next');
    expect(next).toHaveTextContent('October 2019');
    await fireEvent.click(next);
    await playing('October 2019');
  });

  it('captions the photo on screen with who, where and when', async () => {
    vi.mocked(loadToday).mockResolvedValue([memoryReel(memory('m1', 2025))]);
    render(RoomPlayer, { request: today });
    await playing('October 2025');

    await fireEvent.keyDown(document, { key: 'ArrowRight' });
    expect(await screen.findByTestId('memory-film-caption')).toHaveTextContent(
      'Anna · Siem Reap, Cambodia · October 18, 2025',
    );
  });

  it('never captions what the story line over it already says', async () => {
    vi.mocked(curator.story).mockResolvedValue({
      story: {
        text: 'Anna was in Siem Reap, Cambodia on 18 October 2025. The rain stopped by noon.',
        model: 'text',
        cues: [
          { text: 'Anna was in Siem Reap, Cambodia on 18 October 2025.', assetIds: ['m1-1'] },
          { text: 'The rain stopped by noon.', assetIds: ['m1-3'] },
        ],
      },
    } as never);
    vi.mocked(loadToday).mockResolvedValue([memoryReel(memory('m1', 2025, 4))]);
    render(RoomPlayer, { request: today });
    await playing('October 2025');

    // the newest of each: one on its way out may still be fading (the story's ruler, out of sight, is not one)
    const story = () =>
      [...document.querySelectorAll('.film-lines:not(.film-ruler) > .film-story')].at(-1)?.textContent?.trim();
    const caption = () => screen.queryAllByTestId('memory-film-caption').at(-1)?.textContent?.trim();
    // a sentence comes a moment after its photo (FILM_TIMING.storyDelay, 0.8 s, once the photo is ready), so waiting
    // for one takes longer than waitFor's own second on a busy machine
    const shortly = { timeout: 3000 };
    // the first sentence says who, where and when: the caption holds
    await fireEvent.keyDown(document, { key: 'ArrowRight' });
    await waitFor(() => expect(story()).toBe('Anna was in Siem Reap, Cambodia on 18 October 2025.'), shortly);
    await waitFor(() => expect(caption()).toBeUndefined(), shortly);
    // the next one says none of it: the caption says it all
    await fireEvent.keyDown(document, { key: 'ArrowRight' });
    await fireEvent.keyDown(document, { key: 'ArrowRight' });
    await waitFor(() => expect(story()).toBe('The rain stopped by noon.'), shortly);
    await waitFor(() => expect(caption()).toBe('Anna · Siem Reap, Cambodia · October 18, 2025'), shortly);
  });

  it("asks Curator for a memory's story and songs for its owner, and nothing for a family account", async () => {
    vi.mocked(loadToday).mockResolvedValue([memoryReel(memory('m1', 2025))]);
    const { unmount } = render(RoomPlayer, { request: today });
    await playing('October 2025');
    expect(curator.story).toHaveBeenCalledWith({ memory: 'm1' });
    expect(curator.memoryMusic).toHaveBeenCalledWith('m1', 3);
    unmount();

    vi.clearAllMocks();
    mockAuth.user.isAdmin = false;
    render(RoomPlayer, { request: today });
    await playing('October 2025');
    expect(curator.story).not.toHaveBeenCalled();
    expect(curator.memoryMusic).not.toHaveBeenCalled();
  });

  // Local Omarchy layer: stories and songs are Curator's memories' (gallery/libraries), as are the albums it keeps for
  // the TV; a library whose Curator has none, as the second library's, which only cleans up, is asked for none, and an
  // empty Room speaks of today's memories alone, with no way to the inbox's TV albums
  it("asks Curator for no story or songs where this library's Curator has no memories", async () => {
    await loadLibraryContext(serving(secondOffering(SECOND_CURATOR_FEATURES)));
    try {
      vi.mocked(loadToday).mockResolvedValue([memoryReel(memory('m1', 2025))]);
      const { unmount } = render(RoomPlayer, { request: today });
      await playing('October 2025');
      expect(curator.story).not.toHaveBeenCalled();
      expect(curator.memoryMusic).not.toHaveBeenCalled();
      unmount();

      vi.mocked(loadToday).mockResolvedValue([]);
      render(RoomPlayer, { request: today });
      expect(await screen.findByText('room_empty_body_family')).toBeInTheDocument();
      expect(screen.queryByRole('link', { name: 'room_empty_inbox' })).not.toBeInTheDocument();
    } finally {
      resetLibraryContext();
    }
  });

  // Local Omarchy layer: Room plays the whole card (2026-10-24), as the Memories page's film of it plays
  it("plays a card of several memories as one film of all their photos, under the lead's story and songs", async () => {
    const trip = memory('trip', 2025, 3);
    const day = memory('day', 2025, 2);
    const card: MemoryCard = {
      lead: trip,
      members: [trip, day],
      section: 'today',
      assets: [...trip.assets, ...day.assets],
      isSaved: false,
    };
    vi.mocked(loadToday).mockResolvedValue([memoryReel({ ...trip, assets: card.assets }, card)]);
    render(RoomPlayer, { request: today });
    await playing('October 2025');

    const shown = () =>
      [...document.querySelectorAll<HTMLElement>('.film-layer')].sort(
        (a, b) => Number(b.style.zIndex) - Number(a.style.zIndex),
      )[0]?.dataset.assetId;
    // past the lead's own three photos, the other memory's
    for (let step = 0; step < 3; step++) {
      await fireEvent.keyDown(document, { key: 'ArrowRight' });
    }
    await waitFor(() => expect(shown()).toBe('day-0'));
    expect(curator.story).toHaveBeenCalledWith({ memory: 'trip' });
    expect(curator.memoryMusic).toHaveBeenCalledWith('trip', 3);
    expect(curator.story).not.toHaveBeenCalledWith({ memory: 'day' });
  });

  it('keeps the screen awake while it plays, and lets it sleep while paused', async () => {
    vi.mocked(loadToday).mockResolvedValue([memoryReel(memory('m1', 2025))]);
    render(RoomPlayer, { request: today });
    await playing('October 2025');
    expect(requested).toHaveBeenCalledWith('screen');

    await fireEvent.keyDown(document, { key: ' ' });
    await waitFor(() => expect(released).toHaveBeenCalled());
  });

  it("says so when there is nothing to play today, and offers last year's film", async () => {
    vi.mocked(loadToday).mockResolvedValue([]);
    render(RoomPlayer, { request: today });

    expect(await screen.findByRole('heading', { name: 'room_empty_title' })).toBeInTheDocument();
    const year = String(new Date().getFullYear() - 1);
    const play = screen.getByRole('link', { name: 'room_play_year_short' });
    expect(play).toHaveAttribute('href', `/room?year=${year}`);
    await waitFor(() => expect(play).toHaveFocus());
  });

  it('plays an album, and says so when it holds nothing to play', async () => {
    vi.mocked(getAlbumInfo).mockResolvedValue({ id: 'a1', albumName: 'Bali', assetCount: 2 } as never);
    vi.mocked(loadAlbumAssets).mockResolvedValue([]);
    render(RoomPlayer, { request: { kind: 'album', albumId: 'a1' } });

    expect(await screen.findByRole('heading', { name: 'room_album_empty_title' })).toBeInTheDocument();
    expect(loadAlbumAssets).toHaveBeenCalledWith('a1');
  });

  it("says when Gallery isn't answering, with a way to try again", async () => {
    vi.mocked(loadToday)
      .mockRejectedValueOnce(new Error('down'))
      .mockResolvedValue([memoryReel(memory('m1', 2025))]);
    render(RoomPlayer, { request: today });

    await fireEvent.click(await screen.findByRole('button', { name: 'retry' }));
    await playing('October 2025');
  });

  it("takes a remote's media keys for the films, which would otherwise pause the song alone", async () => {
    const handlers = new Map<string, (() => void) | null>();
    Object.defineProperty(navigator, 'mediaSession', {
      value: { setActionHandler: (action: string, handler: (() => void) | null) => handlers.set(action, handler) },
      configurable: true,
    });
    vi.mocked(loadToday).mockResolvedValue([memoryReel(memory('m1', 2025)), memoryReel(memory('m2', 2019))]);
    const { unmount } = render(RoomPlayer, { request: today });
    await playing('October 2025');

    handlers.get('pause')?.();
    await waitFor(() => expect(film()).not.toHaveAttribute('data-playing'));
    handlers.get('play')?.();
    await waitFor(() => expect(film()).toHaveAttribute('data-playing'));
    handlers.get('nexttrack')?.();
    await playing('October 2019');

    unmount();
    expect(handlers.get('nexttrack')).toBeNull();
    Reflect.deleteProperty(navigator, 'mediaSession');
  });

  it('goes full screen, leaves when the browser takes it out of full screen, and stays when Room does', async () => {
    let element: Element | null = null;
    const changed = () => document.dispatchEvent(new Event('fullscreenchange'));
    const enter = vi.fn(() => {
      element = document.documentElement;
      changed();
      return Promise.resolve();
    });
    const exit = vi.fn(() => {
      element = null;
      changed();
      return Promise.resolve();
    });
    Object.defineProperty(document.documentElement, 'requestFullscreen', { value: enter, configurable: true });
    Object.defineProperties(document, {
      fullscreenEnabled: { value: true, configurable: true },
      fullscreenElement: { get: () => element, configurable: true },
      exitFullscreen: { value: exit, configurable: true },
    });
    vi.mocked(loadToday).mockResolvedValue([memoryReel(memory('m1', 2025))]);

    render(RoomPlayer, { request: today });
    await playing('October 2025');
    expect(enter).toHaveBeenCalledOnce();

    // Room's own F: out of full screen and back, still in Room
    await fireEvent.keyDown(document, { key: 'f' });
    expect(exit).toHaveBeenCalledOnce();
    await fireEvent.keyDown(document, { key: 'f' });
    await waitFor(() => expect(enter).toHaveBeenCalledTimes(2));
    expect(goto).not.toHaveBeenCalled();

    // the browser's own Escape ends full screen before the page hears the key: that is leaving Room, once
    element = null;
    changed();
    await fireEvent.keyDown(document, { key: 'Escape' });
    expect(goto).toHaveBeenCalledOnce();
    expect(goto).toHaveBeenCalledWith('/photos', { replaceState: true });

    for (const [target, key] of [
      [document, 'fullscreenEnabled'],
      [document, 'fullscreenElement'],
      [document, 'exitFullscreen'],
      [document.documentElement, 'requestFullscreen'],
    ] as const) {
      Reflect.deleteProperty(target, key);
    }
  });

  it('leaves with Escape, for what it played when opened cold', async () => {
    vi.mocked(loadToday).mockResolvedValue([memoryReel(memory('m1', 2025))]);
    render(RoomPlayer, { request: today });
    await playing('October 2025');

    await fireEvent.keyDown(document, { key: 'Escape' });
    expect(goto).toHaveBeenCalledWith('/photos', { replaceState: true });
  });

  it('aborts in-flight album loads on source switch and unmount and ignores stale responses', async () => {
    const signals: AbortSignal[] = [];
    let resolveFirst: (value: never) => void = () => undefined;
    let resolveSecond: (value: never) => void = () => undefined;

    vi.mocked(getAlbumInfo)
      .mockImplementationOnce((_, opts) => {
        if (opts?.signal) {
          signals.push(opts.signal);
        }
        return new Promise((resolve) => {
          resolveFirst = resolve as (value: never) => void;
        });
      })
      .mockImplementationOnce((_, opts) => {
        if (opts?.signal) {
          signals.push(opts.signal);
        }
        return new Promise((resolve) => {
          resolveSecond = resolve as (value: never) => void;
        });
      });
    vi.mocked(loadAlbumAssets).mockImplementation((id) =>
      Promise.resolve([
        assetFactory.build({
          id: `${id}-asset`,
          type: AssetTypeEnum.Image,
          width: 4000,
          height: 3000,
          localDateTime: '2025-10-18T10:00:00.000Z',
          thumbhash: null,
        }),
      ]),
    );

    const { rerender, unmount } = render(RoomPlayer, { request: { kind: 'album', albumId: 'a1' } });
    await waitFor(() => expect(signals).toHaveLength(1));
    expect(signals[0].aborted).toBe(false);

    await rerender({ request: { kind: 'album', albumId: 'a2' } });
    await waitFor(() => expect(signals).toHaveLength(2));
    expect(signals[0].aborted).toBe(true);
    expect(signals[1].aborted).toBe(false);

    // Late resolution of the superseded album must not hijack playback.
    resolveFirst({ id: 'a1', albumName: 'Stale Album', assetCount: 1 } as never);
    resolveSecond({ id: 'a2', albumName: 'Fresh Album', assetCount: 1 } as never);
    await playing('Fresh Album');

    unmount();
    expect(signals[1].aborted).toBe(true);
  });

  it('evicts non-adjacent album assets as the chain advances instead of retaining every visited album', async () => {
    const makeAlbum = (id: string, albumName: string) =>
      albumReel({ id, albumName, assetCount: 1, startDate: null, endDate: null } as never);
    vi.mocked(loadToday).mockResolvedValue([
      makeAlbum('a1', 'Album 1'),
      makeAlbum('a2', 'Album 2'),
      makeAlbum('a3', 'Album 3'),
    ]);
    vi.mocked(loadAlbumAssets).mockImplementation((id) =>
      Promise.resolve([
        assetFactory.build({
          id: `${id}-0`,
          type: AssetTypeEnum.Image,
          width: 4000,
          height: 3000,
          localDateTime: '2025-10-18T10:00:00.000Z',
          thumbhash: null,
        }),
      ]),
    );

    render(RoomPlayer, { request: today });
    await playing('Album 1');
    await waitFor(() => expect(loadAlbumAssets).toHaveBeenCalledWith('a2'));

    await fireEvent.keyDown(document, { key: 'ArrowDown' });
    await playing('Album 2');
    await waitFor(() => expect(loadAlbumAssets).toHaveBeenCalledWith('a3'));

    // Advancing to Album 3 makes Album 1 the next reel again; because Album 1 was evicted, it is loaded anew.
    await fireEvent.keyDown(document, { key: 'ArrowDown' });
    await playing('Album 3');
    await waitFor(() => expect(vi.mocked(loadAlbumAssets).mock.calls.filter(([id]) => id === 'a1')).toHaveLength(2));
  });
});
