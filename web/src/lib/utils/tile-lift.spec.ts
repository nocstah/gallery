import { SETTLING_ATTR } from '#lib/gallery/motion/thumbnail-lift.ts';
import { HOVER_ZOOM_DEFAULT_PX, thumbnailZoomManager } from '#lib/managers/thumbnail-zoom-manager.svelte.ts';
import {
  LIFT_ACTIVE_ATTR,
  LIFT_FULL_BELOW_PX,
  LIFT_GALLERY_FROM_PX,
  LIFT_MARGIN_PX,
  LIFT_MAX,
  LIFT_MIN,
  LIFT_TARGET_PX,
  clearActiveTileLifts,
  installTileLift,
  liftBox,
  liftOffset,
  liftScale,
} from '#lib/utils/tile-lift.ts';

const area = { left: 0, top: 0, right: 1000, bottom: 800, width: 1000, height: 800 };
const at = (left: number, top: number, width: number, height: number) => ({
  left,
  top,
  right: left + width,
  bottom: top + height,
  width,
  height,
});

describe('liftScale', () => {
  it('grows a small photo until it is about the target on a side, by its area', () => {
    expect(Math.sqrt(liftScale(80, 80, 1000, 800) ** 2 * 80 * 80)).toBeCloseTo(LIFT_TARGET_PX);
    const portrait = liftScale(60, 80, 1000, 800);
    const panorama = liftScale(160, 60, 1000, 800);
    expect(Math.sqrt(60 * 80) * portrait).toBeCloseTo(LIFT_TARGET_PX);
    expect(Math.sqrt(160 * 60) * panorama).toBeCloseTo(LIFT_TARGET_PX);
  });

  it('never grows a photo less than Gallery does, nor past the most', () => {
    expect(liftScale(400, 300, 1000, 800)).toBe(LIFT_MIN);
    expect(liftScale(20, 20, 1000, 800)).toBe(LIFT_MAX);
  });

  it('lifts a photo the usual size as Gallery does, and blends between', () => {
    expect(liftScale(169, 224, 1000, 800)).toBe(LIFT_MIN);
    expect(liftScale(150, LIFT_GALLERY_FROM_PX, 1000, 800)).toBe(LIFT_MIN);
    const between = liftScale(120, 160, 1000, 800);
    const full = LIFT_TARGET_PX / Math.sqrt(120 * 160);
    expect(between).toBeCloseTo(LIFT_MIN + (full - LIFT_MIN) / 2);
    expect(liftScale(90, LIFT_FULL_BELOW_PX, 1000, 800)).toBeCloseTo(
      LIFT_TARGET_PX / Math.sqrt(90 * LIFT_FULL_BELOW_PX),
    );
  });

  it('never grows a photo past its scroll area', () => {
    expect(liftScale(100, 100, 216, 800)).toBeCloseTo(2);
    expect(liftScale(990, 790, 1000, 800)).toBe(1);
    expect(liftScale(0, 100, 1000, 800)).toBe(1);
  });

  it('disables lifting when mode is off and gates by height when mode is small', () => {
    expect(liftScale(80, 80, 1000, 800, { mode: 'off' })).toBe(1);
    expect(liftScale(80, 80, 1000, 800, { mode: 'small', maxPx: 200 })).toBeGreaterThan(1);
    expect(liftScale(200, 200, 1000, 800, { mode: 'small', maxPx: 200 })).toBe(LIFT_MIN);
    expect(liftScale(200, 201, 1000, 800, { mode: 'small', maxPx: 200 })).toBe(1);
    expect(liftScale(160, 160, 1000, 800, { mode: 'small', maxPx: 140 })).toBe(1);
    expect(liftScale(300, 240, 1000, 800, { mode: 'small', maxPx: 260 })).toBe(LIFT_MIN);
  });
});

describe('liftOffset', () => {
  it('grows about the centre where there is room', () => {
    expect(liftOffset(500, 100, 0, 1200, 2)).toBe(-50);
  });

  it('keeps a photo at an edge inside the area, the margin clear', () => {
    expect(10 + liftOffset(10, 100, 0, 1200, 2.5)).toBe(LIFT_MARGIN_PX);
    expect(1090 + liftOffset(1090, 100, 0, 1200, 2.5) + 250).toBe(1200 - LIFT_MARGIN_PX);
  });

  it('leaves a photo that does not grow where it is', () => {
    expect(liftOffset(0, 900, 0, 800, 1)).toBe(0);
  });
});

describe('liftBox', () => {
  it('answers how far the photo moves and how many times it grows, the photo kept on screen', () => {
    const box = liftBox(at(0, 0, 80, 80), area);
    expect(80 * box.scale).toBeCloseTo(LIFT_TARGET_PX);
    expect(box.x).toBe(LIFT_MARGIN_PX);
    expect(box.y).toBe(LIFT_MARGIN_PX);
  });

  it('grows a large photo by Gallery’s tenth about its centre', () => {
    const box = liftBox(at(300, 300, 400, 300), area);
    expect(box.scale).toBe(LIFT_MIN);
    expect(box.x).toBeCloseTo(-20);
    expect(box.y).toBeCloseTo(-15);
  });
});

describe('installTileLift', () => {
  let uninstall: () => void;
  const tile = (width: number, height: number) => {
    const frame = document.createElement('div');
    frame.dataset.thumbnailFocusContainer = '';
    const photo = document.createElement('img');
    frame.append(photo);
    document.body.append(frame);
    frame.getBoundingClientRect = () => DOMRect.fromRect({ x: 100, y: 100, width, height });
    return { frame, photo };
  };

  beforeEach(() => {
    vi.useFakeTimers();
    thumbnailZoomManager.hoverZoom = 'small';
    thumbnailZoomManager.hoverZoomMaxPx = HOVER_ZOOM_DEFAULT_PX;
    uninstall = installTileLift();
  });

  afterEach(() => {
    uninstall();
    document.body.replaceChildren();
    vi.useRealTimers();
  });

  it('sets the lift on the frame as the pointer comes onto it, marking one that grows a lot', () => {
    const { frame, photo } = tile(80, 80);
    photo.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    const scale = Number(frame.style.getPropertyValue('--ws-lift-s'));
    expect(80 * scale).toBeCloseTo(LIFT_TARGET_PX, 0);
    expect(frame.style.getPropertyValue('--ws-lift-x')).toMatch(/px$/);
    expect(frame.hasAttribute(LIFT_ACTIVE_ATTR)).toBe(true);
    expect(frame.dataset.wsLift).toBe('');
  });

  it('skips lifting larger thumbnails in small mode until the max size is raised or mode is always', () => {
    const { frame, photo } = tile(300, 240);
    frame.dataset.wsLift = '';
    photo.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    expect(frame.hasAttribute(LIFT_ACTIVE_ATTR)).toBe(false);
    expect(frame.dataset.wsLift).toBeUndefined();

    photo.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: document.body }));
    expect(frame.hasAttribute(SETTLING_ATTR)).toBe(false);

    thumbnailZoomManager.hoverZoomMaxPx = 260;
    photo.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    expect(frame.hasAttribute(LIFT_ACTIVE_ATTR)).toBe(true);
    expect(Number(frame.style.getPropertyValue('--ws-lift-s'))).toBeCloseTo(LIFT_MIN);
    expect(frame.dataset.wsLift).toBeUndefined();
  });

  it('leaves the mark off a photo that lifts as Gallery’s do in always mode', () => {
    thumbnailZoomManager.hoverZoom = 'on';
    const { frame, photo } = tile(300, 240);
    frame.dataset.wsLift = '';
    photo.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    expect(frame.hasAttribute(LIFT_ACTIVE_ATTR)).toBe(true);
    expect(Number(frame.style.getPropertyValue('--ws-lift-s'))).toBeCloseTo(LIFT_MIN);
    expect(frame.dataset.wsLift).toBeUndefined();
  });

  it('does not lift or measure tiles when hover zoom is off', () => {
    thumbnailZoomManager.hoverZoom = 'off';
    const { frame, photo } = tile(80, 80);
    const measure = vi.fn(() => DOMRect.fromRect({ x: 100, y: 100, width: 80, height: 80 }));
    frame.getBoundingClientRect = measure;

    photo.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    expect(measure).not.toHaveBeenCalled();
    expect(frame.hasAttribute(LIFT_ACTIVE_ATTR)).toBe(false);
    expect(frame.dataset.wsLift).toBeUndefined();

    photo.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: document.body }));
    expect(frame.hasAttribute(SETTLING_ATTR)).toBe(false);
  });

  it('marks a photo settling back once the pointer leaves it, not while it moves within it', () => {
    const { frame, photo } = tile(80, 80);
    photo.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    photo.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: frame }));
    expect(frame.hasAttribute(SETTLING_ATTR)).toBe(false);
    photo.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: document.body }));
    expect(frame.hasAttribute(SETTLING_ATTR)).toBe(true);
    expect(frame.hasAttribute(LIFT_ACTIVE_ATTR)).toBe(true);
    vi.runAllTimers();
    expect(frame.hasAttribute(SETTLING_ATTR)).toBe(false);
    expect(frame.hasAttribute(LIFT_ACTIVE_ATTR)).toBe(false);
  });

  it('clears active and settling lifts immediately when clearActiveTileLifts is called', () => {
    const { frame, photo } = tile(80, 80);
    photo.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    expect(frame.hasAttribute(LIFT_ACTIVE_ATTR)).toBe(true);
    clearActiveTileLifts();
    expect(frame.hasAttribute(LIFT_ACTIVE_ATTR)).toBe(false);
    expect(frame.hasAttribute(SETTLING_ATTR)).toBe(false);
    expect(frame.dataset.wsLift).toBeUndefined();
  });

  it('pauses hover lifting while dragging photos or drawing a marquee box', () => {
    const { frame, photo } = tile(80, 80);
    const measure = vi.fn(() => DOMRect.fromRect({ x: 100, y: 100, width: 80, height: 80 }));
    frame.getBoundingClientRect = measure;

    for (const cls of ['ws-dragging', 'ws-marquee-active']) {
      document.body.classList.add(cls);
      photo.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
      expect(measure).not.toHaveBeenCalled();
      expect(frame.hasAttribute(LIFT_ACTIVE_ATTR)).toBe(false);
      document.body.classList.remove(cls);
    }
  });

  it('reads the incoming tile before writing settling state when crossing directly between tiles', () => {
    const first = tile(80, 80);
    const second = tile(80, 80);
    first.photo.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    const order: string[] = [];

    const origSetAttr = first.frame.setAttribute.bind(first.frame);
    first.frame.setAttribute = (name: string, value: string) => {
      if (name === SETTLING_ATTR) {
        order.push('write:settling');
      }
      origSetAttr(name, value);
    };
    second.frame.getBoundingClientRect = () => {
      order.push('read:next');
      return DOMRect.fromRect({ x: 200, y: 100, width: 80, height: 80 });
    };

    first.photo.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: second.photo }));
    second.photo.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, relatedTarget: first.photo }));

    expect(order).toEqual(['read:next', 'write:settling']);
    expect(first.frame.hasAttribute(SETTLING_ATTR)).toBe(true);
    expect(second.frame.hasAttribute(LIFT_ACTIVE_ATTR)).toBe(true);
    expect(second.frame.dataset.wsLift).toBe('');
  });
});
