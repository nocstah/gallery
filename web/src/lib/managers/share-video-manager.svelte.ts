// Local Omarchy layer: videos made ready for a chat app on request. The photo viewer's and the tile menu's "Download
// for WhatsApp / Telegram" start one here: Curator makes the file (share.video on its applier, curator/share.py:
// H.264 and AAC in an MP4 the app plays in the chat, sized for its limits), this follows the job and has the browser
// save the file once it is ready. A video asked for again within a week comes straight from Curator's copy.
// components/omarchy/ShareVideoPanel.svelte lists them while they are made.
import { eventManager } from '#lib/managers/event-manager.svelte.ts';
import {
  CuratorError,
  curator,
  curatorIsMine,
  shareVideoUrl,
  type ShareApp,
  type ShareResult,
} from '#lib/utils/curator.ts';

/** the apps as they call themselves (brand names, the same in every language) */
export const SHARE_APPS: Record<ShareApp, string> = { whatsapp: 'WhatsApp', telegram: 'Telegram' };

const POLL_MS = 1500;
const MISSES = 5;

export type ShareItem = {
  key: string;
  assetId: string;
  app: ShareApp;
  /** what the row says until the file has its own name */
  label: string;
  status: 'making' | 'ready' | 'failed';
  /** 0 to 1 while it is made */
  progress: number;
  result?: ShareResult;
  error?: string;
};

class ShareVideoManager {
  items = $state<ShareItem[]>([]);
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
    this.#runs.clear();
    this.#abortTimers();
  }

  /** Make the video ready for the app, then save it. A video already being made for that app is left to finish. */
  start(assetId: string, app: ShareApp, label: string) {
    const key = `${assetId}:${app}`;
    if (this.#item(key)?.status === 'making') {
      return;
    }
    this.items = [
      { key, assetId, app, label, status: 'making', progress: 0 },
      ...this.items.filter((item) => item.key !== key),
    ];
    const epoch = this.#epoch;
    const runId = ++this.#nextRun;
    this.#runs.set(key, runId);
    void this.#make(key, runId, epoch);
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

  async #pollJob(jobId: number, key: string, runId: number, epoch: number): Promise<ShareResult | undefined> {
    let misses = 0;
    for (;;) {
      if (!(await this.#sleep(POLL_MS, epoch)) || !this.#isCurrent(key, runId, epoch)) {
        return undefined;
      }
      if (!curatorIsMine()) {
        continue;
      }
      let jobs;
      try {
        jobs = await curator.jobs(50);
        misses = 0;
      } catch (error) {
        if (!this.#isCurrent(key, runId, epoch)) {
          return undefined;
        }
        if (++misses >= MISSES) {
          throw error;
        }
        continue;
      }
      if (!this.#isCurrent(key, runId, epoch)) {
        return undefined;
      }
      const row = jobs.find((candidate) => candidate.id === jobId);
      if (!row) {
        throw new CuratorError('The video could not be made', 0);
      }
      const live = this.#item(key);
      if (live && row.progress?.total) {
        live.progress = Math.min(1, (row.progress.done ?? 0) / row.progress.total);
      }
      if (row.status === 'done') {
        if (!row.result) {
          throw new CuratorError(row.error ?? 'The video could not be made', 0);
        }
        return row.result as unknown as ShareResult;
      }
      if (row.status !== 'queued' && row.status !== 'running') {
        throw new CuratorError(row.error ?? 'The video could not be made', 0);
      }
    }
  }

  async #make(key: string, runId: number, epoch: number) {
    const item = this.#item(key);
    if (!item || !this.#isCurrent(key, runId, epoch)) {
      return;
    }
    try {
      const answer = await curator.shareVideo(item.assetId, item.app);
      if (!this.#isCurrent(key, runId, epoch)) {
        return;
      }
      let result = answer.ready;
      if (!result && answer.job !== undefined) {
        result = await this.#pollJob(answer.job, key, runId, epoch);
        if (!this.#isCurrent(key, runId, epoch)) {
          return;
        }
      }
      if (!result) {
        throw new CuratorError('The video could not be made', 0);
      }
      const live = this.#item(key);
      if (!live) {
        return;
      }
      live.status = 'ready';
      live.progress = 1;
      live.result = result;
      live.label = result.name;
      if (curatorIsMine()) {
        this.save(live);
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

  /** The browser saves the file (Curator sends it as an attachment, under the name it gave it). */
  save(item: ShareItem) {
    const link = document.createElement('a');
    link.href = shareVideoUrl(item.assetId, item.app);
    link.rel = 'noopener';
    document.body.append(link);
    link.click();
    link.remove();
  }

  retry(key: string) {
    const item = this.#item(key);
    if (item) {
      this.start(item.assetId, item.app, item.label);
    }
  }

  /** The panel's close: the finished ones go, those still being made stay. */
  clearDone() {
    this.items = this.items.filter((item) => item.status === 'making');
  }
}

export const shareVideos = new ShareVideoManager();
