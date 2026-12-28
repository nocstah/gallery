// Local Omarchy layer: how far a hovered photo lifts (Gallery's hover lift, lib/gallery/motion/motion.css). Gallery
// grows every photo by a tenth, which on small thumbnails is a few pixels: the owner, 2026-11-17, "it should then hover
// a lot bigger so you can see what the photo is". So a small photo (its row LIFT_FULL_BELOW_PX tall or less) grows
// until it is about LIFT_TARGET_PX on a side (by its area, so a panorama and a portrait grow alike), one the usual size
// (rows from LIFT_GALLERY_FROM_PX) lifts by Gallery's tenth, and the sizes between blend, by the row's height so a row
// lifts alike. Never past LIFT_MAX, never larger than the scroll area, and placed where all of it stays inside that
// area, clear of its edges.
//
// It grows by a transform the compositor runs (a translate and a scale on the photo's layer, ws-tile-media), never by
// its size: grown by its box, every frame of the lift laid the tile out and painted the photo and its shadow again, and
// the zoom stuttered (the owner, 2026-11-18: "it doesn't zoom smoothly"). The frame carries the lift as an offset and a
// scale (`--ws-lift-x/-y`, `--ws-lift-s`), set as the pointer comes onto it, before the hover's transition starts;
// omarchy-world.css reads them, and keeps what sits on a photo that grows a lot (`data-ws-lift`: the caption, the badges,
// the heart) at its own size.
//
// This is Kioku's whole hover lift: Gallery's own listeners (thumbnail-lift.ts) measured every photo the pointer entered
// a second time, for a transform origin and a date lift Kioku does not use, so they are not installed
// (lib/gallery/motion/index.ts), and the settling mark Gallery's stacking rules key off is set here.
import { SETTLE_MS, SETTLING_ATTR } from '#lib/gallery/motion/thumbnail-lift.ts';
import {
  HOVER_ZOOM_DEFAULT_PX,
  thumbnailZoomManager,
  type HoverZoomMode,
} from '#lib/managers/thumbnail-zoom-manager.svelte.ts';

/** About how large a lifted photo stands, in CSS px on a side (the square root of its area): one you can make out. */
export const LIFT_TARGET_PX = 300;
/** Rows this tall or less, in CSS px, lift to the full LIFT_TARGET_PX. */
export const LIFT_FULL_BELOW_PX = 120;
/** Rows this tall or more lift as Gallery's own do: the photo can be made out already. */
export const LIFT_GALLERY_FROM_PX = 200;
/** Gallery's own lift, the least any photo grows. */
export const LIFT_MIN = 1.1;
/** The most a photo grows: past this a thumbnail is stretched past what it holds. */
export const LIFT_MAX = 5;
/** Room kept between a lifted photo and the scroll area's edge, in CSS px. */
export const LIFT_MARGIN_PX = 8;
/** From this scale on, what sits on the photo keeps its own size rather than growing with it. */
export const LIFT_BIG_FROM = 1.3;

/** The frame's mark while hover zoom is active on this tile (omarchy-world.css gates the lift rules on it). */
export const LIFT_ACTIVE_ATTR = 'data-ws-lift-active';
/** The frame's mark for a lift that keeps what sits on the photo at its own size. */
export const LIFT_ATTR = 'data-ws-lift';

const THUMBNAIL = '[data-thumbnail-focus-container]';

type Box = Pick<DOMRect, 'left' | 'top' | 'right' | 'bottom' | 'width' | 'height'>;

export interface LiftOptions {
  mode?: HoverZoomMode;
  maxPx?: number;
}

/** How many times a photo of this size grows, inside an area of this size. */
export const liftScale = (
  width: number,
  height: number,
  roomWidth: number,
  roomHeight: number,
  options: LiftOptions = {},
): number => {
  const { mode = 'on', maxPx = HOVER_ZOOM_DEFAULT_PX } = options;
  if (width <= 0 || height <= 0 || mode === 'off') {
    return 1;
  }
  if (mode === 'small' && height > maxPx) {
    return 1;
  }
  const full = Math.min(LIFT_MAX, Math.max(LIFT_MIN, LIFT_TARGET_PX / Math.sqrt(width * height)));
  const small = Math.min(1, Math.max(0, (LIFT_GALLERY_FROM_PX - height) / (LIFT_GALLERY_FROM_PX - LIFT_FULL_BELOW_PX)));
  const wanted = LIFT_MIN + small * (full - LIFT_MIN);
  const fits = Math.min((roomWidth - 2 * LIFT_MARGIN_PX) / width, (roomHeight - 2 * LIFT_MARGIN_PX) / height);
  return Math.max(1, Math.min(wanted, fits));
};

/**
How far, along one axis, the lifted photo's start lies from the photo's own: grown about its centre, then moved back
inside [lo, hi], the margin clear.
*/
export const liftOffset = (start: number, size: number, lo: number, hi: number, scale: number): number => {
  if (scale <= 1) {
    return 0;
  }
  const grown = size * scale;
  const centred = start + (size - grown) / 2;
  const target = Math.min(Math.max(centred, lo + LIFT_MARGIN_PX), hi - LIFT_MARGIN_PX - grown);
  return target - start;
};

/** The lift of a photo inside an area: how far its top left corner moves, and how many times it grows. */
export const liftBox = (photo: Box, area: Box, options?: LiftOptions) => {
  const scale = liftScale(photo.width, photo.height, area.width, area.height, options);
  return {
    x: liftOffset(photo.left, photo.width, area.left, area.right, scale),
    y: liftOffset(photo.top, photo.height, area.top, area.bottom, scale),
    scale,
  };
};

let clipAncestorCache = new WeakMap<Element, Element | null>();
let clipBoxCache = new WeakMap<Element, Box>();
let clipCacheFrame = 0;

const invalidateClipCache = () => {
  clipAncestorCache = new WeakMap();
  clipBoxCache = new WeakMap();
  if (clipCacheFrame) {
    cancelAnimationFrame(clipCacheFrame);
    clipCacheFrame = 0;
  }
};

const scheduleClipCacheReset = () => {
  if (!clipCacheFrame && typeof requestAnimationFrame === 'function') {
    clipCacheFrame = requestAnimationFrame(() => {
      clipCacheFrame = 0;
      clipAncestorCache = new WeakMap();
      clipBoxCache = new WeakMap();
    });
  }
};

const findClipAncestor = (element: Element): Element | null => {
  const parent = element.parentElement;
  if (!parent) {
    return null;
  }
  if (clipAncestorCache.has(parent)) {
    const cached = clipAncestorCache.get(parent) ?? null;
    if (!cached || cached.isConnected) {
      return cached;
    }
  }
  let found: Element | null = null;
  for (let cursor: Element | null = parent; cursor; cursor = cursor.parentElement) {
    const { overflowX, overflowY } = getComputedStyle(cursor);
    if (/auto|scroll|hidden|clip/.test(overflowX + overflowY) && !cursor.matches('[data-image-grid]')) {
      found = cursor;
      break;
    }
  }
  clipAncestorCache.set(parent, found);
  scheduleClipCacheReset();
  return found;
};

/** The nearest ancestor that clips its overflow (the timeline's scroll area), within the window. */
const clipBox = (element: Element): Box => {
  const viewport: Box = {
    left: 0,
    top: 0,
    right: innerWidth,
    bottom: innerHeight,
    width: innerWidth,
    height: innerHeight,
  };
  const ancestor = findClipAncestor(element);
  if (!ancestor) {
    return viewport;
  }
  const cached = clipBoxCache.get(ancestor);
  if (cached) {
    return cached;
  }
  const rect = ancestor.getBoundingClientRect();
  const left = Math.max(viewport.left, rect.left);
  const top = Math.max(viewport.top, rect.top);
  const right = Math.min(viewport.right, rect.right);
  const bottom = Math.min(viewport.bottom, rect.bottom);
  const box = { left, top, right, bottom, width: right - left, height: bottom - top };
  clipBoxCache.set(ancestor, box);
  scheduleClipCacheReset();
  return box;
};

const px = (value: number) => `${value.toFixed(1)}px`;

/** The pointer moved between two photos, or onto or off one, rather than within one. */
const crossing = (event: MouseEvent, thumbnail: Element) =>
  !(event.relatedTarget instanceof Node && thumbnail.contains(event.relatedTarget));

const currentOptions = (): LiftOptions => ({
  mode: thumbnailZoomManager.hoverZoom,
  maxPx: thumbnailZoomManager.hoverZoomMaxPx,
});

const readLift = (thumbnail: HTMLElement) => {
  // the frame keeps its place and size while its photo grows, so its box is the photo's at rest
  const rect = thumbnail.getBoundingClientRect();
  return liftBox(rect, clipBox(thumbnail), currentOptions());
};

const clearLiftAttrs = (thumbnail: HTMLElement) => {
  clearTimeout(timers.get(thumbnail));
  timers.delete(thumbnail);
  if (thumbnail.hasAttribute(LIFT_ACTIVE_ATTR)) {
    thumbnail.removeAttribute(LIFT_ACTIVE_ATTR);
  }
  if (thumbnail.hasAttribute(LIFT_ATTR)) {
    thumbnail.removeAttribute(LIFT_ATTR);
  }
  if (thumbnail.hasAttribute(SETTLING_ATTR)) {
    thumbnail.removeAttribute(SETTLING_ATTR);
  }
};

const writeLift = (thumbnail: HTMLElement, lift: { x: number; y: number; scale: number }) => {
  const active = lift.scale > 1;
  if (!active) {
    clearLiftAttrs(thumbnail);
    return;
  }
  clearTimeout(timers.get(thumbnail));
  timers.delete(thumbnail);
  const { style } = thumbnail;
  const x = px(lift.x);
  const y = px(lift.y);
  const scale = lift.scale.toFixed(4);
  if (style.getPropertyValue('--ws-lift-x') !== x) {
    style.setProperty('--ws-lift-x', x);
  }
  if (style.getPropertyValue('--ws-lift-y') !== y) {
    style.setProperty('--ws-lift-y', y);
  }
  if (style.getPropertyValue('--ws-lift-s') !== scale) {
    style.setProperty('--ws-lift-s', scale);
  }
  if (!thumbnail.hasAttribute(LIFT_ACTIVE_ATTR)) {
    thumbnail.setAttribute(LIFT_ACTIVE_ATTR, '');
  }
  const big = lift.scale >= LIFT_BIG_FROM;
  if (thumbnail.hasAttribute(LIFT_ATTR) !== big) {
    thumbnail.toggleAttribute(LIFT_ATTR, big);
  }
};

let preparedFor: HTMLElement | null = null;
let preparedClearPending = false;

const isGestureActive = () =>
  document.body.classList.contains('ws-dragging') || document.body.classList.contains('ws-marquee-active');

const onMouseOver = (event: MouseEvent) => {
  const thumbnail = event.target instanceof Element ? event.target.closest<HTMLElement>(THUMBNAIL) : null;
  if (!thumbnail || !crossing(event, thumbnail)) {
    return;
  }
  if (thumbnailZoomManager.hoverZoom === 'off' || isGestureActive()) {
    preparedFor = null;
    clearLiftAttrs(thumbnail);
    return;
  }
  if (preparedFor === thumbnail) {
    preparedFor = null;
    return;
  }
  preparedFor = null;
  writeLift(thumbnail, readLift(thumbnail));
};

const timers = new WeakMap<Element, ReturnType<typeof setTimeout>>();

/** Gallery's stacking rules keep a photo raised while it shrinks back, for as long as SETTLING_ATTR is on it. */
const onMouseOut = (event: MouseEvent) => {
  const thumbnail = event.target instanceof Element ? event.target.closest<HTMLElement>(THUMBNAIL) : null;
  if (!thumbnail || !crossing(event, thumbnail)) {
    return;
  }
  const enabled = thumbnailZoomManager.hoverZoom !== 'off' && !isGestureActive();
  const wasLifted = thumbnail.hasAttribute(LIFT_ACTIVE_ATTR);
  // When crossing directly onto another tile, read its geometry BEFORE mutating SETTLING_ATTR on
  // the leaving tile so all layout reads finish before any DOM writes (no forced reflow).
  const next =
    enabled && event.relatedTarget instanceof Element ? event.relatedTarget.closest<HTMLElement>(THUMBNAIL) : null;
  const nextLift = next && next !== thumbnail ? readLift(next) : undefined;

  if (wasLifted) {
    clearTimeout(timers.get(thumbnail));
    thumbnail.setAttribute(SETTLING_ATTR, '');
    timers.set(
      thumbnail,
      setTimeout(() => {
        thumbnail.removeAttribute(SETTLING_ATTR);
        thumbnail.removeAttribute(LIFT_ACTIVE_ATTR);
        timers.delete(thumbnail);
      }, SETTLE_MS),
    );
  } else {
    clearLiftAttrs(thumbnail);
  }

  if (next && nextLift) {
    writeLift(next, nextLift);
    preparedFor = next;
    if (!preparedClearPending) {
      preparedClearPending = true;
      queueMicrotask(() => {
        preparedClearPending = false;
        preparedFor = null;
      });
    }
  }
};

/** Clears any currently lifted or settling tiles (e.g., when hover zoom settings or timeline scale change). */
export const clearActiveTileLifts = (target: Document = document) => {
  preparedFor = null;
  const selector = `[${CSS.escape(LIFT_ACTIVE_ATTR)}], [${CSS.escape(SETTLING_ATTR)}]`;
  for (const el of target.querySelectorAll<HTMLElement>(selector)) {
    clearLiftAttrs(el);
  }
};

/** Installs the document listeners. Returns the uninstaller. */
export const installTileLift = (target: Document = document): (() => void) => {
  target.addEventListener('mouseover', onMouseOver, { passive: true });
  target.addEventListener('mouseout', onMouseOut, { passive: true });
  window.addEventListener('resize', invalidateClipCache, { passive: true });
  return () => {
    target.removeEventListener('mouseover', onMouseOver);
    target.removeEventListener('mouseout', onMouseOut);
    window.removeEventListener('resize', invalidateClipCache);
    invalidateClipCache();
    preparedFor = null;
  };
};
