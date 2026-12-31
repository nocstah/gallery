import AlbumPinnedSection from '#lib/gallery/AlbumPinnedSection.svelte';
import { albumPins } from '#lib/gallery/album-pins.svelte.ts';
import { AssetMultiSelectManager } from '#lib/managers/asset-multi-select-manager.svelte.ts';
import { eventManager } from '#lib/managers/event-manager.svelte.ts';
import { queryClient } from '#lib/queries/client.ts';
import { assetFactory, timelineAssetFactory } from '#test/kioku/factories/asset-factory.ts';
import { getIntersectionObserverMock } from '#test/kioku/mocks/intersection-observer.mock.ts';
import * as sdk from '@immich/sdk';
import { AssetVisibility } from '@immich/sdk';
import { render, waitFor } from '@testing-library/svelte';
import { init, register, waitLocale } from 'svelte-i18n';

vi.mock('#lib/utils/navigation.ts', () => ({
  currentUrlReplaceAssetId: vi.fn(),
  isSharedLinkRoute: vi.fn().mockReturnValue(false),
  navigate: vi.fn(),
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

describe('AlbumPinnedSection', () => {
  beforeAll(async () => {
    vi.stubGlobal('IntersectionObserver', getIntersectionObserverMock());
    register('en-US', () => import('#i18n/en.json'));
    await init({ fallbackLocale: 'en-US', initialLocale: 'en-US' });
    await waitLocale('en-US');
  });

  beforeEach(() => {
    vi.restoreAllMocks();
    queryClient.clear();
    albumPins.reset();
  });

  it('seeds pinned photos immediately from resolveAsset without fetching and renders their pin badges', async () => {
    const asset = timelineAssetFactory.build({
      id: 'pinned-1',
      livePhotoVideoId: null,
      isFavorite: false,
      stack: { id: 'stack-1', primaryAssetId: 'pinned-1', assetCount: 3 },
    });
    const getInfoSpy = vi.spyOn(sdk, 'getAssetInfo');
    albumPins.byAlbum = { 'album-1': { 'pinned-1': 1_700_000_000_000 } };

    const { baseElement } = render(AlbumPinnedSection, {
      albumId: 'album-1',
      assetInteraction: new AssetMultiSelectManager(),
      viewportWidth: 1000,
      resolveAsset: (id: string) => (id === 'pinned-1' ? asset : undefined),
    });

    expect(baseElement.querySelector('[data-testid="album-pinned-section"]')).not.toBeNull();
    expect(baseElement.querySelector('[data-testid="pinned-icon"]')).not.toBeNull();
    // Stack badge in the pinned strip is a non-expanding count (div, not button).
    expect(baseElement.querySelector('[data-testid="stack-icon"]')?.tagName).toBe('DIV');
    expect(getInfoSpy).not.toHaveBeenCalled();

    // Live favorite updates reflect immediately on the pinned tile.
    expect(baseElement.querySelector('[data-icon-favorite]')).toBeNull();
    eventManager.emit('AssetsUpdate', { ids: ['pinned-1'], isFavorite: true });
    await waitFor(() => {
      expect(baseElement.querySelector('[data-icon-favorite]')).not.toBeNull();
    });
  });

  it('retries transient fetch errors instead of permanently hiding a pinned photo', async () => {
    const dto = assetFactory.build({
      id: 'pinned-retry',
      isTrashed: false,
      visibility: AssetVisibility.Timeline,
      livePhotoVideoId: null,
    });
    const getInfoSpy = vi
      .spyOn(sdk, 'getAssetInfo')
      .mockRejectedValueOnce(new Error('temporary offline'))
      .mockResolvedValueOnce(dto);

    albumPins.byAlbum = { 'album-1': { 'pinned-retry': 1_700_000_000_000 } };

    const { baseElement } = render(AlbumPinnedSection, {
      albumId: 'album-1',
      assetInteraction: new AssetMultiSelectManager(),
      viewportWidth: 1000,
    });

    await waitFor(() => expect(getInfoSpy).toHaveBeenCalledTimes(1));
    expect(baseElement.querySelector('[data-testid="album-pinned-section"]')).toBeNull();

    // Subsequent pin update triggers a re-check and succeeds rather than staying permanently skipped.
    queryClient.clear();
    albumPins.byAlbum = { 'album-1': { 'pinned-retry': 1_700_000_000_500 } };
    await waitFor(() => {
      expect(baseElement.querySelector('[data-asset-id="pinned-retry"]')).not.toBeNull();
    });
    expect(baseElement.querySelector('[data-testid="pinned-icon"]')).not.toBeNull();
  });
});
