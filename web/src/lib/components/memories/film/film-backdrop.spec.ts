import { rgbaToThumbHash } from 'thumbhash';
import { BACKDROP_CACHE_LIMIT, clearBackdropCache, deepen, thumbhashBackdrop } from './film-backdrop';

const makeThumbhash = (seed: number) => {
  const r = (seed % 5) * 60;
  const g = (Math.floor(seed / 5) % 5) * 60;
  const b = (Math.floor(seed / 25) % 5) * 60;
  const rgba = new Uint8Array(4 * 3 * 4);
  for (let offset = 0; offset < rgba.length; offset += 4) {
    rgba[offset] = r;
    rgba[offset + 1] = g;
    rgba[offset + 2] = b;
    rgba[offset + 3] = 255;
  }
  return btoa(String.fromCodePoint(...rgbaToThumbHash(4, 3, rgba)));
};

describe(deepen.name, () => {
  it('makes a colour richer and dimmer, and leaves alpha alone', () => {
    const [r, g, b, a] = deepen(new Uint8Array([200, 100, 100, 255]));

    expect(r).toBeLessThan(200);
    expect(r - g).toBeGreaterThan((200 - 100) * 0.62);
    expect(g).toBe(b);
    expect(a).toBe(255);
  });

  it('keeps grey grey', () => {
    expect([...deepen(new Uint8Array([128, 128, 128, 255]))].slice(0, 3)).toEqual([79, 79, 79]);
  });
});

describe(thumbhashBackdrop.name, () => {
  beforeEach(() => {
    clearBackdropCache();
  });

  afterEach(() => {
    clearBackdropCache();
    vi.restoreAllMocks();
  });

  it('bounds the backdrop cache with LRU eviction', () => {
    let draws = 0;
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => {
      draws++;
      return {
        createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
        putImageData: () => undefined,
      } as unknown as CanvasRenderingContext2D;
    });
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockImplementation(() => `data:image/png;base64,${draws}`);

    const hashes = Array.from({ length: BACKDROP_CACHE_LIMIT + 2 }, (_, index) => makeThumbhash(index));
    const firstUrl = thumbhashBackdrop(hashes[0]);
    expect(firstUrl).toBe('data:image/png;base64,1');

    for (let index = 1; index < BACKDROP_CACHE_LIMIT; index++) {
      thumbhashBackdrop(hashes[index]);
    }
    expect(draws).toBe(BACKDROP_CACHE_LIMIT);

    // Touch hashes[0] so it becomes most recently used and hashes[1] becomes the LRU victim.
    expect(thumbhashBackdrop(hashes[0])).toBe(firstUrl);
    expect(draws).toBe(BACKDROP_CACHE_LIMIT);

    // Inserting one more entry must evict hashes[1], keeping hashes[0] cached.
    thumbhashBackdrop(hashes[BACKDROP_CACHE_LIMIT]);
    expect(draws).toBe(BACKDROP_CACHE_LIMIT + 1);

    expect(thumbhashBackdrop(hashes[0])).toBe(firstUrl);
    expect(draws).toBe(BACKDROP_CACHE_LIMIT + 1);

    // hashes[1] was evicted and must be re-rendered.
    thumbhashBackdrop(hashes[1]);
    expect(draws).toBe(BACKDROP_CACHE_LIMIT + 2);
  });
});
