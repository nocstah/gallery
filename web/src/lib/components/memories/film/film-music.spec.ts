import type { MemoryTrack } from '#lib/utils/curator.ts';
import { FilmMusic, unlockFilmSound } from './film-music.svelte';

const track = (id: string): MemoryTrack => ({
  id,
  title: `Song ${id}`,
  artist: 'Someone',
  duration: 200,
  bpm: 100,
  src: `/api/music/${id}`,
});

const url = (src: string) => `https://curator.test${src}`;

describe('FilmMusic', () => {
  // the fades run on animation frames: the test moves the clock and runs the frames waiting
  let now = 0;
  let frames: FrameRequestCallback[] = [];
  let started: HTMLMediaElement[] = [];
  let paused: HTMLMediaElement[] = [];

  const advance = (ms: number) => {
    for (let step = 0; step < ms; step += 50) {
      now += Math.min(50, ms - step);
      const due = frames;
      frames = [];
      for (const frame of due) {
        frame(now);
      }
    }
  };

  const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

  beforeEach(() => {
    now = 0;
    frames = [];
    started = [];
    paused = [];
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    vi.stubGlobal('requestAnimationFrame', (frame: FrameRequestCallback) => {
      frames.push(frame);
      return frames.length;
    });
    vi.stubGlobal('cancelAnimationFrame', () => undefined);
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(function (this: HTMLMediaElement) {
      started.push(this);
      return Promise.resolve();
    });
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(function (this: HTMLMediaElement) {
      paused.push(this);
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('plays the first song from Curator, fading it in', async () => {
    const music = new FilmMusic([track('a'), track('b')], url);

    await music.play(1000);
    const [audio] = started;
    expect(audio.src).toBe('https://curator.test/api/music/a');
    expect(audio.volume).toBe(0);
    expect(music.playing).toBe(true);

    advance(500);
    expect(audio.volume).toBeCloseTo(0.5, 1);
    advance(500);
    expect(audio.volume).toBe(1);
  });

  it('fades out before it pauses', async () => {
    const music = new FilmMusic([track('a')], url);
    await music.play(0);
    const [audio] = started;

    music.pause(400);
    expect(music.playing).toBe(false);
    advance(200);
    expect(audio.volume).toBeCloseTo(0.5, 1);
    expect(paused).not.toContain(audio);
    advance(200);
    expect(audio.volume).toBe(0);
    expect(paused).toContain(audio);
  });

  it('skips to the next song, the one before fading out under it, and comes back round', async () => {
    const music = new FilmMusic([track('a'), track('b')], url);
    await music.play(0);
    const [first] = started;

    music.next();
    await flush();
    const second = started[1];
    expect(music.track?.id).toBe('b');
    expect(second.src).toBe('https://curator.test/api/music/b');
    advance(450);
    expect(first.volume).toBeCloseTo(0.5, 1);
    expect(second.volume).toBeGreaterThan(0);
    advance(1000);
    expect(first.volume).toBe(0);
    expect(paused).toContain(first);
    expect(second.volume).toBe(1);

    music.next();
    expect(music.track?.id).toBe('a');
  });

  it('fades out over the last seconds of the film', async () => {
    const music = new FilmMusic([track('a')], url);
    await music.play(0);
    const [audio] = started;

    music.fadeOut(4000);
    advance(2000);
    expect(audio.volume).toBeCloseTo(0.5, 1);
    advance(2000);
    expect(audio.volume).toBe(0);
    expect(paused).toContain(audio);
  });

  it('says when the browser wants a press before it plays sound', async () => {
    vi.mocked(HTMLMediaElement.prototype.play).mockRejectedValue(new DOMException('no gesture', 'NotAllowedError'));
    const music = new FilmMusic([track('a')], url);

    await music.play();
    expect(music.blocked).toBe(true);
    expect(music.playing).toBe(false);
  });

  it('mutes the song playing and the ones after it', async () => {
    const music = new FilmMusic([track('a'), track('b')], url);
    await music.play(0);

    music.setMuted(true);
    expect(started[0].muted).toBe(true);
    music.next();
    await flush();
    expect(started[1].muted).toBe(true);
  });

  it('goes on silent when no song will load', async () => {
    const music = new FilmMusic([track('a'), track('b')], url);
    await music.play(0);

    started[0].dispatchEvent(new Event('error'));
    await flush();
    expect(music.track?.id).toBe('b');
    started[1].dispatchEvent(new Event('error'));
    expect(music.failed).toBe(true);
    expect(music.available).toBe(false);
  });

  it('plays on an element unlocked in the press, and again for the next film', async () => {
    unlockFilmSound();
    await flush();
    const [unlockedInPress] = started;
    const first = new FilmMusic([track('a')], url);
    first.prepare();

    await first.play(0);
    const elements = started.slice(-1);
    expect(started).toContain(unlockedInPress);
    expect(elements[0].src).toBe('https://curator.test/api/music/a');
    first.destroy();
    expect(elements[0].hasAttribute('src')).toBe(false);

    const second = new FilmMusic([track('b')], url);
    await second.play(0);
    expect(started.at(-1)?.src).toBe('https://curator.test/api/music/b');
    expect(new Set(started.slice(0, 2)).has(started.at(-1)!)).toBe(true);
    second.destroy();
  });

  it('does not let a song that has gone hear its old film', async () => {
    const first = new FilmMusic([track('a'), track('b')], url);
    await first.play(0);
    const audio = started.at(-1)!;
    first.destroy();

    const second = new FilmMusic([track('c')], url);
    await second.play(0);
    expect(started.at(-1)).toBe(audio);
    audio.dispatchEvent(new Event('ended'));
    expect(first.index).toBe(0);
    second.destroy();
  });

  it('says it is loading until the song has started', async () => {
    let start = () => undefined as void;
    vi.mocked(HTMLMediaElement.prototype.play).mockImplementationOnce(
      () => new Promise<void>((resolve) => (start = resolve)),
    );
    const music = new FilmMusic([track('a')], url);
    const playing = music.play(0);
    expect(music.loading).toBe(true);
    start();
    await playing;
    expect(music.loading).toBe(false);
    music.destroy();
  });

  it('has nothing to play without songs', async () => {
    const music = new FilmMusic([], url);

    await music.play();
    expect(started).toEqual([]);
    expect(music.available).toBe(false);
  });

  it('pauses and releases retiring audio elements immediately when destroyed mid-crossfade', async () => {
    const music = new FilmMusic([track('a'), track('b')], url);
    await music.play(0);
    const [first] = started;

    music.next();
    await flush();
    const second = started[1];
    advance(200);
    expect(first.volume).toBeGreaterThan(0);
    expect(paused).not.toContain(first);

    music.destroy();
    expect(paused).toContain(first);
    expect(paused).toContain(second);
    expect(first.hasAttribute('src')).toBe(false);
    expect(second.hasAttribute('src')).toBe(false);

    const volumeAfterDestroy = first.volume;
    advance(2000);
    expect(first.volume).toBe(volumeAfterDestroy);
  });

  it('does not evict an unrelated spare when unlockFilmSound rejects after spares.pop() claimed it', async () => {
    // Drain any spares left by earlier tests in this module.
    const drain = [new FilmMusic([track('x')], url), new FilmMusic([track('y')], url)];
    for (const item of drain) {
      item.prepare();
    }

    let rejectSecond: (error: unknown) => void = () => undefined;
    const unlockedAudio: HTMLMediaElement[] = [];
    vi.mocked(HTMLMediaElement.prototype.play)
      .mockImplementationOnce(function (this: HTMLMediaElement) {
        unlockedAudio.push(this);
        return Promise.resolve();
      })
      .mockImplementationOnce(function (this: HTMLMediaElement) {
        unlockedAudio.push(this);
        return new Promise<void>((_, reject) => {
          rejectSecond = reject;
        });
      });

    unlockFilmSound();
    await flush();
    expect(unlockedAudio).toHaveLength(2);
    const [firstSpare] = unlockedAudio;

    // Claim the second (still-pending) spare before its unlock play() rejects.
    const claimed = new FilmMusic([track('a')], url);
    claimed.prepare();

    rejectSecond(new DOMException('no gesture', 'NotAllowedError'));
    await flush();

    // The unrelated firstSpare must still be in spares and reused by the next FilmMusic.
    const next = new FilmMusic([track('b')], url);
    await next.play(0);
    expect(started.at(-1)).toBe(firstSpare);

    next.destroy();
    claimed.destroy();
  });
});
