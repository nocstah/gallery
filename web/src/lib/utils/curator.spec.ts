import { authManager } from '#lib/managers/auth-manager.svelte.ts';
import {
  CuratorError,
  curator,
  curatorIsMine,
  forgetLinkFilm,
  safeInternalHref,
  waitForJob,
  type JobRow,
} from '#lib/utils/curator.ts';
import { preferencesFactory } from '#test/kioku/factories/preferences-factory.ts';
import { userAdminFactory } from '#test/kioku/factories/user-factory.ts';
import { resetAuth } from '#test/unit/gallery-auth.ts';

// Local Omarchy layer: the one gate in front of Curator's tools. Curator acts for its owner only, the owner of its API
// key, who is this server's admin; any other account (a family member's) is offered none of them.

const signIn = (isAdmin: boolean) => {
  authManager.setUser(userAdminFactory.build({ isAdmin }));
  authManager.setPreferences(preferencesFactory.build());
};

describe('curatorIsMine', () => {
  afterEach(() => {
    resetAuth();
  });

  it('is false while nobody is signed in (a shared link), without reading a user that is not there', () => {
    expect(curatorIsMine()).toBe(false);
  });

  it("is true for the server's admin, whose key Curator holds", () => {
    signIn(true);
    expect(curatorIsMine()).toBe(true);
  });

  it("is false for a family member's account", () => {
    signIn(false);
    expect(curatorIsMine()).toBe(false);
  });

  it('follows a sign-out and the next sign-in in the same tab', () => {
    signIn(true);
    expect(curatorIsMine()).toBe(true);
    resetAuth();
    expect(curatorIsMine()).toBe(false);
    signIn(false);
    expect(curatorIsMine()).toBe(false);
  });

  it('is false on a shared link even when the admin is signed in', () => {
    signIn(true);
    const sharedLinkSpy = vi.spyOn(authManager, 'isSharedLink', 'get').mockReturnValue(true);
    try {
      expect(curatorIsMine()).toBe(false);
    } finally {
      sharedLinkSpy.mockRestore();
    }
  });
});

describe('safeInternalHref', () => {
  it.each(['/inbox', '/inbox?tab=jobs#failed', '/utilities/duplicates', '/people/person-1', '/'])(
    'allows same-origin relative path %s',
    (href) => {
      expect(safeInternalHref(href)).toBe(href);
    },
  );

  it.each([
    null,
    undefined,
    '',
    'javascript:alert(1)',
    'JavaScript:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    'https://evil.example/phish',
    'http://evil.example/phish',
    '//evil.example/phish',
    String.raw`/\evil.example/phish`,
    '/\t/evil.example',
    '/\n/evil.example',
    '/\r/evil.example',
    '/\t\\evil.example',
    '/inbox\u{0000}',
    '/inbox\u{007F}',
    ' /inbox',
  ])('rejects unsafe link %j', (href) => {
    expect(safeInternalHref(href)).toBeUndefined();
  });
});

// Local Omarchy layer: a vault's private Gallery is the vault edition (gallery/edition), which has no Curator at all.
describe("in a vault's Gallery", () => {
  beforeEach(() => {
    vi.stubEnv('VITE_KIOKU_EDITION', 'vault');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    resetAuth();
  });

  it("is nobody's, not even the admin's", () => {
    signIn(true);
    expect(curatorIsMine()).toBe(false);
  });

  it('fails every call as when Curator is not answering, before any request', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch');
    signIn(true);
    await expect(curator.inbox()).rejects.toMatchObject({ status: 0 });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('waitForJob', () => {
  const done: JobRow = {
    id: 7,
    kind: 'share.video',
    status: 'done',
    progress: {},
    result: null,
    error: null,
    created_at: '2026-10-16T05:00:00Z',
    started_at: null,
    finished_at: null,
  };

  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    resetAuth();
  });

  it('exits immediately without fetching when another account is signed in or nobody is signed in', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(() => Promise.resolve(Response.json([done])));
    signIn(false);
    await expect(waitForJob(7, undefined, 100)).resolves.toBeUndefined();
    expect(fetchMock).not.toHaveBeenCalled();

    resetAuth();
    await expect(waitForJob(7, undefined, 100)).resolves.toBeUndefined();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('polls until the job finishes when signed in as the owner and calls onProgress', async () => {
    const running: JobRow = { ...done, status: 'running', progress: { done: 1, total: 2 } };
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(Response.json([running]))
      .mockResolvedValueOnce(Response.json([done]));
    signIn(true);
    const onProgress = vi.fn();

    const waiting = waitForJob(7, onProgress, 100);
    await vi.advanceTimersByTimeAsync(100);
    await expect(waiting).resolves.toEqual(done);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(onProgress).toHaveBeenNthCalledWith(1, running);
    expect(onProgress).toHaveBeenNthCalledWith(2, done);
  });

  it('stops polling immediately after logout instead of spinning indefinitely', async () => {
    const running: JobRow = { ...done, status: 'running' };
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(() => Promise.resolve(Response.json([running])));
    signIn(true);

    const waiting = waitForJob(7, undefined, 100);
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    resetAuth();
    await vi.advanceTimersByTimeAsync(100);
    await expect(waiting).resolves.toBeUndefined();
    await vi.advanceTimersByTimeAsync(1000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('aborts cleanly via AbortSignal before polling, during sleep, and mid-fetch', async () => {
    const running: JobRow = { ...done, status: 'running' };
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(() => Promise.resolve(Response.json([running])));
    signIn(true);

    // pre-aborted signal exits immediately without fetching
    const preAborted = new AbortController();
    preAborted.abort();
    await expect(waitForJob(7, undefined, 100, preAborted.signal)).resolves.toBeUndefined();
    expect(fetchMock).not.toHaveBeenCalled();

    // aborting during the sleep interval wakes immediately and clears the timer
    const timersBefore = vi.getTimerCount();
    const sleepController = new AbortController();
    const sleeping = waitForJob(7, undefined, 10_000, sleepController.signal);
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(timersBefore + 1);
    sleepController.abort();
    await expect(sleeping).resolves.toBeUndefined();
    expect(vi.getTimerCount()).toBe(timersBefore);

    // aborting mid-fetch returns undefined instead of throwing CuratorError
    fetchMock.mockImplementationOnce(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          (init as RequestInit | undefined)?.signal?.addEventListener('abort', () =>
            reject(new DOMException('Aborted', 'AbortError')),
          );
        }),
    );
    const fetchController = new AbortController();
    const fetching = waitForJob(7, undefined, 100, fetchController.signal);
    fetchController.abort();
    await expect(fetching).resolves.toBeUndefined();
  });
});

describe("a memory link's film", () => {
  // Curator's address as the browser asks it: the page's host on Curator's port, over http locally
  const api = (path: string) => `${location.protocol}//${location.hostname}:2290/api${path}`;
  const answers = (...replies: (Response | Error)[]) => {
    const fetchMock = vi.spyOn(globalThis, 'fetch');
    for (const reply of replies) {
      if (reply instanceof Error) {
        fetchMock.mockRejectedValueOnce(reply);
      } else {
        fetchMock.mockResolvedValueOnce(reply);
      }
    }
    return fetchMock;
  };
  const shares = { shares: { link: { memoryId: 'memory', music: true } } };

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('asks Curator which links play a film, with the session cookie', async () => {
    const fetchMock = answers(Response.json(shares));

    await expect(curator.memoryShares()).resolves.toEqual(shares);
    expect(fetchMock).toHaveBeenCalledWith(
      api('/memories/shares'),
      expect.objectContaining({ credentials: 'include' }),
    );
  });

  it("asks Curator to forget a link's film once Gallery has deleted the link", async () => {
    const fetchMock = answers(Response.json({ forgotten: true, songs: 1 }));

    await expect(curator.forgetMemoryShare('memory one', 'link')).resolves.toEqual({ forgotten: true, songs: 1 });
    expect(fetchMock).toHaveBeenCalledWith(api('/memories/memory%20one/share/link'), {
      method: 'DELETE',
      credentials: 'include',
      headers: undefined,
    });
  });

  it("gives Curator's refusal and its reason, or says Curator is not answering", async () => {
    answers(
      Response.json({ detail: 'Gallery still has this link; turn it off first' }, { status: 409 }),
      new TypeError('Failed to fetch'),
    );

    const refused = await curator.forgetMemoryShare('memory', 'link').catch((error: unknown) => error);
    expect(refused).toBeInstanceOf(CuratorError);
    expect(refused).toMatchObject({ status: 409, message: 'Gallery still has this link; turn it off first' });
    await expect(curator.forgetMemoryShare('memory', 'link')).rejects.toMatchObject({
      status: 0,
      message: 'Curator is not answering',
    });
  });

  it('forgets the film of a link Curator kept one for, under the memory it plays', async () => {
    const fetchMock = answers(Response.json(shares), Response.json({ forgotten: true, songs: 0 }));

    await expect(forgetLinkFilm('link')).resolves.toBe('forgotten');
    expect(fetchMock).toHaveBeenLastCalledWith(api('/memories/memory/share/link'), expect.anything());
  });

  it('asks nothing more for a link that plays no film', async () => {
    const fetchMock = answers(Response.json(shares));

    await expect(forgetLinkFilm('another link')).resolves.toBe('none');
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it('leaves the film to the nightly sweep when Curator refuses or does not answer, and never throws', async () => {
    answers(Response.json(shares), Response.json({ detail: 'Gallery did not say' }, { status: 502 }));
    await expect(forgetLinkFilm('link')).resolves.toBe('later');

    answers(Response.json(shares), new TypeError('Failed to fetch'));
    await expect(forgetLinkFilm('link')).resolves.toBe('later');
  });

  it('is unsure when Curator cannot say which links play a film', async () => {
    const fetchMock = answers(new TypeError('Failed to fetch'));

    await expect(forgetLinkFilm('link')).resolves.toBe('unsure');
    expect(fetchMock).toHaveBeenCalledOnce();
  });
});
