import type { AssetMultiSelectManager } from '#lib/managers/asset-multi-select-manager.svelte.ts';
import type { TimelineManager } from '#lib/managers/timeline-manager/timeline-manager.svelte.ts';
import type { TimelineAsset, TimelineGrouping } from '#lib/managers/timeline-manager/types.ts';
import { AlbumUserRole, type AlbumResponseDto } from '@immich/sdk';
import { fireEvent, render } from '@testing-library/svelte';
import TimelineKeyboardActions from './TimelineKeyboardActions.svelte';

// Local Omarchy layer: a special album's key (B To do, V Villa) acts on the selection, or with nothing selected on the
// photo under the pointer or keyboard focus, and inside that album takes photos out (managers/special-albums)
const { albumPinsMock, authManagerMock, openVillaMoveModalMock, todo, villa } = vi.hoisted(() => {
  const special = (key: string, shortcut: string) => {
    const albumId = `${key}-album`;
    return {
      key,
      shortcut,
      albumId,
      offered: true,
      isAlbum: (id?: string | null) => !!id && id === albumId,
      move: vi.fn((assets: { id: string }[]) => Promise.resolve({ archived: assets.map(({ id }) => id), added: [] })),
      done: vi.fn(() => Promise.resolve({ back: [], removed: [] })),
    };
  };
  return {
    albumPinsMock: {
      toggle: vi.fn<(albumId: string, assetIds: string[]) => Promise<boolean>>(() => Promise.resolve(true)),
      has: vi.fn<(albumId: string, id: string) => boolean>(() => false),
    },
    authManagerMock: { authenticated: true, isSharedLink: false, user: { id: 'me' }, params: {} },
    openVillaMoveModalMock: vi.fn(),
    todo: special('omarchy-todo', 'b'),
    villa: special('omarchy-villa', 'v'),
  };
});

vi.mock('#lib/gallery/album-pins.svelte.ts', () => ({ albumPins: albumPinsMock }));
vi.mock('#lib/gallery/villa-move.ts', () => ({ openVillaMoveModal: openVillaMoveModalMock }));
vi.mock('#lib/managers/auth-manager.svelte.ts', () => ({ authManager: authManagerMock }));
vi.mock('#lib/managers/special-albums.svelte.ts', () => ({
  specialAlbums: [todo, villa],
  offeredSpecialAlbums: () => [todo, villa],
  specialAlbumOf: (id?: string | null) => [todo, villa].find((album) => album.isAlbum(id)),
  specialOwnerOf: (id?: string | null) => [todo, villa].find((album) => album.isAlbum(id)),
  isAnyVillaAlbum: (id?: string | null) => villa.isAlbum(id),
  villaManager: villa,
}));

describe('TimelineKeyboardActions: special album keys', () => {
  const mine = { id: 'mine', ownerId: 'me', visibility: 'timeline' } as TimelineAsset;
  const theirs = { id: 'theirs', ownerId: 'partner', visibility: 'timeline' } as TimelineAsset;

  const setup = ({ selected = [] as TimelineAsset[], album = null as AlbumResponseDto | null } = {}) => {
    const timelineManager = {
      isInitialized: true,
      months: [{}],
      getTimelineMonthByAssetId: (id: string) => ({
        findAssetById: () => [mine, theirs].find((asset) => asset.id === id),
      }),
      update: vi.fn(),
    } as unknown as TimelineManager;
    const assetInteraction = {
      selectionActive: selected.length > 0,
      assets: selected,
      getOwnedAssets: () => selected,
      clear: vi.fn(),
    } as unknown as AssetMultiSelectManager;
    render(TimelineKeyboardActions, { timelineManager, assetInteraction, scrollToAsset: () => false, album });
    return { timelineManager, assetInteraction };
  };

  const tileFor = (asset: TimelineAsset) => {
    const tile = document.createElement('div');
    tile.dataset.asset = asset.id;
    tile.dataset.thumbnailFocusContainer = '';
    tile.tabIndex = 0;
    document.body.append(tile);
    tile.focus();
    return tile;
  };

  beforeEach(() => {
    vi.clearAllMocks();
    document.body.replaceChildren();
  });

  it('moves the selection into To do with B and clears it', async () => {
    const { assetInteraction, timelineManager } = setup({ selected: [mine] });
    await fireEvent.keyDown(document, { key: 'b' });
    await vi.waitFor(() => expect(assetInteraction.clear).toHaveBeenCalled());
    expect(todo.move).toHaveBeenCalledWith([mine]);
    expect(timelineManager.update).toHaveBeenCalledWith(['mine'], expect.any(Function));
  });

  it('moves the photo keyboard focus is on into Villa with V when nothing is selected', async () => {
    setup();
    await fireEvent.keyDown(tileFor(mine), { key: 'v' });
    await vi.waitFor(() => expect(villa.move).toHaveBeenCalledWith([mine]));
    expect(todo.move).not.toHaveBeenCalled();
  });

  it("sends someone else's photo by its id alone, so the album can say it can't take it", async () => {
    setup();
    await fireEvent.keyDown(tileFor(theirs), { key: 'b' });
    await vi.waitFor(() => expect(todo.move).toHaveBeenCalledWith([{ id: 'theirs' }]));
  });

  it('takes the selection out inside the album', async () => {
    const { assetInteraction } = setup({ selected: [mine], album: { id: todo.albumId } as AlbumResponseDto });
    await fireEvent.keyDown(document, { key: 'b' });
    await vi.waitFor(() => expect(todo.done).toHaveBeenCalledWith([mine]));
    expect(todo.move).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(assetInteraction.clear).toHaveBeenCalled());
  });

  it('does nothing with nothing selected and no photo pointed at', async () => {
    setup();
    await fireEvent.keyDown(document, { key: 'v' });
    expect(villa.move).not.toHaveBeenCalled();
  });
});

// Local Omarchy layer: ↑ and ↓ move by the rows as they are drawn (utils/grid-rows), Home and End to the first and last
// photo; with no photo focused the keys are left to the page
describe('TimelineKeyboardActions: rows, Home and End', () => {
  const asset = (id: string) => ({ id, ownerId: 'me', visibility: 'timeline' }) as TimelineAsset;

  const setup = ({ earlier, all = [] }: { earlier?: TimelineAsset; all?: TimelineAsset[] }) => {
    const timelineManager = {
      isInitialized: true,
      months: [{}],
      getTimelineMonthByAssetId: () => ({ findAssetById: () => undefined }),
      getEarlierAsset: vi.fn(() => Promise.resolve(earlier)),
      getLaterAsset: vi.fn(() => Promise.resolve()),
      assetsIterator: vi.fn(({ direction }: { direction: 'earlier' | 'later' }) => {
        const order = direction === 'earlier' ? all : [...all].reverse();
        return (async function* () {
          yield* await Promise.resolve(order);
        })();
      }),
      scrollBy: vi.fn(),
      update: vi.fn(),
    } as unknown as TimelineManager;
    const assetInteraction = {
      selectionActive: false,
      assets: [],
      getOwnedAssets: () => [],
      clear: vi.fn(),
    } as unknown as AssetMultiSelectManager;
    const scrollToAsset = vi.fn(() => true);
    render(TimelineKeyboardActions, { timelineManager, assetInteraction, scrollToAsset });
    return { timelineManager, scrollToAsset };
  };

  // a grid of two rows: a, b, c along the top, d and e under them
  const layout: Record<string, [top: number, left: number, right: number]> = {
    a: [0, 0, 200],
    b: [0, 210, 400],
    c: [0, 410, 600],
    d: [110, 0, 300],
    e: [110, 310, 600],
  };
  const drawGrid = () => {
    const grid = document.createElement('section');
    grid.id = 'asset-grid';
    grid.getBoundingClientRect = () => ({ top: 0, bottom: 800, left: 0, right: 600, height: 800 }) as DOMRect;
    for (const [id, [top, left, right]] of Object.entries(layout)) {
      const tile = document.createElement('div');
      tile.dataset.asset = id;
      tile.dataset.thumbnailFocusContainer = '';
      tile.tabIndex = 0;
      tile.getBoundingClientRect = () => ({ top, bottom: top + 100, left, right, height: 100 }) as DOMRect;
      grid.append(tile);
    }
    document.body.append(grid);
    return (id: string) => grid.querySelector<HTMLElement>(`[data-asset="${CSS.escape(id)}"]`)!;
  };

  beforeEach(() => document.body.replaceChildren());

  it('moves down to the photo below nearest by its centre, and up again', async () => {
    setup({});
    const tile = drawGrid();
    tile('b').focus();
    const down = await fireEvent.keyDown(tile('b'), { key: 'ArrowDown' });
    expect(down).toBe(false);
    expect(document.activeElement).toBe(tile('e'));
    await fireEvent.keyDown(tile('e'), { key: 'ArrowUp' });
    expect(document.activeElement).toBe(tile('c'));
  });

  it('leaves the arrows to the page while no photo is focused', async () => {
    setup({});
    drawGrid();
    const down = await fireEvent.keyDown(document.body, { key: 'ArrowDown' });
    expect(down).toBe(true);
    expect(document.activeElement).toBe(document.body);
  });

  it('goes on past the row when the row beyond is not drawn yet', async () => {
    const { timelineManager, scrollToAsset } = setup({ earlier: asset('f') });
    const tile = drawGrid();
    tile('d').focus();
    await fireEvent.keyDown(tile('d'), { key: 'ArrowDown' });
    // the photo after the row's last (e), as → would reach it, which loads its month
    await vi.waitFor(() => expect(scrollToAsset).toHaveBeenCalledWith(asset('f')));
    expect(timelineManager.getEarlierAsset).toHaveBeenCalledWith({ id: 'e' }, 'asset');
  });

  it('goes to the first photo on Home and the last on End', async () => {
    const all = [asset('a'), asset('b'), asset('e')];
    const { scrollToAsset } = setup({ all });
    const tile = drawGrid();
    tile('b').focus();
    await fireEvent.keyDown(tile('b'), { key: 'End' });
    await vi.waitFor(() => expect(document.activeElement).toBe(tile('e')));
    await fireEvent.keyDown(tile('e'), { key: 'Home' });
    await vi.waitFor(() => expect(document.activeElement).toBe(tile('a')));
    expect(scrollToAsset).toHaveBeenCalledTimes(2);
  });
});

// Local Omarchy layer: O opens the Years overview and goes back, where the page offers the overviews
describe('TimelineKeyboardActions: O, the Years overview and back', () => {
  const setup = (grouping: TimelineGrouping, onGrouping?: (grouping: TimelineGrouping) => void, selected = false) => {
    const timelineManager = { isInitialized: true, months: [{}] } as unknown as TimelineManager;
    const assetInteraction = { selectionActive: selected, assets: [] } as unknown as AssetMultiSelectManager;
    render(TimelineKeyboardActions, {
      timelineManager,
      assetInteraction,
      scrollToAsset: () => false,
      grouping,
      onGrouping,
    });
  };

  beforeEach(() => {
    vi.clearAllMocks();
    document.body.replaceChildren();
  });

  it('opens the Years overview from the photos', async () => {
    const onGrouping = vi.fn();
    setup('day', onGrouping);
    await fireEvent.keyDown(document, { key: 'o' });
    expect(onGrouping).toHaveBeenCalledWith('year');
  });

  it.each(['year', 'month'] as const)('goes back to the photos from the %s overview', async (grouping) => {
    const onGrouping = vi.fn();
    setup(grouping, onGrouping);
    await fireEvent.keyDown(document, { key: 'O' });
    expect(onGrouping).toHaveBeenCalledWith('day');
  });

  it('waits while photos are selected', async () => {
    const onGrouping = vi.fn();
    setup('day', onGrouping, true);
    await fireEvent.keyDown(document, { key: 'o' });
    expect(onGrouping).not.toHaveBeenCalled();
  });

  it('leaves Ctrl+O and Shift+O alone', async () => {
    const onGrouping = vi.fn();
    setup('day', onGrouping);
    await fireEvent.keyDown(document, { key: 'o', ctrlKey: true });
    await fireEvent.keyDown(document, { key: 'O', shiftKey: true });
    expect(onGrouping).not.toHaveBeenCalled();
  });
});

// Local Omarchy layer: Shift+P pins/unpins selected photos or the photo under pointer/focus to the top of an album
describe('TimelineKeyboardActions: Shift+P, pin to album top', () => {
  const mine = { id: 'mine', ownerId: 'me', visibility: 'timeline' } as TimelineAsset;
  const theirs = { id: 'theirs', ownerId: 'partner', visibility: 'timeline' } as TimelineAsset;
  const editableAlbum = {
    id: 'album-1',
    albumUsers: [{ user: { id: 'me' }, role: AlbumUserRole.Owner }],
  } as AlbumResponseDto;
  const viewerAlbum = {
    id: 'album-2',
    albumUsers: [{ user: { id: 'me' }, role: AlbumUserRole.Viewer }],
  } as AlbumResponseDto;

  const setup = ({
    selected = [] as TimelineAsset[],
    album = editableAlbum as AlbumResponseDto | null,
    isSelectionMode = false,
    loadedAssets = [mine, theirs],
    leadingAssetIds = undefined as string[] | undefined,
    fallbackAssetFor = undefined as ((id: string) => TimelineAsset | undefined) | undefined,
  } = {}) => {
    const timelineManager = {
      isInitialized: true,
      months: [{ isLoaded: true, assetsIterator: () => loadedAssets[Symbol.iterator](), timelineDays: [] }],
      getTimelineMonthByAssetId: (id: string) => ({
        findAssetById: () => loadedAssets.find((asset) => asset.id === id),
      }),
      update: vi.fn(),
      scrollTo: vi.fn(),
    } as unknown as TimelineManager;
    const assetInteraction = {
      selectionActive: selected.length > 0,
      assets: selected,
      getOwnedAssets: () => selected.filter((asset) => asset.ownerId === 'me'),
      clear: vi.fn(),
      selectAsset: vi.fn(),
      selectAssets: vi.fn(),
      addGroupToMultiselectGroup: vi.fn(),
      selectAll: false,
    } as unknown as AssetMultiSelectManager;
    const rendered = render(TimelineKeyboardActions, {
      timelineManager,
      assetInteraction,
      scrollToAsset: () => false,
      album,
      isSelectionMode,
      leadingAssetIds,
      fallbackAssetFor,
    });
    return { assetInteraction, unmount: rendered.unmount };
  };

  const focusTile = (id: string) => {
    const tile = document.createElement('div');
    tile.dataset.asset = id;
    tile.dataset.thumbnailFocusContainer = '';
    tile.tabIndex = 0;
    document.body.append(tile);
    tile.focus();
    return tile;
  };

  beforeEach(() => {
    vi.clearAllMocks();
    albumPinsMock.toggle.mockResolvedValue(true);
    albumPinsMock.has.mockReturnValue(false);
    document.body.replaceChildren();
  });

  it('pins or unpins the selected owned photos on Shift+P and clears the selection', async () => {
    const { assetInteraction } = setup({ selected: [mine, theirs] });
    await fireEvent.keyDown(document, { key: 'P', shiftKey: true });
    await vi.waitFor(() => expect(albumPinsMock.toggle).toHaveBeenCalledWith('album-1', ['mine']));
    await vi.waitFor(() => expect(assetInteraction.clear).toHaveBeenCalled());
  });

  it('pins or unpins the focused owned photo on Shift+P when nothing is selected', async () => {
    setup();
    await fireEvent.keyDown(focusTile('mine'), { key: 'P', shiftKey: true });
    await vi.waitFor(() => expect(albumPinsMock.toggle).toHaveBeenCalledWith('album-1', ['mine']));
  });

  it('unpins a focused tile from the top Pinned strip even before its month loads in the timeline', async () => {
    albumPinsMock.has.mockImplementation((albumId: string, id: string) => albumId === 'album-1' && id === 'unloaded');
    setup({ loadedAssets: [] });
    await fireEvent.keyDown(focusTile('unloaded'), { key: 'P', shiftKey: true });
    await vi.waitFor(() => expect(albumPinsMock.toggle).toHaveBeenCalledWith('album-1', ['unloaded']));
  });

  it('ignores non-owned photos, viewer-only albums, non-album timelines, and picker selection mode', async () => {
    const first = setup();
    await fireEvent.keyDown(focusTile('theirs'), { key: 'P', shiftKey: true });
    expect(albumPinsMock.toggle).not.toHaveBeenCalled();
    first.unmount();

    document.body.replaceChildren();
    const second = setup({ album: viewerAlbum });
    await fireEvent.keyDown(focusTile('mine'), { key: 'P', shiftKey: true });
    expect(albumPinsMock.toggle).not.toHaveBeenCalled();
    second.unmount();

    document.body.replaceChildren();
    const third = setup({ album: null });
    await fireEvent.keyDown(focusTile('mine'), { key: 'P', shiftKey: true });
    expect(albumPinsMock.toggle).not.toHaveBeenCalled();
    third.unmount();

    document.body.replaceChildren();
    const fourth = setup({ isSelectionMode: true });
    await fireEvent.keyDown(focusTile('mine'), { key: 'P', shiftKey: true });
    expect(albumPinsMock.toggle).not.toHaveBeenCalled();
    fourth.unmount();
  });

  it('opens the Villa quick-mover on Shift+V for the focused photo or selection and clears selection on move', async () => {
    openVillaMoveModalMock.mockResolvedValue({
      albumId: 'sub-1',
      albumName: 'Construction',
      archived: [],
      removed: ['mine'],
    });
    const { assetInteraction } = setup({
      selected: [mine],
      album: { id: villa.albumId, albumUsers: [] } as unknown as AlbumResponseDto,
    });
    await fireEvent.keyDown(document.body, { key: 'V', shiftKey: true });
    await vi.waitFor(() => expect(openVillaMoveModalMock).toHaveBeenCalledWith([mine], { fromAlbumId: villa.albumId }));
    expect(assetInteraction.clear).toHaveBeenCalled();
  });

  it('resolves leading pinned tiles via fallbackAssetFor for Ctrl+A and focused Villa shortcuts', async () => {
    const pinned = { id: 'pinned-1', ownerId: 'me', visibility: 'timeline' } as TimelineAsset;
    openVillaMoveModalMock.mockResolvedValue({
      albumId: 'sub-1',
      albumName: 'Construction',
      archived: [],
      removed: ['pinned-1'],
    });
    const { assetInteraction } = setup({
      loadedAssets: [],
      album: { id: villa.albumId, albumUsers: [] } as unknown as AlbumResponseDto,
      leadingAssetIds: ['pinned-1'],
      fallbackAssetFor: (id) => (id === 'pinned-1' ? pinned : undefined),
    });

    await fireEvent.keyDown(focusTile('pinned-1'), { key: 'V', shiftKey: true });
    await vi.waitFor(() =>
      expect(openVillaMoveModalMock).toHaveBeenCalledWith([pinned], { fromAlbumId: villa.albumId }),
    );

    await fireEvent.keyDown(document.body, { key: 'a', ctrlKey: true });
    await vi.waitFor(() => expect(assetInteraction.selectAssets).toHaveBeenCalledWith([pinned]));
  });
});
