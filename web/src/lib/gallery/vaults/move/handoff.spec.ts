/* eslint-disable unicorn/prefer-https -- Kioku's own page and the vault chooser's receiver are http on this computer's
   own addresses, which this rule takes for public hosts */
import {
  canMoveToVault,
  createMoveSession,
  dropMoveSession,
  handOffMove,
  MOVE_DEVICE,
  MOVE_SESSION_SECONDS,
  unlockMoveSession,
  VAULT_HANDOFF_URL,
  VAULT_MOVE_URI,
} from './handoff';

const { createSession, deleteSession, unlockAuthSession, logout } = vi.hoisted(() => ({
  createSession: vi.fn(),
  deleteSession: vi.fn(),
  unlockAuthSession: vi.fn(),
  logout: vi.fn(),
}));
vi.mock('@immich/sdk', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@immich/sdk')>()),
  createSession,
  deleteSession,
  unlockAuthSession,
  logout,
}));

const desktop = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/140.0.0.0';
const here = new URL('http://kioku.localhost:2283/photos');
const owner = { id: 'owner-id', isAdmin: true };
const mine = { ownerId: 'owner-id', isTrashed: false };
const session = { id: '6a3c3a9e-1f6b-4f53-9b2e-6f0f7f0c1d11', token: 'SyntheticMoveToken0123456789' };
const offer = { assets: ['asset-one', 'asset-two'], albums: [], locked: true, resume: false, counts: { photos: 2 } };

describe('canMoveToVault', () => {
  it("is offered on this desktop's own Gallery to its owner, for the owner's own photos", () => {
    expect(canMoveToVault(here, desktop, owner, [mine, mine])).toBe(true);
    expect(canMoveToVault(here, desktop, owner, [], { album: true })).toBe(true);
  });

  it.each([
    ['nobody signed in', here, desktop, undefined, [mine], {}],
    ['someone other than the owner', here, desktop, { id: 'owner-id', isAdmin: false }, [mine], {}],
    ['a shared link', here, desktop, owner, [mine], { sharedLink: true }],
    ['another person’s photo', here, desktop, owner, [mine, { ownerId: 'someone', isTrashed: false }], {}],
    ['a trashed photo', here, desktop, owner, [{ ...mine, isTrashed: true }], {}],
    ['an offline photo', here, desktop, owner, [{ ...mine, isOffline: true }], {}],
    ['no photo at all', here, desktop, owner, [], {}],
    ['a remote host', new URL('https://photos.example.com/photos'), desktop, owner, [mine], {}],
    ['a vault’s own port', new URL('http://vault-0123456789.localhost:2299/photos'), desktop, owner, [mine], {}],
    ['a phone', here, 'Mozilla/5.0 (Linux; Android 16) Mobile', owner, [mine], {}],
  ])('is not offered for %s', (_, url, agent, who, items, options) => {
    expect(canMoveToVault(url, agent, who, items, options)).toBe(false);
  });

  it('is never offered inside a vault, whose Gallery is the vault edition', () => {
    vi.stubEnv('VITE_KIOKU_EDITION', 'vault');
    expect(canMoveToVault(here, desktop, owner, [mine])).toBe(false);
    vi.unstubAllEnvs();
  });
});

describe('the move session', () => {
  beforeEach(() => vi.clearAllMocks());

  it('is a child session of the owner’s own, named Kioku move, for at most 6 h', async () => {
    createSession.mockResolvedValue({ ...session, deviceType: MOVE_DEVICE });
    expect(await createMoveSession()).toEqual(session);
    expect(createSession).toHaveBeenCalledWith({
      sessionCreateDto: { duration: MOVE_SESSION_SECONDS, deviceType: MOVE_DEVICE },
    });
    expect(MOVE_SESSION_SECONDS).toBe(21_600);
  });

  it('is the only session the PIN unlocks: its token in the header, and no credentials', async () => {
    await unlockMoveSession(session, '123456');
    expect(unlockAuthSession).toHaveBeenCalledWith(
      { sessionUnlockDto: { pinCode: '123456' } },
      { headers: { 'x-immich-user-token': session.token }, credentials: 'omit' },
    );
  });

  it('is deleted with DELETE /sessions/{id}, never with logout', async () => {
    deleteSession.mockRejectedValue(new Error('gone already'));
    await dropMoveSession(session);
    expect(deleteSession).toHaveBeenCalledWith({ id: session.id });
    expect(logout).not.toHaveBeenCalled();
  });
});

describe('handOffMove', () => {
  beforeEach(() => vi.clearAllMocks());

  const timing = (answers: Array<number | Error>) => {
    const send = vi.fn(() => {
      const answer = answers.shift() ?? new TypeError('Failed to fetch');
      return answer instanceof Error ? Promise.reject(answer) : Promise.resolve(new Response(null, { status: answer }));
    });
    let clock = 0;
    const sleep = vi.fn((ms: number) => {
      clock += ms;
      return Promise.resolve();
    });
    return { send, sleep, now: () => clock };
  };

  it('posts the offer to the chooser on 127.0.0.1:2298 without credentials, and keeps nothing on a 202', async () => {
    const t = timing([202]);
    expect(await handOffMove(offer, session, t)).toBe('accepted');
    expect(t.send).toHaveBeenCalledTimes(1);
    const [url, init] = t.send.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('http://127.0.0.1:2298/kioku-vault/handoff');
    expect(url).toBe(VAULT_HANDOFF_URL);
    expect(init).toMatchObject({ method: 'POST', mode: 'cors', credentials: 'omit', referrerPolicy: 'no-referrer' });
    expect(init.headers).toEqual({ 'Content-Type': 'application/json' });
    expect(JSON.parse(init.body as string)).toEqual({
      v: 1,
      token: session.token,
      session: session.id,
      assets: offer.assets,
      albums: [],
      locked: true,
      resume: false,
      counts: { photos: 2 },
    });
    expect(deleteSession).not.toHaveBeenCalled();
  });

  it('carries no vault: nothing but the ids, the token and numbers', async () => {
    const t = timing([202]);
    await handOffMove(offer, session, t);
    const body = JSON.parse((t.send.mock.calls[0] as unknown as [string, RequestInit])[1].body as string);
    expect(Object.keys(body).sort()).toEqual([
      'albums',
      'assets',
      'counts',
      'locked',
      'resume',
      'session',
      'token',
      'v',
    ]);
    expect(JSON.stringify(body)).not.toMatch(/vault/i);
  });

  it('retries every 0.5 s while the chooser opens, then hands over', async () => {
    const t = timing([new TypeError('Failed to fetch'), new TypeError('Failed to fetch'), 202]);
    expect(await handOffMove(offer, session, t)).toBe('accepted');
    expect(t.send).toHaveBeenCalledTimes(3);
    expect(t.sleep.mock.calls).toEqual([[500], [500]]);
  });

  it('gives up after 60 s and deletes the session, never with logout', async () => {
    const t = timing([]);
    expect(await handOffMove(offer, session, t)).toBe('unanswered');
    expect(t.send).toHaveBeenCalledTimes(121);
    expect(deleteSession).toHaveBeenCalledWith({ id: session.id });
    expect(logout).not.toHaveBeenCalled();
  });

  it.each([
    [409, 'busy'],
    [403, 'refused'],
    [400, 'refused'],
    [413, 'refused'],
  ])('stops at the first answer, %i, and deletes the session', async (status, result) => {
    const t = timing([status]);
    expect(await handOffMove(offer, session, t)).toBe(result);
    expect(t.send).toHaveBeenCalledTimes(1);
    expect(deleteSession).toHaveBeenCalledWith({ id: session.id });
  });

  it('opens the chooser with the one fixed link', () => {
    expect(VAULT_MOVE_URI).toBe('kioku-vault://move');
  });
});
