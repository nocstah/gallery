import Thumbnail from '#lib/components/assets/thumbnail/Thumbnail.svelte';
import { assetViewerManager } from '#lib/managers/asset-viewer-manager.svelte.ts';
import { timelineAssetFactory } from '#test/kioku/factories/asset-factory.ts';
import { getIntersectionObserverMock } from '#test/kioku/mocks/intersection-observer.mock.ts';
import { fireEvent, render, waitFor } from '@testing-library/svelte';

vi.mock('#lib/utils/navigation.ts', () => ({
  currentUrlReplaceAssetId: vi.fn(),
  isSharedLinkRoute: vi.fn().mockReturnValue(false),
}));

vi.hoisted(() => {
  Object.defineProperty(globalThis, 'matchMedia', {
    writable: true,
    enumerable: true,
    value: vi.fn().mockImplementation(function (query) {
      return {
        matches: false,
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      };
    }),
  });
});

const stillImage = () => timelineAssetFactory.build({ livePhotoVideoId: null });

describe('Thumbnail pin badge (Gallery fork)', () => {
  beforeAll(() => {
    vi.stubGlobal('IntersectionObserver', getIntersectionObserverMock());
  });

  afterEach(() => {
    assetViewerManager.showAssetViewer(false);
  });

  it('renders the pin badge on the smoked-glass chip when pinned and omits it otherwise', () => {
    const asset = stillImage();
    const unpinned = render(Thumbnail, { asset, pinned: false });
    expect(unpinned.baseElement.querySelector('[data-testid="pinned-icon"]')).toBeNull();
    unpinned.unmount();

    const { baseElement } = render(Thumbnail, { asset, pinned: true });
    const badge = baseElement.querySelector('[data-testid="pinned-icon"]');
    expect(badge).not.toBeNull();
    expect(badge?.classList.contains('ws-tile-badge')).toBe(true);
    expect(badge?.classList.contains('ws-pin-badge')).toBe(true);
    expect(badge?.hasAttribute('data-aside')).toBe(false);
    expect(badge?.hasAttribute('data-below-mark')).toBe(false);
  });

  it('keeps the pin badge visible and steps it aside on hover, selection, and selection candidate', async () => {
    const asset = stillImage();
    const { baseElement, rerender } = render(Thumbnail, { asset, pinned: true });
    const container = baseElement.querySelector('[data-thumbnail-focus-container]')!;

    await fireEvent.mouseEnter(container);
    expect(baseElement.querySelector('[data-testid="pinned-icon"]')?.hasAttribute('data-aside')).toBe(true);

    await fireEvent.mouseLeave(container);
    expect(baseElement.querySelector('[data-testid="pinned-icon"]')?.hasAttribute('data-aside')).toBe(false);

    await rerender({ asset, pinned: true, selected: true });
    expect(baseElement.querySelector('[data-testid="pinned-icon"]')?.hasAttribute('data-aside')).toBe(true);

    await rerender({ asset, pinned: true, selected: false, selectionCandidate: true });
    expect(baseElement.querySelector('[data-testid="pinned-icon"]')?.hasAttribute('data-aside')).toBe(true);
  });

  it('keeps the pin badge visible beneath the month mark on a month-start tile', () => {
    const asset = stillImage();
    const { baseElement } = render(Thumbnail, { asset, pinned: true, monthMark: 'SEP' });

    expect(baseElement.querySelector('.ws-month-mark')?.textContent).toBe('SEP');
    const badge = baseElement.querySelector('[data-testid="pinned-icon"]');
    expect(badge).not.toBeNull();
    expect(badge?.hasAttribute('data-below-mark')).toBe(true);
  });

  it('clears stuck hover state when the asset viewer opens over the page', async () => {
    const asset = stillImage();
    const { baseElement } = render(Thumbnail, { asset, pinned: true });
    const container = baseElement.querySelector('[data-thumbnail-focus-container]')!;

    await fireEvent.mouseEnter(container);
    expect(baseElement.querySelector('[role="checkbox"]')).not.toBeNull();
    expect(baseElement.querySelector('[data-testid="pinned-icon"]')?.hasAttribute('data-aside')).toBe(true);

    // Opening the viewer hides the page behind a portal before mouseleave can fire.
    assetViewerManager.showAssetViewer(true);
    await waitFor(() => {
      expect(baseElement.querySelector('[role="checkbox"]')).toBeNull();
      expect(baseElement.querySelector('[data-testid="pinned-icon"]')?.hasAttribute('data-aside')).toBe(false);
    });
  });
});
