import { authManager } from '#lib/managers/auth-manager.svelte.ts';
import { eventManager } from '#lib/managers/event-manager.svelte.ts';
import { PLACE_LOOK, choosePlaceFace, type PlaceAt } from '#lib/utils/place-faces.ts';
import { placeKey } from '#lib/utils/place-stats.ts';
import { searchAssets, searchSmart } from '@immich/sdk';
import { SvelteMap } from 'svelte/reactivity';

// Local Omarchy layer: the photo each place tile shows on Places and in Explore's row (utils/place-faces), asked for
// once the tile comes near the screen (PlaceTile; Places asks for its first screen itself, most photos first), a few
// places at a time, each once per page load, so the two pages show a place alike and a tile never changes photo once
// it has shown one: it keeps its quiet ground until its face is chosen. A place without a photo that qualifies, or
// whose questions failed, shows the server's photo. One image search a place (about 5 KB), or two small metadata
// searches where Gallery's machine learning does not answer in time. Forgotten on sign-out.

/** places asked about at once */
const AT_ONCE = 6;
/** a question not answered by then counts as failed */
const QUESTION_MS = 8000;
/** the image search is given up on sooner (its model may be loading), for the metadata searches */
const LOOKS_MS = 5000;
/** a place tile with its share of the gap, in CSS pixels squared (9rem and 10px, each way) */
const TILE_AREA = 154 * 154;

class PlaceFaceManager {
  // null: no photo qualifies, or the question failed (the tile shows the server's photo)
  #faces = new SvelteMap<string, string | null>();
  #asked = new Set<string>();
  #queue: PlaceAt[] = [];
  #running = 0;
  #listening = false;
  #epoch = 0;
  #controllers = new Set<AbortController>();
  // who waits for answers (settle): woken as each place comes in, and on sign-out
  #waiters = new Set<() => void>();

  /** A place's face once chosen; null where the server's photo stands; undefined while it is looked for. */
  get(place: PlaceAt): string | null | undefined {
    return this.#faces.get(placeKey(place));
  }

  /** About how many place tiles fill the window (a tile is at least 9rem on the desktop's gap): a page asks for that
  many faces first, in its own order, before its tiles ask for theirs. */
  firstScreen() {
    return typeof window === 'undefined' ? 0 : Math.ceil((window.innerWidth * window.innerHeight) / TILE_AREA);
  }

  /** Ask for these places' faces: once each, a few at a time, in the order given. */
  request(places: Iterable<PlaceAt>) {
    if (!authManager.authenticated) {
      return;
    }
    if (!this.#listening) {
      this.#listening = true;
      eventManager.on({ AuthLogout: () => this.#clear() });
    }
    for (const place of places) {
      const key = placeKey(place);
      if (this.#asked.has(key)) {
        continue;
      }
      this.#asked.add(key);
      this.#queue.push(place);
    }
    this.#pump();
  }

  /** Ask for these places' faces and wait until they are all in, or `patience` milliseconds are up. */
  async settle(places: PlaceAt[], patience: number): Promise<void> {
    this.request(places);
    const epoch = this.#epoch;
    const deadline = Date.now() + patience;
    while (
      places.some((place) => this.get(place) === undefined) &&
      Date.now() < deadline &&
      authManager.authenticated &&
      epoch === this.#epoch
    ) {
      await new Promise<void>((resolve) => {
        const wake = () => {
          clearTimeout(timer);
          this.#waiters.delete(wake);
          resolve();
        };
        const timer = setTimeout(wake, Math.max(0, deadline - Date.now()));
        this.#waiters.add(wake);
      });
    }
  }

  #pump() {
    while (this.#running < AT_ONCE && this.#queue.length > 0) {
      const place = this.#queue.shift()!;
      const epoch = this.#epoch;
      this.#running++;
      void this.#load(place, epoch).finally(() => {
        if (epoch === this.#epoch) {
          this.#running = Math.max(0, this.#running - 1);
          this.#wake();
          this.#pump();
        }
      });
    }
  }

  async #load(place: PlaceAt, epoch: number) {
    const key = placeKey(place);
    if (epoch !== this.#epoch) {
      return;
    }
    const controller = new AbortController();
    this.#controllers.add(controller);
    const withTimeout = <T>(ms: number, run: (signal: AbortSignal) => Promise<T>) => {
      if (controller.signal.aborted || epoch !== this.#epoch) {
        return Promise.reject(new Error('aborted'));
      }
      const request = new AbortController();
      const onAbort = () => request.abort();
      controller.signal.addEventListener('abort', onAbort, { once: true });
      const timer = setTimeout(() => request.abort(), ms);
      return run(request.signal).finally(() => {
        clearTimeout(timer);
        controller.signal.removeEventListener('abort', onAbort);
      });
    };
    try {
      // the places' own reach: my photos, my partners' and the Spaces on my timeline (as GET /search/cities')
      const face = await choosePlaceFace(place, {
        looks: (filter, size) =>
          withTimeout(LOOKS_MS, (signal) =>
            searchSmart(
              { smartSearchDto: { query: PLACE_LOOK, filter, size, withSharedSpaces: true } },
              { signal },
            ).then(({ assets }) => assets.items),
          ),
        newest: (filter, size) =>
          withTimeout(QUESTION_MS, (signal) =>
            searchAssets({ metadataSearchDto: { filter, size, withSharedSpaces: true } }, { signal }).then(
              ({ assets }) => assets.items,
            ),
          ),
      });
      if (epoch !== this.#epoch) {
        return;
      }
      this.#faces.set(key, face ?? null);
    } catch {
      if (epoch === this.#epoch) {
        this.#faces.set(key, null);
      }
    } finally {
      this.#controllers.delete(controller);
    }
  }

  #wake() {
    const waiters = [...this.#waiters];
    this.#waiters.clear();
    for (const wake of waiters) {
      wake();
    }
  }

  #clear() {
    this.#epoch++;
    for (const controller of this.#controllers) {
      controller.abort();
    }
    this.#controllers.clear();
    this.#faces.clear();
    this.#asked.clear();
    this.#queue = [];
    this.#running = 0;
    this.#wake();
  }
}

export const placeFaces = new PlaceFaceManager();
