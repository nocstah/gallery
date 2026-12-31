// Local Omarchy layer: QR's bank slips, so that no album wears one for its cover. QR itself wears its icon wherever an
// album's cover shows (AlbumCover, iconCover), but the bank apps' albums (Bank A, Bank B, Bank C) hold nothing but
// slips, and each had one for its cover: amounts, names and a QR code, legible on the Albums page's larger covers. Such an
// album wears QR's icon too. The Albums page reads QR's photos in its load, so no slip shows before they are known, once
// per page load and again when QR's count says they changed; elsewhere AlbumCover goes by what was read last. Ctrl+K
// reads them when it opens, and leaves them out of every row, cover and preview it shows (utils/slips). Only the owner
// has QR (managers/special-albums).
import { eventManager } from '#lib/managers/event-manager.svelte.ts';
import { qrManager } from '#lib/managers/special-albums.svelte.ts';
import { searchAssets } from '@immich/sdk';
import { SvelteSet } from 'svelte/reactivity';

/** QR's photos read per request, page after page. */
const PAGE = 1000;

export class SlipCoverManager {
  #ids = new SvelteSet<string>();
  /** QR's count when its photos were read */
  #count: number | undefined;
  #reading: Promise<void> | undefined;
  /** whether a read has ended (or found no QR to read) */
  #settled = $state(false);
  #epoch = 0;

  constructor() {
    eventManager.on({ AuthLogout: () => this.reset() });
  }

  reset() {
    this.#epoch++;
    this.#ids.clear();
    this.#count = undefined;
    this.#reading = undefined;
    this.#settled = false;
  }

  /** Whether a photo is one of QR's slips, as last read. */
  isSlip(assetId: string | null | undefined) {
    return !!assetId && this.#ids.has(assetId);
  }

  /**
  Whether QR's slips are known, so a cover can show without being one of them: once read (or tried: a failed first
  read shows the covers as they come, as the Albums page does), and at once for an account without QR.
  */
  get known() {
    return !qrManager.offered || this.#settled;
  }

  /** Reads QR's photos, unless they were read at the count QR has now; a failed read keeps what was read before. */
  async load() {
    if (!qrManager.offered) {
      return;
    }
    const epoch = this.#epoch;
    const albumId = await qrManager.ready();
    if (epoch !== this.#epoch) {
      return;
    }
    if (!albumId) {
      this.#ids.clear();
      this.#count = undefined;
      this.#settled = true;
      return;
    }
    if (this.#count !== undefined && this.#count === qrManager.count) {
      return;
    }
    if (!this.#reading) {
      const task = this.#read(albumId, epoch).finally(() => {
        if (this.#reading === task) {
          this.#reading = undefined;
        }
      });
      this.#reading = task;
    }
    return this.#reading;
  }

  async #read(albumId: string, epoch: number) {
    const count = qrManager.count;
    try {
      const ids: string[] = [];
      for (let page = 1; ; page++) {
        const { assets } = await searchAssets({ metadataSearchDto: { albumIds: [albumId], size: PAGE, page } });
        if (epoch !== this.#epoch) {
          return;
        }
        ids.push(...assets.items.map(({ id }) => id));
        if (!assets.nextPage) {
          break;
        }
      }
      if (epoch !== this.#epoch) {
        return;
      }
      // in one go, so the covers change once
      this.#ids.clear();
      for (const id of ids) {
        this.#ids.add(id);
      }
      this.#count = count;
    } catch {
      // the covers stay as they were read last (none, the first time)
    } finally {
      if (epoch === this.#epoch) {
        this.#settled = true;
      }
    }
  }
}

export const slipCovers = new SlipCoverManager();
