import { createFilterState } from '#lib/components/filter-panel/filter-panel.ts';
import { authManager } from '#lib/managers/auth-manager.svelte.ts';
import { eventManager } from '#lib/managers/event-manager.svelte.ts';
import { buildPhotosTimelineOptions } from '#lib/utils/photos-filter-options.ts';
import { placeKey, placeStatsOf, type PlaceKey, type PlaceStats } from '#lib/utils/place-stats.ts';
import { TimeBucketSize, getTimeBuckets } from '@immich/sdk';
import { SvelteMap } from 'svelte/reactivity';

// Local Omarchy layer: how many photos each place holds and the years they span, for the place tiles on Places and
// Explore (DESIGN.md, Places). Gallery lists one photo per city (GET /search/cities) and counts nothing, so each place's
// timeline is asked for by year, exactly as the Photos page filtered to that place asks for it (its city and country,
// partners and Spaces on the timeline, stacks as one), so a tile's count is what it opens. A few at a time, each place
// once per page load: 254 places took half a second. Forgotten on sign-out.

/** places asked for at once */
const AT_ONCE = 6;

class PlaceStatsManager {
  // null: the place's timeline could not be read
  #stats = new SvelteMap<string, PlaceStats | null>();
  #asked = new Set<string>();
  #queue: PlaceKey[] = [];
  #running = 0;
  #listening = false;
  #epoch = 0;
  // per-place caller signals keeping queued/in-flight requests alive (null = uncancelled caller)
  #demands = new Map<string, Set<AbortSignal | null>>();
  #inFlight = new Map<string, AbortController>();
  // who waits for answers (settle): woken as each place comes in, on abort, and on sign-out
  #waiters = new Set<() => void>();

  /** A place's count and years once they are in; undefined before, null when its timeline could not be read. */
  get(place: PlaceKey): PlaceStats | null | undefined {
    return this.#stats.get(placeKey(place));
  }

  /** Whether every one of these places is in, either way. */
  settledAll(places: Iterable<PlaceKey>): boolean {
    for (const place of places) {
      if (!this.#stats.has(placeKey(place))) {
        return false;
      }
    }
    return true;
  }

  /** Ask for these places' counts and years: once each, a few at a time, in the order given. */
  request(places: Iterable<PlaceKey>, signal?: AbortSignal) {
    if (!authManager.authenticated || signal?.aborted) {
      return;
    }
    if (!this.#listening) {
      this.#listening = true;
      eventManager.on({ AuthLogout: () => this.#clear() });
    }
    const keys: string[] = [];
    for (const place of places) {
      const key = placeKey(place);
      if (this.#stats.has(key)) {
        continue;
      }
      keys.push(key);
      let signals = this.#demands.get(key);
      if (!signals) {
        // eslint-disable-next-line svelte/prefer-svelte-reactivity -- internal non-reactive demand set
        signals = new Set();
        this.#demands.set(key, signals);
      }
      signals.add(signal ?? null);
      if (this.#asked.has(key)) {
        continue;
      }
      this.#asked.add(key);
      this.#queue.push(place);
    }
    if (signal && keys.length > 0) {
      const epoch = this.#epoch;
      signal.addEventListener('abort', () => this.#release(keys, signal, epoch), { once: true });
    }
    this.#pump();
  }

  /** Ask for these places and wait until they are all in, or `patience` milliseconds are up. */
  async settle(places: PlaceKey[], patience: number, signal?: AbortSignal): Promise<void> {
    if (signal?.aborted) {
      return;
    }
    this.request(places, signal);
    const epoch = this.#epoch;
    const deadline = Date.now() + patience;
    while (
      !this.settledAll(places) &&
      Date.now() < deadline &&
      authManager.authenticated &&
      epoch === this.#epoch &&
      !signal?.aborted
    ) {
      await new Promise<void>((resolve) => {
        const wake = () => {
          clearTimeout(timer);
          signal?.removeEventListener('abort', wake);
          this.#waiters.delete(wake);
          resolve();
        };
        const timer = setTimeout(wake, Math.max(0, deadline - Date.now()));
        signal?.addEventListener('abort', wake, { once: true });
        this.#waiters.add(wake);
      });
    }
  }

  #release(keys: string[], signal: AbortSignal, epoch: number) {
    if (epoch !== this.#epoch) {
      return;
    }
    // eslint-disable-next-line svelte/prefer-svelte-reactivity -- local lookup for cancelled keys
    const cancelled = new Set<string>();
    for (const key of keys) {
      const signals = this.#demands.get(key);
      if (!signals) {
        continue;
      }
      signals.delete(signal);
      if (signals.size > 0) {
        continue;
      }
      this.#demands.delete(key);
      if (this.#stats.has(key)) {
        continue;
      }
      this.#asked.delete(key);
      cancelled.add(key);
      const controller = this.#inFlight.get(key);
      if (!controller) {
        continue;
      }
      this.#inFlight.delete(key);
      controller.abort();
    }
    if (cancelled.size > 0) {
      this.#queue = this.#queue.filter((place) => !cancelled.has(placeKey(place)));
    }
    this.#wake();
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

  async #load(place: PlaceKey, epoch: number) {
    const key = placeKey(place);
    const userId = authManager.authenticated ? authManager.user.id : undefined;
    if (!userId || epoch !== this.#epoch) {
      return;
    }
    const controller = new AbortController();
    this.#inFlight.set(key, controller);
    try {
      const options = buildPhotosTimelineOptions(
        { ...createFilterState(), city: place.city, country: place.country ?? undefined },
        userId,
      );
      const buckets = await getTimeBuckets(
        { ...authManager.params, ...options, bucketSize: TimeBucketSize.Year },
        { signal: controller.signal },
      );
      if (epoch !== this.#epoch || controller.signal.aborted) {
        return;
      }
      this.#stats.set(key, placeStatsOf(buckets));
      this.#demands.delete(key);
    } catch {
      if (epoch === this.#epoch && !controller.signal.aborted) {
        this.#stats.set(key, null);
        this.#demands.delete(key);
      }
    } finally {
      if (this.#inFlight.get(key) === controller) {
        this.#inFlight.delete(key);
      }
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
    for (const controller of this.#inFlight.values()) {
      controller.abort();
    }
    this.#inFlight.clear();
    this.#demands.clear();
    this.#stats.clear();
    this.#asked.clear();
    this.#queue = [];
    this.#running = 0;
    this.#wake();
  }
}

export const placeStats = new PlaceStatsManager();
