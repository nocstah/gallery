import { isMarqueeActive, marqueeSelect } from '#lib/actions/marquee-select.ts';
import type { AssetMultiSelectManager } from '#lib/managers/asset-multi-select-manager.svelte.ts';
import { SPRING_MS, dropSpring, dropTarget, sidebarDrop } from '#lib/managers/sidebar-drop.svelte.ts';
import type { TimelineAsset } from '#lib/managers/timeline-manager/types.ts';

// Local Omarchy layer: drag any photo directly onto another to stack them (cover = drop target) or onto the sidebar /
// on-page drop zone (Villa sub-albums); Shift+drag anywhere (or plain drag from empty space) draws a selection box.
// happy-dom has no layout, so the test says what is under the pointer.
const mocks = vi.hoisted(() => ({ handleStack: vi.fn(), dropOn: vi.fn() }));
vi.mock('#lib/services/stack.service.ts', () => ({ handleStack: mocks.handleStack }));
vi.mock('#lib/services/sidebar-drop.service.ts', () => ({ dropOn: mocks.dropOn }));

const tile = (grid: HTMLElement, id: string, rect?: { x: number; y: number; width: number; height: number }) => {
  const node = document.createElement('div');
  node.dataset.thumbnailFocusContainer = '';
  node.dataset.asset = id;
  if (rect) {
    node.getBoundingClientRect = () => DOMRect.fromRect(rect);
  }
  grid.append(node);
  return node;
};

const pointer = (
  target: EventTarget,
  type: string,
  x: number,
  y: number,
  modifiers: { shiftKey?: boolean; ctrlKey?: boolean; metaKey?: boolean } = {},
) =>
  target.dispatchEvent(
    new (globalThis.PointerEvent ?? MouseEvent)(type, {
      bubbles: true,
      button: 0,
      clientX: x,
      clientY: y,
      ...modifiers,
    }),
  );

const makeInteraction = (initial: TimelineAsset[] = []) => {
  const map = new Map(initial.map((asset) => [asset.id, asset]));
  const clearCandidates = vi.fn();
  const setAssetSelectionStart = vi.fn();
  const interaction = {
    get assets() {
      return Array.from(map.values());
    },
    hasSelectedAsset: (id: string) => map.has(id),
    selectAsset: vi.fn((asset: TimelineAsset) => {
      map.set(asset.id, asset);
    }),
    removeAssetFromMultiselectGroup: vi.fn((id: string) => {
      map.delete(id);
    }),
    clear: vi.fn(() => {
      map.clear();
    }),
    clearCandidates,
    setAssetSelectionStart,
  };
  return { interaction: interaction as unknown as AssetMultiSelectManager, raw: interaction, map };
};

describe('marqueeSelect drag to stack', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    mocks.handleStack.mockReset();
    if (!globalThis.CSS?.escape) {
      vi.stubGlobal('CSS', { escape: (value: string) => value });
    }
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    document.body.replaceChildren();
  });

  it('immediately lifts and stacks a dragged photo without waiting for a hold delay', async () => {
    const grid = document.createElement('div');
    document.body.append(grid);
    const carried = tile(grid, 'carried');
    const target = tile(grid, 'target');
    document.elementsFromPoint = () => [target];
    const action = marqueeSelect(grid, {
      assetInteraction: makeInteraction().interaction,
      enabled: true,
      assetFor: (id) => ({ id }) as TimelineAsset,
    });

    pointer(carried, 'pointerdown', 10, 10);
    pointer(globalThis, 'pointermove', 60, 60);
    expect(document.querySelector('.ws-drag-ghost')).not.toBeNull();
    expect(document.querySelector('.ws-drag-label')?.textContent).toBe('stack');
    pointer(globalThis, 'pointerup', 60, 60);

    await vi.waitFor(() => expect(mocks.handleStack).toHaveBeenCalledWith(['target', 'carried']));
    action.destroy();
  });

  it('leaves a plain click untouched when the pointer does not cross the drag threshold', () => {
    const grid = document.createElement('div');
    document.body.append(grid);
    const photo = tile(grid, 'photo');
    const onClick = vi.fn();
    photo.addEventListener('click', onClick);
    const action = marqueeSelect(grid, {
      assetInteraction: makeInteraction().interaction,
      enabled: true,
      assetFor: (id) => ({ id }) as TimelineAsset,
    });

    pointer(photo, 'pointerdown', 10, 10);
    pointer(globalThis, 'pointermove', 12, 12);
    pointer(globalThis, 'pointerup', 12, 12);
    photo.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));

    expect(document.querySelector('.ws-drag-ghost')).toBeNull();
    expect(document.querySelector('.ws-marquee')).toBeNull();
    expect(onClick).toHaveBeenCalledTimes(1);
    action.destroy();
  });
});

describe('marqueeSelect carrying photos to the sidebar', () => {
  let grid: HTMLElement;
  let nav: HTMLElement;
  let panel: HTMLElement;

  // a grid without stacking (search results, folders), beside the sidebar
  const start = (interaction = makeInteraction().interaction) =>
    marqueeSelect(grid, {
      assetInteraction: interaction,
      enabled: true,
      assetFor: (id) => ({ id }) as TimelineAsset,
      stacking: false,
    });

  const albumRow = () => {
    const row = document.createElement('div');
    panel.append(row);
    dropTarget(row, { kind: 'album', id: 'bali', name: 'Bali', writable: true });
    return row;
  };

  beforeEach(() => {
    vi.useFakeTimers();
    mocks.dropOn.mockReset();
    mocks.handleStack.mockReset();
    if (!globalThis.CSS?.escape) {
      vi.stubGlobal('CSS', { escape: (value: string) => value });
    }
    nav = document.createElement('nav');
    nav.id = 'sidebar';
    nav.dataset.layout = 'expanded';
    panel = document.createElement('div');
    panel.dataset.testid = 'sidebar-panel';
    nav.append(panel);
    grid = document.createElement('div');
    document.body.append(nav, grid);
  });

  afterEach(() => {
    sidebarDrop.end();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    document.body.replaceChildren();
  });

  it('lifts an unselected photo immediately off a grid without stacking and drops it into an album row', async () => {
    const carried = tile(grid, 'carried');
    const row = albumRow();
    document.elementsFromPoint = () => [row];
    const action = start();

    pointer(carried, 'pointerdown', 10, 10);
    pointer(globalThis, 'pointermove', 60, 60);
    expect(document.querySelector('.ws-drag-ghost')).not.toBeNull();
    expect(row.dataset.dropTarget).toBeDefined();
    expect(document.querySelector('.ws-drag-label')?.textContent).toBe('drop_add_to');
    pointer(globalThis, 'pointerup', 60, 60);

    await vi.waitFor(() =>
      expect(mocks.dropOn).toHaveBeenCalledWith(
        expect.objectContaining({ kind: 'album', id: 'bali' }),
        expect.objectContaining({ ids: ['carried'] }),
      ),
    );
    expect(sidebarDrop.carrying).toBeUndefined();
    action.destroy();
  });

  it('carries the whole selection when dragging any selected photo', async () => {
    const { interaction } = makeInteraction([{ id: 'p1' } as TimelineAsset, { id: 'p2' } as TimelineAsset]);
    const p1 = tile(grid, 'p1');
    const row = albumRow();
    document.elementsFromPoint = () => [row];
    const action = start(interaction);

    pointer(p1, 'pointerdown', 10, 10);
    pointer(globalThis, 'pointermove', 40, 40);
    expect(document.querySelector('.ws-drag-ghost.is-multi')).not.toBeNull();
    expect(document.querySelector('.ws-drag-count')?.textContent).toBe('2');
    pointer(globalThis, 'pointerup', 40, 40);

    await vi.waitFor(() =>
      expect(mocks.dropOn).toHaveBeenCalledWith(
        expect.objectContaining({ kind: 'album', id: 'bali' }),
        expect.objectContaining({ ids: ['p1', 'p2'] }),
      ),
    );
    action.destroy();
  });

  it('does nothing when it is dropped on another photo there', async () => {
    const carried = tile(grid, 'carried');
    const other = tile(grid, 'other');
    document.elementsFromPoint = () => [other];
    const action = start();

    pointer(carried, 'pointerdown', 10, 10);
    pointer(globalThis, 'pointermove', 60, 60);
    expect(other.dataset.dropTarget).toBeUndefined();
    pointer(globalThis, 'pointerup', 60, 60);

    await vi.advanceTimersByTimeAsync(50);
    expect(mocks.handleStack).not.toHaveBeenCalled();
    expect(mocks.dropOn).not.toHaveBeenCalled();
    action.destroy();
  });

  it('puts the photo back on Escape and closes the folder it sprang open', () => {
    const carried = tile(grid, 'carried');
    const head = document.createElement('div');
    panel.append(head);
    const state = { open: false };
    const spring = {
      isOpen: () => state.open,
      open: vi.fn(() => (state.open = true)),
      close: vi.fn(() => (state.open = false)),
    };
    dropSpring(head, spring);
    document.elementsFromPoint = () => [head];
    const action = start();

    pointer(carried, 'pointerdown', 10, 10);
    pointer(globalThis, 'pointermove', 60, 60);
    vi.advanceTimersByTime(SPRING_MS);
    expect(spring.open).toHaveBeenCalledTimes(1);

    dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
    expect(spring.close).toHaveBeenCalledTimes(1);
    expect(sidebarDrop.carrying).toBeUndefined();
    pointer(globalThis, 'pointerup', 60, 60);
    expect(mocks.dropOn).not.toHaveBeenCalled();
    action.destroy();
  });

  it('falls back to marquee selection on a grid without stacking while the sidebar is hidden', () => {
    nav.dataset.layout = 'overlay';
    const carried = tile(grid, 'carried', { x: 10, y: 10, width: 60, height: 60 });
    grid.getBoundingClientRect = () => DOMRect.fromRect({ x: 0, y: 0, width: 400, height: 400 });
    const { interaction } = makeInteraction();
    const action = start(interaction);

    pointer(carried, 'pointerdown', 20, 20);
    pointer(globalThis, 'pointermove', 80, 80);
    expect(document.querySelector('.ws-drag-ghost')).toBeNull();
    expect(document.querySelector('.ws-marquee')).not.toBeNull();
    pointer(globalThis, 'pointerup', 80, 80);
    action.destroy();
  });

  it('drops onto an on-page drop zone card (such as Villa sub-albums) even when the sidebar is hidden', async () => {
    nav.dataset.layout = 'overlay';
    const zone = document.createElement('section');
    zone.dataset.dropZone = '';
    const card = document.createElement('div');
    zone.append(card);
    document.body.append(zone);
    dropTarget(card, { kind: 'album', id: 'construction', name: 'Construction', writable: true });

    const carried = tile(grid, 'carried');
    document.elementsFromPoint = () => [card];
    const action = start();

    pointer(carried, 'pointerdown', 10, 10);
    pointer(globalThis, 'pointermove', 60, 60);
    expect(card.dataset.dropTarget).toBeDefined();
    pointer(globalThis, 'pointerup', 60, 60);

    await vi.waitFor(() =>
      expect(mocks.dropOn).toHaveBeenCalledWith(
        expect.objectContaining({ kind: 'album', id: 'construction' }),
        expect.objectContaining({ ids: ['carried'] }),
      ),
    );
    action.destroy();
  });

  it('does not block native HTML5 dragging on explicit draggable cards inside the grid', () => {
    const zone = document.createElement('section');
    zone.dataset.dropZone = '';
    const card = document.createElement('div');
    card.setAttribute('draggable', 'true');
    zone.append(card);
    grid.append(zone);
    const photo = tile(grid, 'p1');
    const action = start();

    const cardDrag = new Event('dragstart', { bubbles: true, cancelable: true });
    card.dispatchEvent(cardDrag);
    expect(cardDrag.defaultPrevented).toBe(false);

    const tileDrag = new Event('dragstart', { bubbles: true, cancelable: true });
    photo.dispatchEvent(tileDrag);
    expect(tileDrag.defaultPrevented).toBe(true);
    action.destroy();
  });
});

describe('marqueeSelect Shift+drag and marquee selection', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    if (!globalThis.CSS?.escape) {
      vi.stubGlobal('CSS', { escape: (value: string) => value });
    }
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    document.body.replaceChildren();
  });

  it('starts an additive marquee box when Shift+dragging directly on a photo', () => {
    const grid = document.createElement('div');
    document.body.append(grid);
    grid.getBoundingClientRect = () => DOMRect.fromRect({ x: 0, y: 0, width: 400, height: 400 });

    const existing = { id: 'existing' } as TimelineAsset;
    const t1 = tile(grid, 'a', { x: 20, y: 20, width: 50, height: 50 });
    tile(grid, 'b', { x: 80, y: 20, width: 50, height: 50 });

    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      frames.push(cb);
      return frames.length;
    });
    vi.stubGlobal('cancelAnimationFrame', vi.fn());

    const { interaction, raw, map } = makeInteraction([existing]);
    const action = marqueeSelect(grid, {
      assetInteraction: interaction,
      enabled: true,
      assetFor: (id) => ({ id }) as TimelineAsset,
    });

    pointer(t1, 'pointerdown', 30, 30, { shiftKey: true });
    pointer(globalThis, 'pointermove', 110, 60, { shiftKey: true });

    expect(document.querySelector('.ws-drag-ghost')).toBeNull();
    expect(document.querySelector('.ws-marquee')).not.toBeNull();
    expect(isMarqueeActive()).toBe(true);
    expect(raw.clearCandidates).toHaveBeenCalledTimes(1);
    expect(raw.clear).not.toHaveBeenCalled();

    frames.shift()!(16);
    expect([...map.keys()]).toEqual(['existing', 'a', 'b']);

    pointer(globalThis, 'pointerup', 110, 60, { shiftKey: true });
    expect(isMarqueeActive()).toBe(false);
    expect(raw.setAssetSelectionStart).toHaveBeenCalledWith({ id: 'b' });
    action.destroy();
  });

  it('reverts newly added tiles when Escape cancels an active marquee drag', () => {
    const grid = document.createElement('div');
    document.body.append(grid);
    grid.getBoundingClientRect = () => DOMRect.fromRect({ x: 0, y: 0, width: 400, height: 400 });

    const existing = { id: 'existing' } as TimelineAsset;
    const t1 = tile(grid, 'a', { x: 20, y: 20, width: 50, height: 50 });

    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      frames.push(cb);
      return frames.length;
    });
    vi.stubGlobal('cancelAnimationFrame', vi.fn());

    const { interaction, map } = makeInteraction([existing]);
    const action = marqueeSelect(grid, {
      assetInteraction: interaction,
      enabled: true,
      assetFor: (id) => ({ id }) as TimelineAsset,
    });

    pointer(t1, 'pointerdown', 25, 25, { shiftKey: true });
    pointer(globalThis, 'pointermove', 65, 65, { shiftKey: true });
    frames.shift()!(16);
    expect([...map.keys()]).toEqual(['existing', 'a']);

    dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
    expect([...map.keys()]).toEqual(['existing']);
    expect(document.querySelector('.ws-marquee')).toBeNull();
    expect(isMarqueeActive()).toBe(false);
    action.destroy();
  });

  it('uses plain drag for marquee selection and skips locked tiles when draggable is false', () => {
    const grid = document.createElement('div');
    document.body.append(grid);
    grid.getBoundingClientRect = () => DOMRect.fromRect({ x: 0, y: 0, width: 400, height: 400 });

    const t1 = tile(grid, 'a', { x: 20, y: 20, width: 50, height: 50 });
    tile(grid, 'locked', { x: 80, y: 20, width: 50, height: 50 });

    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      frames.push(cb);
      return frames.length;
    });
    vi.stubGlobal('cancelAnimationFrame', vi.fn());

    const { interaction, map } = makeInteraction();
    const action = marqueeSelect(grid, {
      assetInteraction: interaction,
      enabled: true,
      draggable: false,
      assetFor: (id) => ({ id }) as TimelineAsset,
      locked: (id) => id === 'locked',
    });

    pointer(t1, 'pointerdown', 25, 25);
    pointer(globalThis, 'pointermove', 120, 60);
    expect(document.querySelector('.ws-drag-ghost')).toBeNull();
    expect(document.querySelector('.ws-marquee')).not.toBeNull();

    frames.shift()!(16);
    expect([...map.keys()]).toEqual(['a']);

    pointer(globalThis, 'pointerup', 120, 60);
    action.destroy();
  });

  it('completes all tile layout reads before writing marquee box styles and skips idle frames', () => {
    const grid = document.createElement('div');
    document.body.append(grid);
    grid.getBoundingClientRect = () => DOMRect.fromRect({ x: 0, y: 0, width: 400, height: 400 });

    const events: string[] = [];
    const t1 = tile(grid, 'a');
    const t2 = tile(grid, 'b');
    let box: HTMLDivElement | null = null;
    t1.getBoundingClientRect = () => {
      events.push(`read:a:boxLeft=${box?.style.left ?? ''}`);
      return DOMRect.fromRect({ x: 20, y: 20, width: 50, height: 50 });
    };
    t2.getBoundingClientRect = () => {
      events.push(`read:b:boxLeft=${box?.style.left ?? ''}`);
      return DOMRect.fromRect({ x: 200, y: 200, width: 50, height: 50 });
    };

    const selected = new Set<string>();
    const action = marqueeSelect(grid, {
      assetInteraction: {
        assets: [],
        clear: () => selected.clear(),
        hasSelectedAsset: (id: string) => selected.has(id),
        selectAsset: (asset: TimelineAsset) => {
          events.push(`select:${asset.id}:boxLeft=${box?.style.left ?? ''}`);
          selected.add(asset.id);
        },
        removeAssetFromMultiselectGroup: (id: string) => selected.delete(id),
        setAssetSelectionStart: vi.fn(),
      } as unknown as AssetMultiSelectManager,
      enabled: true,
      assetFor: (id) => ({ id }) as TimelineAsset,
    });

    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      frames.push(cb);
      return frames.length;
    });
    vi.stubGlobal('cancelAnimationFrame', vi.fn());

    pointer(grid, 'pointerdown', 10, 10);
    pointer(globalThis, 'pointermove', 80, 80);

    box = document.querySelector<HTMLDivElement>('.ws-marquee');
    expect(box).not.toBeNull();

    // Run first rAF frame: all reads must happen before box style writes and selection mutations
    frames.shift()!(16);
    expect(events).toEqual(['read:a:boxLeft=', 'read:b:boxLeft=', 'select:a:boxLeft=10px']);
    expect(box!.style.width).toBe('70px');
    expect(box!.style.height).toBe('70px');

    // Run an idle rAF frame (pointer has not moved, no scroll): zero reads or writes
    events.length = 0;
    frames.shift()!(32);
    expect(events).toEqual([]);

    pointer(globalThis, 'pointerup', 80, 80);
    action.destroy();
  });
});
