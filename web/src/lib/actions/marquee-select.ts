// Local Omarchy layer: direct photo dragging and Shift+drag (or empty-space drag) marquee selection on the timeline
// and every other photo grid (search results, folders: GalleryViewer).
//
//   drag on a photo             lifts the photo right away (with the rest of the selection, when it is part of one).
//                               Drop it on another photo to stack them there (the timeline only: the drop target
//                               becomes the cover, and stacks either side already heads fold in), or on the sidebar /
//                               an on-page drop zone (Villa sub-albums), into an album, To do, Villa, QR, a Space or
//                               a new album (managers/sidebar-drop). The carried photo says what a drop would do. Esc
//                               or an empty drop puts it back. Where dragging is off (`draggable: false`, e.g. photo
//                               pickers) or nowhere can take it (no stacking, no sidebar or drop zone on screen),
//                               dragging falls back to the selection box.
//   Shift+drag (or Ctrl/Cmd)    draws a selection box anywhere on the grid, even starting on a photo. Every tile it
//                               touches is selected live, and tiles it leaves again are released. Adds to any existing
//                               selection.
//   drag from empty space       draws a selection box and replaces the current selection.
//   click                       opens the photo (or toggles selection when a selection is active / Shift is held).
//
// Dragging near the top or bottom edge scrolls the grid (or the page or pane it scrolls in: `scroller`), or the
// sidebar while over it. Only rendered tiles can be hit, so tiles that scroll out of view keep whatever state the box
// gave them. Touch keeps Immich's own long-press (Thumbnail.svelte skips mouse and pen holds inside
// [data-ws-gestures]).
import type { AssetMultiSelectManager } from '#lib/managers/asset-multi-select-manager.svelte.ts';
import { sidebarDrop, sourceOf, type Offer } from '#lib/managers/sidebar-drop.svelte.ts';
import type { TimelineAsset } from '#lib/managers/timeline-manager/types.ts';
import type { DropResult } from '#lib/services/sidebar-drop.service.ts';
import { clearActiveTileLifts } from '#lib/utils/tile-lift.ts';
import { t } from 'svelte-i18n';
import { get } from 'svelte/store';

type Options = {
  assetInteraction: AssetMultiSelectManager;
  enabled: boolean;
  /** the photo a tile shows, by its id; a tile it can't name is left alone */
  assetFor: (id: string) => TimelineAsset | undefined;
  /** photos that may not be picked or dragged (those already in the album being added to) */
  locked?: (id: string) => boolean;
  /** drag a photo onto another to stack them (the timeline, the default); elsewhere photos only go to the sidebar or
  an on-page drop zone */
  stacking?: boolean;
  /** whether plain dragging a photo lifts it (true by default; false in photo pickers where plain drag box-selects) */
  draggable?: boolean;
  /** what scrolls, when it is not the grid itself: the pane the grid sits in, or null for the page */
  scroller?: HTMLElement | null;
  /** a drop on the sidebar is done: the photos To do, Villa or QR took out of view leave the grid */
  onSidebarDrop?: (result: DropResult) => void;
};
type Phase = 'idle' | 'pressed' | 'marquee' | 'dragging';
type Box = { x: number; y: number; w: number; h: number };

const TILE = '[data-thumbnail-focus-container][data-asset]';
const INTERACTIVE =
  'button, input, textarea, select, [contenteditable="true"], [role="checkbox"], .ws-stack-badge, [data-drop-zone], [draggable="true"]';
const THRESHOLD = 6;
const EDGE = 56;
const GHOST_SIZE = 104; // longest side of the carried photo
const LABEL_ROOM = 60; // what the carried photo says, under it (two lines)
const SETTLE = 180;

let activeMarqueeCount = 0;

/** True while a marquee selection box is actively being dragged (suppresses Shift-hover range preview). */
export const isMarqueeActive = () => activeMarqueeCount > 0;

const tileFor = (grid: HTMLElement, id: string) =>
  grid.querySelector<HTMLElement>(`[data-thumbnail-focus-container][data-asset="${CSS.escape(id)}"]`) ?? undefined;
const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

export const marqueeSelect = (grid: HTMLElement, initial: Options) => {
  let options = initial;
  let phase: Phase = 'idle';
  let start: { x: number; y: number } | undefined; // in grid content coordinates
  let press = { x: 0, y: 0 }; // client coordinates
  let pointer = { x: 0, y: 0 }; // client coordinates
  let startTile: HTMLElement | undefined;
  let frame = 0;
  // marquee
  let marqueeModifier = false;
  let additive = false;
  let marqueeCounted = false;
  let before = new Set<string>();
  let touched = new Set<string>();
  let lastTouchedAsset: TimelineAsset | undefined;
  let box: HTMLDivElement | undefined;
  let cachedView: DOMRect | undefined;
  let cachedGridRect: DOMRect | undefined;
  let gridRectDirty = true;
  let lastMarqueePointer: { x: number; y: number } | undefined;
  // lift and drag
  let dragIds: string[] = [];
  let carried: TimelineAsset[] = []; // the lifted photos as the grid knows them, for the sidebar
  let fromSelection = false; // the selection travels, so it goes once a drop has used it up
  let ghost: HTMLDivElement | undefined;
  let label: HTMLSpanElement | undefined; // what a drop here would do, under the carried photo
  let home: Box | undefined; // where the lifted photo sits in the grid
  let dropTarget: HTMLElement | undefined;
  let scrolling: EventTarget | undefined; // what scrolls under a press, for its listener

  const sync = () => grid.toggleAttribute('data-ws-gestures', options.enabled);

  // a grid that scrolls itself (the timeline) adds its scroll offset; one inside a pane or the page moves with it
  const toContent = (x: number, y: number) => {
    const r = grid.getBoundingClientRect();
    return { x: x - r.left + grid.scrollLeft, y: y - r.top + grid.scrollTop };
  };

  /** the element that scrolls: the grid, the pane it sits in, or null for the page */
  const scrollerOf = () => (options.scroller === undefined ? grid : options.scroller);
  /** the part of the grid on screen: the scroller's box, or the window */
  const visible = () => scrollerOf()?.getBoundingClientRect() ?? new DOMRect(0, 0, innerWidth, innerHeight);
  const scrollBy = (top: number) => (scrollerOf() ?? document.scrollingElement)?.scrollBy(0, top);

  const autoScroll = (rect = cachedView ?? visible()) => {
    if (pointer.y < rect.top + EDGE) {
      scrollBy(-Math.ceil((rect.top + EDGE - pointer.y) / 3));
      gridRectDirty = true;
      return true;
    }
    if (pointer.y > rect.bottom - EDGE) {
      scrollBy(Math.ceil((pointer.y - (rect.bottom - EDGE)) / 3));
      gridRectDirty = true;
      return true;
    }
    return false;
  };

  const onResize = () => {
    cachedView = undefined;
    cachedGridRect = undefined;
    gridRectDirty = true;
  };

  // ---- marquee ----

  const beginMarquee = () => {
    phase = 'marquee';
    if (!marqueeCounted) {
      activeMarqueeCount++;
      marqueeCounted = true;
    }
    options.assetInteraction.clearCandidates?.();
    if (!additive) {
      options.assetInteraction.clear();
    }
    before = new Set(options.assetInteraction.assets.map((asset) => asset.id));
    touched = new Set();
    lastTouchedAsset = undefined;
    cachedView = visible();
    cachedGridRect = undefined;
    gridRectDirty = true;
    lastMarqueePointer = undefined;
    window.addEventListener('resize', onResize, { passive: true });
    addEventListener('keydown', onKey, { capture: true });
    box = document.createElement('div');
    box.className = 'ws-marquee';
    document.body.append(box);
    document.body.classList.add('ws-marquee-active');
    clearActiveTileLifts();
    frame = requestAnimationFrame(marqueeFrame);
  };

  const marqueeFrame = () => {
    if (!start || !box) {
      return;
    }
    const view = (cachedView ??= visible());
    const scrolled = autoScroll(view);
    if (
      !scrolled &&
      !gridRectDirty &&
      lastMarqueePointer &&
      lastMarqueePointer.x === pointer.x &&
      lastMarqueePointer.y === pointer.y
    ) {
      frame = requestAnimationFrame(marqueeFrame);
      return;
    }
    lastMarqueePointer = { x: pointer.x, y: pointer.y };

    // Read all layout metrics before writing box styles or mutating tile selection state so the
    // browser never flushes a forced synchronous reflow mid-frame.
    const gridRect =
      cachedGridRect && !gridRectDirty ? cachedGridRect : (cachedGridRect = grid.getBoundingClientRect());
    gridRectDirty = false;
    const originX = gridRect.left - grid.scrollLeft;
    const originY = gridRect.top - grid.scrollTop;
    const endX = pointer.x - originX;
    const endY = pointer.y - originY;
    const left = Math.min(start.x, endX);
    const top = Math.min(start.y, endY);
    const right = Math.max(start.x, endX);
    const bottom = Math.max(start.y, endY);

    const tileRects: Array<{ id: string; left: number; top: number; width: number; height: number }> = [];
    for (const tile of grid.querySelectorAll<HTMLElement>(TILE)) {
      const id = tile.dataset.asset!;
      const t = tile.getBoundingClientRect();
      tileRects.push({
        id,
        left: t.left - originX,
        top: t.top - originY,
        width: t.width,
        height: t.height,
      });
    }

    // draw in client space, cut to what is on screen
    const clampedTop = Math.max(top + originY, view.top);
    box.style.left = `${left + originX}px`;
    box.style.top = `${clampedTop}px`;
    box.style.width = `${right - left}px`;
    box.style.height = `${Math.max(0, Math.min(bottom + originY, view.bottom) - clampedTop)}px`;

    for (const tile of tileRects) {
      const hit =
        tile.left < right && tile.left + tile.width > left && tile.top < bottom && tile.top + tile.height > top;
      const selected = options.assetInteraction.hasSelectedAsset(tile.id);
      if (hit && !selected) {
        const asset = options.assetFor(tile.id);
        if (asset && !options.locked?.(tile.id)) {
          options.assetInteraction.selectAsset(asset);
          touched.add(tile.id);
          lastTouchedAsset = asset;
        }
      } else if (!hit && selected && touched.has(tile.id) && !before.has(tile.id)) {
        options.assetInteraction.removeAssetFromMultiselectGroup(tile.id);
        touched.delete(tile.id);
      }
    }
    frame = requestAnimationFrame(marqueeFrame);
  };

  // ---- lift and drag ----

  const canDragTile = (id: string | undefined): id is string =>
    !!id &&
    options.draggable !== false &&
    !options.locked?.(id) &&
    (options.stacking !== false || sidebarDrop.available());

  const lift = (): boolean => {
    if (phase !== 'pressed' || !startTile?.isConnected) {
      return false;
    }
    const id = startTile.dataset.asset;
    if (!canDragTile(id)) {
      return false;
    }
    const selected = options.assetInteraction.assets;
    const selection = selected.map((asset) => asset.id);
    // a photo that is part of the selection carries the selection with it; any other photo travels alone
    fromSelection = selection.includes(id);
    dragIds = fromSelection ? [id, ...selection.filter((other) => other !== id)] : [id];
    const asset = fromSelection ? undefined : options.assetFor(id);
    carried = fromSelection ? [...selected] : asset ? [asset] : [];
    for (const dragId of dragIds) {
      tileFor(grid, dragId)?.setAttribute('data-dragging', '');
    }

    const rect = startTile.getBoundingClientRect();
    home = { x: rect.left, y: rect.top, w: rect.width, h: rect.height };
    ghost = document.createElement('div');
    ghost.className = 'ws-drag-ghost';
    ghost.classList.toggle('is-multi', dragIds.length > 1);
    ghost.style.borderRadius = getComputedStyle(startTile).borderRadius;
    place(ghost, home);
    const source = startTile.querySelector<HTMLImageElement>('img');
    if (source?.currentSrc) {
      const img = document.createElement('img');
      img.src = source.currentSrc;
      img.alt = '';
      ghost.append(img);
    }
    if (dragIds.length > 1) {
      const count = document.createElement('span');
      count.className = 'ws-drag-count';
      count.textContent = String(dragIds.length);
      ghost.append(count);
    }
    label = document.createElement('span');
    label.className = 'ws-drag-label';
    label.hidden = true;
    ghost.append(label);
    document.body.append(ghost);
    // commit the resting state so the lift animates from it
    void ghost.getBoundingClientRect();
    ghost.classList.add('is-lifted');
    addEventListener('keydown', onKey, { capture: true });
    return true;
  };

  const place = (element: HTMLElement, at: Box) => {
    element.style.translate = `${at.x}px ${at.y}px`;
    element.style.width = `${at.w}px`;
    element.style.height = `${at.h}px`;
  };

  const beginDrag = () => {
    phase = 'dragging';
    document.body.classList.add('ws-dragging');
    clearActiveTileLifts();
    if (sidebarDrop.available()) {
      sidebarDrop.begin({ ids: [...dragIds], assets: carried, source: sourceOf(location.pathname) });
    }
    moveGhost();
    // the photo glides from its tile to the cursor, then follows it without easing
    const gliding = ghost;
    setTimeout(
      () => {
        if (gliding && gliding === ghost) {
          gliding.classList.add('is-following');
        }
      },
      reducedMotion() ? 0 : SETTLE,
    );
    frame = requestAnimationFrame(dragFrame);
  };

  const setDropTarget = (tile: HTMLElement | undefined) => {
    if (dropTarget === tile) {
      return;
    }
    dropTarget?.removeAttribute('data-drop-target');
    dropTarget = tile;
    dropTarget?.setAttribute('data-drop-target', '');
  };

  /** What a drop here would do, under the carried photo: "Stack", "Add to Bali", "New album" and its name. */
  const offer = (next: Offer | undefined) => {
    const said = `${next?.label ?? ''}\n${next?.detail ?? ''}`;
    if (!label || label.dataset.said === said) {
      return;
    }
    label.dataset.said = said;
    label.hidden = !next?.label;
    label.replaceChildren();
    if (next?.label) {
      const what = document.createElement('span');
      what.textContent = next.label;
      label.append(what);
    }
    if (next?.detail) {
      const detail = document.createElement('small');
      detail.textContent = next.detail;
      label.append(detail);
    }
  };

  const moveGhost = () => {
    if (!ghost || !home) {
      return;
    }
    const scale = Math.min(1, GHOST_SIZE / Math.max(home.w, home.h));
    const w = home.w * scale;
    const h = home.h * scale;
    // it hangs below and right of the pointer, with what it says under it, unless that would leave the window (New
    // album sits at the sidebar's foot)
    const up = pointer.y + 14 + h + LABEL_ROOM > innerHeight;
    const back = pointer.x + 14 + Math.max(w, LABEL_ROOM * 3) > innerWidth;
    ghost.classList.toggle('is-up', up);
    place(ghost, { x: back ? pointer.x - 14 - w : pointer.x + 14, y: up ? pointer.y - 14 - h : pointer.y + 14, w, h });
    const stack = document.elementsFromPoint(pointer.x, pointer.y);
    // over the sidebar or an on-page drop zone the targets take the photos, never a photo behind them
    const sidebar = sidebarDrop.hover(stack);
    if (sidebar) {
      setDropTarget(undefined);
      offer(sidebar);
      return;
    }
    const tile =
      options.stacking === false ? undefined : stack.map((element) => element.closest<HTMLElement>(TILE)).find(Boolean);
    setDropTarget(tile && !dragIds.includes(tile.dataset.asset!) ? tile : undefined);
    offer(dropTarget ? { label: get(t)('stack') } : undefined);
  };

  const dragFrame = () => {
    const overSidebar = !!sidebarDrop.carrying && sidebarDrop.over(pointer);
    if (overSidebar ? sidebarDrop.scroll(pointer) : autoScroll()) {
      moveGhost();
    }
    frame = requestAnimationFrame(dragFrame);
  };

  /** Animate the carried photo to a tile, into a sidebar row (where the row's icon is), or back home, and remove it. */
  const settleGhost = (into: HTMLElement | undefined, { row = false } = {}) => {
    const leaving = ghost;
    ghost = undefined;
    label = undefined;
    if (!leaving) {
      return;
    }
    leaving.classList.remove('is-following', 'is-lifted');
    leaving.querySelector('.ws-drag-label')?.remove();
    const rect = into?.isConnected ? into.getBoundingClientRect() : undefined;
    if (rect && row) {
      const size = Math.min(24, rect.height);
      place(leaving, { x: rect.left + 16, y: rect.top + (rect.height - size) / 2, w: size, h: size });
    } else if (rect && into?.closest('[data-drop-zone]')) {
      const size = Math.min(48, rect.width, rect.height);
      place(leaving, {
        x: rect.left + (rect.width - size) / 2,
        y: rect.top + (rect.height - size) / 2,
        w: size,
        h: size,
      });
    } else if (rect) {
      place(leaving, { x: rect.left, y: rect.top, w: rect.width, h: rect.height });
    }
    leaving.classList.add('is-settling');
    setTimeout(() => leaving.remove(), reducedMotion() ? 0 : SETTLE);
  };

  // ---- gesture lifecycle ----

  const swallowNextClick = () => {
    // the click that ends a gesture must not open the photo under the pointer
    const swallow = (event: MouseEvent) => {
      event.preventDefault();
      event.stopPropagation();
    };
    addEventListener('click', swallow, { capture: true, once: true });
    setTimeout(() => removeEventListener('click', swallow, { capture: true }), 0);
  };

  const onSelectStart = (event: Event) => {
    if (phase !== 'idle') {
      event.preventDefault();
    }
  };

  const onPointerDown = (event: PointerEvent) => {
    if (!options.enabled || event.button !== 0 || event.pointerType === 'touch') {
      return;
    }
    const target = event.target as Element | null;
    // badges, checkboxes, links/cards in drop zones, form fields and the scrubber keep their own behaviour
    if (target?.closest(INTERACTIVE)) {
      return;
    }
    finish();
    phase = 'pressed';
    start = toContent(event.clientX, event.clientY);
    press = { x: event.clientX, y: event.clientY };
    pointer = press;
    startTile = target?.closest<HTMLElement>(TILE) ?? undefined;
    marqueeModifier = event.shiftKey || event.ctrlKey || event.metaKey;
    document.addEventListener('selectstart', onSelectStart);
    addEventListener('pointermove', onPointerMove);
    addEventListener('pointerup', onPointerUp);
    addEventListener('pointercancel', cancel);
    window.addEventListener('blur', cancel);
    // the page's own scrolling is heard on the document
    scrolling = scrollerOf() ?? document;
    scrolling.addEventListener('scroll', onScroll, { passive: true });
  };

  const onPointerMove = (event: PointerEvent) => {
    pointer = { x: event.clientX, y: event.clientY };
    const moved = Math.hypot(pointer.x - press.x, pointer.y - press.y) > THRESHOLD;
    if (phase === 'pressed' && moved) {
      const wantsMarquee = marqueeModifier || event.shiftKey || event.ctrlKey || event.metaKey;
      if (!wantsMarquee && canDragTile(startTile?.dataset.asset) && lift()) {
        beginDrag();
        return;
      }
      additive = wantsMarquee;
      beginMarquee();
    } else if (phase === 'dragging') {
      moveGhost();
    }
  };

  const onScroll = () => {
    gridRectDirty = true;
  };

  const onPointerUp = () => {
    switch (phase) {
      case 'marquee': {
        if (lastTouchedAsset && options.assetInteraction.hasSelectedAsset(lastTouchedAsset.id)) {
          options.assetInteraction.setAssetSelectionStart?.(lastTouchedAsset);
        }
        swallowNextClick();
        break;
      }
      case 'dragging': {
        const target = dropTarget?.dataset.asset;
        const row = sidebarDrop.row;
        const into = sidebarDrop.target;
        const carry = sidebarDrop.carrying;
        if (into && carry) {
          settleGhost(row, { row: !!row?.closest('nav#sidebar') });
          // the folders on the way to the row stay open; the photos go there once the drop's service has loaded
          sidebarDrop.end(true);
          const selection = fromSelection;
          void import('#lib/services/sidebar-drop.service.ts')
            .then(({ dropOn }) => dropOn(into, carry))
            .then((result) => {
              if (!result) {
                return;
              }
              if (result.clear && selection) {
                options.assetInteraction.clear();
              }
              options.onSidebarDrop?.(result);
            });
        } else if (target) {
          settleGhost(dropTarget);
          // the drop target leads, so it becomes the cover; stacks it or the carried photos head merge in. The ids
          // are taken now: finish() below empties dragIds before the service has loaded, and the drop then sent the
          // target alone ("Validation failed: assetIds: Too small: expected array to have >=2 items")
          const ids = [target, ...dragIds];
          // loaded on first use: the stack service pulls in the uploader and the album service, which the
          // timeline has no other need of (and its unit test mocks around)
          void import('#lib/services/stack.service.ts').then(({ handleStack }) => handleStack(ids));
        } else {
          settleGhost(tileFor(grid, startTile?.dataset.asset ?? ''));
        }
        swallowNextClick();
        break;
      }
      case 'idle':
      case 'pressed': {
        // a plain click goes through and opens the photo (or selects it when Shift is held / selection is active)
        break;
      }
    }
    finish();
  };

  /** Esc, pointercancel or losing focus: put a carried photo back, keep whatever a box selected. */
  const cancel = () => {
    if (phase === 'dragging') {
      settleGhost(tileFor(grid, startTile?.dataset.asset ?? ''));
    }
    finish();
  };

  const onKey = (event: KeyboardEvent) => {
    if (event.key === 'Escape' && (phase === 'dragging' || phase === 'marquee')) {
      event.preventDefault();
      event.stopPropagation();
      if (phase === 'marquee') {
        for (const id of touched) {
          if (!before.has(id)) {
            options.assetInteraction.removeAssetFromMultiselectGroup(id);
          }
        }
      }
      cancel();
    }
  };

  /** Back to idle: listeners, timers, box and markers go; a carried photo is settled by the caller. */
  const finish = () => {
    document.removeEventListener('selectstart', onSelectStart);
    removeEventListener('pointermove', onPointerMove);
    removeEventListener('pointerup', onPointerUp);
    removeEventListener('pointercancel', cancel);
    window.removeEventListener('blur', cancel);
    window.removeEventListener('resize', onResize);
    removeEventListener('keydown', onKey, { capture: true });
    scrolling?.removeEventListener('scroll', onScroll);
    scrolling = undefined;
    cachedView = undefined;
    cachedGridRect = undefined;
    gridRectDirty = true;
    lastMarqueePointer = undefined;
    cancelAnimationFrame(frame);
    box?.remove();
    box = undefined;
    if (marqueeCounted) {
      activeMarqueeCount = Math.max(0, activeMarqueeCount - 1);
      marqueeCounted = false;
    }
    settleGhost(undefined);
    for (const tile of grid.querySelectorAll<HTMLElement>('[data-dragging]')) {
      delete tile.dataset.dragging;
    }
    setDropTarget(undefined);
    // a drag that ends here without a drop on the sidebar closes the folders it opened there
    if (sidebarDrop.carrying) {
      sidebarDrop.end();
    }
    document.body.classList.remove('ws-marquee-active', 'ws-dragging');
    phase = 'idle';
    start = undefined;
    startTile = undefined;
    marqueeModifier = false;
    lastTouchedAsset = undefined;
    home = undefined;
    dragIds = [];
    carried = [];
    fromSelection = false;
  };

  // native image/link dragging would hijack the gesture; keep explicit draggable cards (Villa sub-albums/folders) working
  const onDragStart = (event: DragEvent) => {
    if (options.enabled && !(event.target as Element | null)?.closest('[draggable="true"]')) {
      event.preventDefault();
    }
  };

  sync();
  grid.addEventListener('pointerdown', onPointerDown);
  grid.addEventListener('dragstart', onDragStart);
  return {
    update(next: Options) {
      options = next;
      sync();
      if (!options.enabled) {
        cancel();
      }
    },
    destroy() {
      cancel();
      delete grid.dataset.wsGestures;
      grid.removeEventListener('pointerdown', onPointerDown);
      grid.removeEventListener('dragstart', onDragStart);
    },
  };
};
