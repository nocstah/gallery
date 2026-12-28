// Local Omarchy layer: a memory's film saved as video, on request from the film's ⋮ (Save as video, Curator's owner
// only). The film hands over the plan it plays (film-plan.ts) and the song playing; Curator draws the same film into an
// MP4 (film.render on its applier, curator/film.py: 1080p at 30 fps, the drift, crossfades, title card, story and song
// as the browser plays them), this follows the job and has the browser save "<title>.mp4" once it is ready.
// components/omarchy/FilmVideoPanel.svelte shows how far it has got in the bottom-left corner, as the videos for chat
// apps and the photo books do, and it lives as long as the page.
import { curatorOffers } from '#lib/gallery/libraries/library-context.svelte.ts';
import { eventManager } from '#lib/managers/event-manager.svelte.ts';
import SharedLinkCreateModal from '#lib/modals/SharedLinkCreateModal.svelte';
import {
  CuratorError,
  FILM_MOST_SECONDS,
  curator,
  curatorIsMine,
  filmFileUrl,
  type FilmJob,
  type FilmRequest,
  type FilmResult,
} from '#lib/utils/curator.ts';
import { modalManager } from '@immich/ui';

export type FilmItem = {
  /** the memory's id: one film of a memory at a time */
  key: string;
  request: FilmRequest;
  /** what the row says: the memory's title */
  label: string;
  status: 'making' | 'ready' | 'failed';
  /** waiting in Curator's queue, reading the photos, drawing the frames */
  stage: 'waiting' | 'reading' | 'frames';
  /** 0 to 1 while it is made */
  progress: number;
  jobId?: number;
  result?: FilmResult;
  error?: string;
  /** longer than Curator saves: never asked for */
  tooLong?: boolean;
  action: 'download' | 'share' | 'prepare';
  sharing?: boolean;
  shareError?: string;
  assetId?: string;
};

const POLL_MS = 1500;
// answers that may go missing in a row (Curator restarting: the job itself survives that) before the film counts as
// failed
const MISSES = 5;

/** How far a film has got, 0 to 1: reading the photos is the first twentieth, the frames the rest. */
export const filmProgress = (job: Pick<FilmJob, 'status' | 'progress'>) => {
  if (job.status === 'done') {
    return 1;
  }
  const { note, done = 0, total = 0 } = job.progress ?? {};
  if (note === 'frames' && total > 0) {
    return 0.05 + 0.95 * Math.min(1, done / total);
  }
  return note === 'reading' ? 0.02 : 0;
};

class FilmVideoManager {
  shareDialogOpen = $state(false);
  items = $state<FilmItem[]>([]);
  #available = $state(false);
  #checked = false;
  #epoch = 0;
  #nextRun = 0;
  #runs = new Map<string, number>();
  #timers = new Set<{ timer: ReturnType<typeof setTimeout>; wake: () => void }>();

  constructor() {
    eventManager.on({ AuthLogout: () => this.reset() });
  }

  reset() {
    this.#epoch++;
    this.items = [];
    this.shareDialogOpen = false;
    this.#available = false;
    this.#checked = false;
    this.#runs.clear();
    this.#abortTimers();
  }

  /** Curator answers, saves films and works for whoever is signed in (curatorIsMine), where this library's Curator has
  its memories (gallery/libraries): until then the ⋮ leaves it out */
  get available() {
    return this.#available && curatorIsMine() && curatorOffers('memories');
  }

  /** Asked once a page load, by the panel once Curator's owner is signed in; never where this library's Curator has no
  memories. */
  check() {
    if (this.#checked || !curatorIsMine() || !curatorOffers('memories')) {
      return;
    }
    this.#checked = true;
    const epoch = this.#epoch;
    curator
      .kinds()
      .then((kinds) => {
        if (epoch === this.#epoch) {
          this.#available = kinds.some(({ kind }) => kind === 'film.render');
        }
      })
      .catch(() => {
        if (epoch === this.#epoch) {
          this.#available = false;
        }
      });
  }

  /** Save the film as video, then the file. A film of the same memory already being made is left to finish. */
  start(request: FilmRequest, label: string, action: FilmItem['action'] = 'download') {
    const key = JSON.stringify({ ...request, title: request.title ?? label });
    const previous = this.#item(key);
    if (previous?.status === 'making') {
      if (action === 'share') {
        previous.action = 'share';
      }
      return previous;
    }
    if (previous?.status === 'ready') {
      if (action === 'share') {
        void this.share(previous);
      } else if (action === 'download') {
        this.save(previous);
      }
      return previous;
    }
    const tooLong = request.plan.duration > FILM_MOST_SECONDS;
    const item: FilmItem = {
      key,
      request,
      label,
      status: tooLong ? 'failed' : 'making',
      stage: 'waiting',
      progress: 0,
      tooLong,
      action,
    };
    this.items = [item, ...this.items.filter((other) => other.key !== key)];
    const epoch = this.#epoch;
    const runId = ++this.#nextRun;
    this.#runs.set(key, runId);
    if (!tooLong) {
      void this.#make(key, runId, epoch);
    }
    return this.#item(key)!;
  }

  /** Prepare privately while the sharing sheet shows progress; publishing remains the sheet's action. */
  async prepare(request: FilmRequest, label: string) {
    const epoch = this.#epoch;
    const item = this.start(request, label, 'prepare');
    const runId = this.#runs.get(item.key);
    while (item.status === 'making') {
      if (epoch !== this.#epoch || this.#runs.get(item.key) !== runId) {
        throw new Error('Cancelled');
      }
      await this.#sleep(250, epoch);
    }
    if (epoch !== this.#epoch || this.#runs.get(item.key) !== runId) {
      throw new Error('Cancelled');
    }
    if (item.status !== 'ready' || item.jobId === undefined) {
      // the sheet says what failed (the video); this carries only Curator's reason, when it gave one
      throw new Error(item.error ?? '');
    }
    return item;
  }

  #item(key: string) {
    return this.items.find((item) => item.key === key);
  }

  #isCurrent(key: string, runId: number, epoch: number) {
    return epoch === this.#epoch && this.#runs.get(key) === runId;
  }

  #sleep(ms: number, epoch: number): Promise<boolean> {
    if (epoch !== this.#epoch) {
      return Promise.resolve(false);
    }
    return new Promise<boolean>((resolve) => {
      const entry = {
        timer: undefined as unknown as ReturnType<typeof setTimeout>,
        wake: () => {
          clearTimeout(entry.timer);
          this.#timers.delete(entry);
          resolve(epoch === this.#epoch);
        },
      };
      entry.timer = setTimeout(entry.wake, ms);
      this.#timers.add(entry);
    });
  }

  #abortTimers() {
    for (const entry of this.#timers) {
      entry.wake();
    }
  }

  async #make(key: string, runId: number, epoch: number) {
    const item = this.#item(key);
    if (!item || !this.#isCurrent(key, runId, epoch)) {
      return;
    }
    try {
      const { job } = await curator.saveFilm({ ...item.request, title: item.request.title ?? item.label });
      if (!this.#isCurrent(key, runId, epoch)) {
        return;
      }
      const started = this.#item(key);
      if (!started) {
        return;
      }
      started.jobId = job;
      let misses = 0;
      for (;;) {
        if (!(await this.#sleep(POLL_MS, epoch)) || !this.#isCurrent(key, runId, epoch)) {
          return;
        }
        // while another account is signed in in the tab, the owner's film is not asked about (curatorIsMine)
        if (!curatorIsMine()) {
          continue;
        }
        let row: FilmJob;
        try {
          row = await curator.film(job);
          misses = 0;
        } catch (error) {
          if (!this.#isCurrent(key, runId, epoch)) {
            return;
          }
          if (++misses >= MISSES) {
            throw error;
          }
          continue;
        }
        if (!this.#isCurrent(key, runId, epoch)) {
          return;
        }
        const live = this.#item(key);
        if (live?.jobId !== job) {
          return; // closed, or asked for again
        }
        live.stage = row.status === 'queued' ? 'waiting' : (row.progress?.note ?? 'reading');
        live.progress = filmProgress(row);
        if (row.status === 'done' && row.result) {
          live.status = 'ready';
          live.result = row.result;
          live.label = row.result.name.replace(/\.mp4$/, '');
          if (live.action === 'share') {
            await this.share(live);
          } else if (live.action === 'download' && curatorIsMine()) {
            this.save(live);
          }
          return;
        }
        if (row.status !== 'queued' && row.status !== 'running') {
          throw new CuratorError(row.error ?? 'The film could not be saved', 0);
        }
      }
    } catch (error) {
      if (!this.#isCurrent(key, runId, epoch)) {
        return;
      }
      const live = this.#item(key);
      if (live) {
        live.status = 'failed';
        live.error = error instanceof Error ? error.message : String(error);
      }
    }
  }

  /** The browser saves the file (Curator sends it as an attachment, under the memory's title). */
  save(item: FilmItem) {
    if (item.jobId === undefined) {
      return;
    }
    const link = document.createElement('a');
    link.href = filmFileUrl(item.jobId);
    link.rel = 'noopener';
    document.body.append(link);
    link.click();
    link.remove();
  }

  /** Prepare a private archive copy, then let the owner create an expiring/password-protected public link. */
  async share(item: FilmItem) {
    if (item.jobId === undefined || item.sharing || this.shareDialogOpen || !curatorIsMine()) {
      return;
    }
    const epoch = this.#epoch;
    let opened = false;
    item.sharing = true;
    item.shareError = undefined;
    try {
      const kept = item.assetId ? { assetId: item.assetId } : await curator.keepFilm(item.jobId);
      if (epoch !== this.#epoch) {
        return;
      }
      const { assetId } = kept;
      item.assetId = assetId;
      if (curatorIsMine() && !this.shareDialogOpen) {
        this.shareDialogOpen = true;
        opened = true;
        await modalManager.show(SharedLinkCreateModal, { assetIds: [assetId] });
      }
    } catch (error) {
      if (epoch === this.#epoch) {
        item.shareError = error instanceof Error ? error.message : String(error);
      }
    } finally {
      if (opened && epoch === this.#epoch) {
        this.shareDialogOpen = false;
      }
      item.sharing = false;
    }
  }

  retry(key: string) {
    const item = this.#item(key);
    if (item && !item.tooLong) {
      this.start(item.request, item.request.title ?? item.label, item.action);
    }
  }

  /** The panel's close: the finished ones go, those still being made stay. */
  clearDone() {
    this.items = this.items.filter((item) => item.status === 'making' || item.sharing);
  }
}

export const filmVideos = new FilmVideoManager();
