/* eslint-disable unicorn/prefer-https -- a library's address is http on this computer's own names, and the checks below
   refuse the other kinds by example */
import {
  SECOND_CURATOR_FEATURES,
  libraryContextFile,
  mainLibrary,
  secondLibrary,
  secondOffering,
  secondWithCurator,
  serving,
} from '#test/kioku/factories/library-context-factory.ts';
import type { MockInstance } from 'vitest';
import {
  curatorOffers,
  currentLibrary,
  isMainLibrary,
  libraries,
  libraryCuratorPort,
  libraryHas,
  listsSeveralLibraries,
  loadLibraryContext,
  otherLibraries,
  resetLibraryContext,
  whenLibraryKnown,
} from './library-context.svelte';
import {
  CURATOR_FEATURES,
  LIBRARY_CONTEXT_URL,
  MalformedLibraryContext,
  libraryAddress,
  parseLibraryContext,
} from './library-file';

// Local Omarchy layer: which library a Kioku page is in comes from one static file in that library's web root. Without
// a file, or with one that does not load or does not hold what it should, Kioku is the one library it always was.

const second = () => libraryContextFile(secondLibrary);

const answer = (body: BodyInit | null, init: ResponseInit = {}) =>
  vi.fn<typeof fetch>().mockImplementation(() => Promise.resolve(new Response(body, init)));
const file = (data: unknown) =>
  answer(JSON.stringify(data), { status: 200, headers: { 'content-type': 'application/json' } });

const expectOneLibrary = () => {
  expect(currentLibrary()).toBeUndefined();
  expect(isMainLibrary()).toBe(true);
  expect(libraryHas('curator')).toBe(true);
  expect(libraryHas('specialAlbums')).toBe(true);
  expect(libraryHas('vaults')).toBe(true);
  expect(libraryCuratorPort()).toBeUndefined();
  for (const feature of CURATOR_FEATURES) {
    expect(curatorOffers(feature), feature).toBe(true);
  }
  expect(libraries()).toEqual([]);
  expect(listsSeveralLibraries()).toBe(false);
};

const expectUnresolved = () => {
  expect(currentLibrary()).toBeUndefined();
  expect(isMainLibrary()).toBe(false);
  expect(libraryHas('curator')).toBe(false);
  expect(libraryHas('specialAlbums')).toBe(false);
  expect(libraryHas('vaults')).toBe(false);
  expect(libraryCuratorPort()).toBeUndefined();
  for (const feature of CURATOR_FEATURES) {
    expect(curatorOffers(feature), feature).toBe(false);
  }
  expect(libraries()).toEqual([]);
  expect(listsSeveralLibraries()).toBe(false);
};

describe('the library context', () => {
  let warn: MockInstance;

  beforeEach(() => {
    resetLibraryContext();
    warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    warn.mockRestore();
    vi.unstubAllEnvs();
    resetLibraryContext();
  });

  it('is one library with every feature before anything is read', () => {
    expectOneLibrary();
  });

  it('reads its file once, same-origin and past every cache, and says which library this is', async () => {
    const fetchMock = file(second());
    await loadLibraryContext(fetchMock);
    await loadLibraryContext(fetchMock);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(
      LIBRARY_CONTEXT_URL,
      expect.objectContaining({ cache: 'no-store', credentials: 'same-origin' }),
    );
    expect(LIBRARY_CONTEXT_URL).toBe('/kioku-library.json');
    expect(currentLibrary()).toEqual({ id: 'second', name: 'Second', colour: '#3d7fa6' });
    expect(isMainLibrary()).toBe(false);
    expect(libraryHas('curator')).toBe(false);
    expect(libraryHas('specialAlbums')).toBe(false);
    expect(libraryHas('vaults')).toBe(false);
    expect(libraries().map(({ id }) => id)).toEqual(['main', 'second']);
    expect(otherLibraries()).toEqual([mainLibrary]);
    expect(listsSeveralLibraries()).toBe(true);
    expect(warn).not.toHaveBeenCalled();
  });

  it("reads Main's file as Main, with every feature its file offers", async () => {
    await loadLibraryContext(serving(libraryContextFile(mainLibrary)));

    expect(isMainLibrary()).toBe(true);
    expect(currentLibrary()?.name).toBe('Main');
    expect(libraryHas('curator')).toBe(true);
    expect(libraryHas('vaults')).toBe(true);
    expect(otherLibraries()).toEqual([secondLibrary]);
  });

  it.each([
    ['a missing file (404)', () => answer(null, { status: 404 })],
    ["the server refusing JSON for a page it doesn't have (406)", () => answer('', { status: 406 })],
    ['a removed file (410)', () => answer(null, { status: 410 })],
    [
      "the app's own page in the file's place (text/html)",
      () => answer('<!doctype html>', { headers: { 'content-type': 'text/html' } }),
    ],
    [
      "the app's own page without a text/html content-type",
      () => answer('\u{FEFF}  <!doctype html><html></html>', { headers: { 'content-type': 'text/plain' } }),
    ],
  ])('is one library with every feature, quietly and memoized, for %s', async (_, reply) => {
    const fetchMock = reply();
    await loadLibraryContext(fetchMock);
    await loadLibraryContext(fetchMock);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expectOneLibrary();
    expect(warn).not.toHaveBeenCalled();
  });

  it.each([
    ['the request failing', () => vi.fn<typeof fetch>().mockRejectedValue(new TypeError('Failed to fetch'))],
    ['the server failing (500)', () => answer('oops', { status: 500 })],
    ['the gateway failing (502)', () => answer('bad gateway', { status: 502 })],
    ['the service unavailable (503)', () => answer('starting', { status: 503 })],
  ])('fails closed with a warning and retries on the next call for %s', async (_, reply) => {
    const known = vi.fn();
    whenLibraryKnown(known);

    await loadLibraryContext(reply());
    expectUnresolved();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(known).not.toHaveBeenCalled();

    // transient failures are not permanently memoized: a subsequent call retries and resolves cleanly
    const retry = file(second());
    await loadLibraryContext(retry);
    expect(retry).toHaveBeenCalledTimes(1);
    expect(currentLibrary()?.id).toBe('second');
    expect(known).toHaveBeenCalledTimes(1);
  });

  it('fails closed while the initial fetch is still in flight', async () => {
    let settle!: (response: Response) => void;
    const fetchMock = vi.fn<typeof fetch>(
      () =>
        new Promise((resolve) => {
          settle = resolve;
        }),
    );

    const pending = loadLibraryContext(fetchMock);
    expectUnresolved();

    settle(Response.json(libraryContextFile(mainLibrary)));
    await pending;
    expect(isMainLibrary()).toBe(true);
    expect(libraryHas('curator')).toBe(true);
  });

  const malformed: [string, unknown][] = [
    ['an array', [second()]],
    ['a string', 'second'],
    ['null', null],
    ['version 2', { ...second(), version: 2 }],
    ['the version as a string', { ...second(), version: '1' }],
    ['no version', { ...second(), version: undefined }],
    ['no id', { ...second(), id: undefined }],
    ['an id with capitals', { ...second(), id: 'Second' }],
    ['an id with a slash', { ...second(), id: 'second/../main' }],
    ['an empty name', { ...second(), name: '  ' }],
    ['a name too long', { ...second(), name: 'S'.repeat(41) }],
    ['a name with a control character', { ...second(), name: 'Sec\u{0}ond' }],
    ['a name with a direction override', { ...second(), name: 'Sec\u{202E}ond' }],
    ['a colour by name', { ...second(), colour: 'blue' }],
    ['a short colour', { ...second(), colour: '#38a' }],
    ['a colour with more CSS in it', { ...second(), colour: '#3d7fa6; background: url(x)' }],
    ['main as a string', { ...second(), main: 'false' }],
    ['no main', { ...second(), main: undefined }],
    ['no features', { ...second(), features: undefined }],
    ['features as a list', { ...second(), features: ['curator'] }],
    ['a feature left out', { ...second(), features: { specialAlbums: false, vaults: false } }],
    [
      'a feature neither true nor false',
      { ...second(), features: { curator: 'no', specialAlbums: false, vaults: false } },
    ],
    ['no libraries', { ...second(), libraries: undefined }],
    ['libraries as an object', { ...second(), libraries: { main: mainLibrary.url } }],
    ["its Curator's port as a string", secondWithCurator('2291')],
    ["its Curator's port below 1024", secondWithCurator(1023)],
    ["its Curator's port above 65535", secondWithCurator(65_536)],
    ["its Curator's port not a whole number", secondWithCurator(2291.5)],
    ["its Curator's port as null", secondWithCurator(null)],
    ['a port that is none, even without a Curator', { ...second(), curatorPort: 'none' }],
    ["its Curator's features as a name, not a list", secondWithCurator(2291, 'inbox')],
    ["its Curator's features as an object", secondWithCurator(2291, { inbox: true })],
    ["its Curator's features as null", secondWithCurator(2291, null)],
    ["its Curator's features as a number", secondWithCurator(2291, 2)],
    ["a feature of its Curator's that is no name", secondOffering(['inbox', 3])],
    ["a feature of its Curator's as null", secondOffering([null])],
    ["a feature of its Curator's as a list", secondOffering([['inbox']])],
    ["a feature of its Curator's named twice", secondOffering(['inbox', 'picks', 'inbox'])],
    ['a name Kioku does not know, named twice', secondOffering(['inbox', 'teleport', 'teleport'])],
    ['features that are none, even without a Curator', { ...second(), curatorFeatures: 'all' }],
  ];

  it.each(malformed)('fails closed for a file with %s, with a warning, and allows retry', async (_, data) => {
    await loadLibraryContext(file(data));

    expectUnresolved();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0][0])).toContain('malformed');
  });

  it('fails closed for a file that is not JSON, with a warning, and retries on the next call', async () => {
    await loadLibraryContext(answer('{"version": 1,', { headers: { 'content-type': 'application/json' } }));

    expectUnresolved();
    expect(String(warn.mock.calls[0][0])).toContain('malformed');

    await loadLibraryContext(file(second()));
    expect(currentLibrary()?.id).toBe('second');
  });

  it('names what a malformed file lacks', () => {
    expect(() => parseLibraryContext({ ...second(), colour: 'red' }, vi.fn())).toThrow(MalformedLibraryContext);
    expect(() => parseLibraryContext({ ...second(), colour: 'red' }, vi.fn())).toThrow('colour');
    expect(() => parseLibraryContext({ ...second(), features: { curator: true } }, vi.fn())).toThrow(
      'features.specialAlbums',
    );
    expect(() => parseLibraryContext(secondWithCurator(80), vi.fn())).toThrow('curatorPort');
    expect(() => parseLibraryContext(secondOffering(['inbox', 'inbox']), vi.fn())).toThrow('curatorFeatures[1]');
    expect(() => parseLibraryContext(secondWithCurator(2291, 'inbox'), vi.fn())).toThrow('curatorFeatures');
  });

  it("reads the port of a library's own Curator", async () => {
    await loadLibraryContext(serving(secondWithCurator(2291)));

    expect(libraryHas('curator')).toBe(true);
    expect(libraryCuratorPort()).toBe(2291);
    expect(warn).not.toHaveBeenCalled();
  });

  it.each([1024, 2291, 65_535])('takes %i for a Curator port', (port) => {
    expect(parseLibraryContext(secondWithCurator(port), vi.fn()).curatorPort).toBe(port);
  });

  it('names no Curator port where its file names none, as in Main', async () => {
    await loadLibraryContext(serving(secondWithCurator()));
    expect(libraryHas('curator')).toBe(true);
    expect(libraryCuratorPort()).toBeUndefined();

    resetLibraryContext();
    await loadLibraryContext(serving(libraryContextFile(mainLibrary)));
    expect(libraryCuratorPort()).toBeUndefined();
    expect(warn).not.toHaveBeenCalled();
  });

  // Local Omarchy layer: a library's Curator that runs only some of Main's jobs lists what it offers; without the list
  // it offers everything, as Main's does
  it("reads what a library's own Curator offers, and offers nothing else", async () => {
    await loadLibraryContext(serving(secondOffering(SECOND_CURATOR_FEATURES)));

    expect(libraryHas('curator')).toBe(true);
    expect(libraryCuratorPort()).toBe(2291);
    for (const feature of CURATOR_FEATURES) {
      expect(curatorOffers(feature), feature).toBe(SECOND_CURATOR_FEATURES.includes(feature));
    }
    expect(warn).not.toHaveBeenCalled();
  });

  it.each([
    ["Main's file, which lists none", () => libraryContextFile(mainLibrary)],
    ['a file that turns its Curator on and lists none', () => secondWithCurator(2291)],
    ['a file that lists every one', () => secondOffering(CURATOR_FEATURES)],
  ])("offers every one of Curator's features with %s", async (_, file) => {
    await loadLibraryContext(serving(file()));

    for (const feature of CURATOR_FEATURES) {
      expect(curatorOffers(feature), feature).toBe(true);
    }
    expect(warn).not.toHaveBeenCalled();
  });

  it('offers none where the list is empty, though its Curator answers', async () => {
    await loadLibraryContext(serving(secondOffering([])));

    expect(libraryHas('curator')).toBe(true);
    for (const feature of CURATOR_FEATURES) {
      expect(curatorOffers(feature), feature).toBe(false);
    }
  });

  it('offers none without a Curator, whatever the file lists', async () => {
    await loadLibraryContext(serving({ ...second(), curatorPort: 2291, curatorFeatures: CURATOR_FEATURES }));

    expect(libraryHas('curator')).toBe(false);
    for (const feature of CURATOR_FEATURES) {
      expect(curatorOffers(feature), feature).toBe(false);
    }
  });

  it('leaves out a name Kioku does not know, with a warning, and keeps the rest of the file', async () => {
    await loadLibraryContext(serving(secondOffering(['inbox', 'teleport', 'picks', 'Inbox'])));

    expect(currentLibrary()?.id).toBe('second');
    expect(curatorOffers('inbox')).toBe(true);
    expect(curatorOffers('picks')).toBe(true);
    expect(curatorOffers('chat')).toBe(false);
    expect(warn).toHaveBeenCalledTimes(2);
    expect(String(warn.mock.calls[0][0])).toContain('curatorFeatures[1]');
    expect(String(warn.mock.calls[1][0])).toContain('curatorFeatures[3]');
    expect(warn.mock.calls.some(([message]) => String(message).includes('malformed'))).toBe(false);
  });

  it('keeps the list it reads, and none where the file has none', () => {
    expect(parseLibraryContext(secondOffering(['picks', 'inbox']), vi.fn()).curatorFeatures).toEqual([
      'picks',
      'inbox',
    ]);
    expect(parseLibraryContext(secondWithCurator(2291), vi.fn()).curatorFeatures).toBeUndefined();
    expect(parseLibraryContext(libraryContextFile(mainLibrary), vi.fn()).curatorFeatures).toBeUndefined();
  });

  it('leaves out a listed library that fails its checks, or repeats an id, and keeps the rest', () => {
    const dropped = vi.fn();
    const context = parseLibraryContext(
      {
        ...second(),
        libraries: [
          mainLibrary,
          { id: 'away', name: 'Away', url: 'https://photos.example.com', colour: '#112233' },
          { id: 'cleanup', name: 'Cleanup', url: 'http://cleanup.localhost:2287', colour: 'teal' },
          { id: 'Bad Id', name: 'Bad', url: 'http://bad.localhost:2288', colour: '#112233' },
          { id: 'main', name: 'Main again', url: 'http://main.localhost:2289', colour: '#112233' },
          'http://loose.localhost:2290',
          { id: 'second', name: 'Second', url: 'http://second.localhost:2286/photos?asset=1', colour: '#3D7FA6' },
        ],
      },
      dropped,
    );

    expect(context.libraries).toEqual([mainLibrary, secondLibrary]);
    expect(dropped).toHaveBeenCalledTimes(5);
  });

  it('keeps at most 16 libraries', () => {
    const many = Array.from({ length: 20 }, (_, index) => ({
      id: `library-${index}`,
      name: `Library ${index}`,
      url: `http://library-${index}.localhost:${3000 + index}`,
      colour: '#112233',
    }));
    const context = parseLibraryContext({ ...second(), libraries: many }, vi.fn());

    expect(context.libraries).toHaveLength(16);
  });

  it("never reads a file in a vault's Gallery, which shows none of this", async () => {
    vi.stubEnv('VITE_KIOKU_EDITION', 'vault');
    const fetchMock = file(second());
    await loadLibraryContext(fetchMock);

    expect(fetchMock).not.toHaveBeenCalled();
    expectOneLibrary();
  });

  it('runs what waits for the context once it is read, and at once afterwards', async () => {
    const early = vi.fn(() => expect(libraryHas('curator')).toBe(false));
    whenLibraryKnown(early);
    expect(early).not.toHaveBeenCalled();

    await loadLibraryContext(file(second()));
    expect(early).toHaveBeenCalledTimes(1);

    const late = vi.fn();
    whenLibraryKnown(late);
    expect(late).toHaveBeenCalledTimes(1);
  });

  it('runs what waits even when nothing could be read, and survives a hook that fails', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const failing = vi.fn(() => {
      throw new Error('broken hook');
    });
    const next = vi.fn();
    whenLibraryKnown(failing);
    whenLibraryKnown(next);

    await expect(loadLibraryContext(answer(null, { status: 404 }))).resolves.toBeUndefined();
    expect(failing).toHaveBeenCalled();
    expect(next).toHaveBeenCalled();
    error.mockRestore();
  });
});

describe('libraryAddress', () => {
  it.each([
    ['http://kioku.localhost:2283', 'http://kioku.localhost:2283'],
    ['http://second.localhost:2286/', 'http://second.localhost:2286'],
    ['https://second.localhost:2286/photos?asset=1#top', 'https://second.localhost:2286'],
    ['HTTP://Second.LOCALHOST:2286', 'http://second.localhost:2286'],
    ['http://cleanup.second.localhost', 'http://cleanup.second.localhost'],
    ['http://localhost:2286', 'http://localhost:2286'],
    ['http://127.0.0.1:2286', 'http://127.0.0.1:2286'],
    ['http://[::1]:2286', 'http://[::1]:2286'],
  ])('takes %s, by its origin alone', (value, origin) => {
    expect(libraryAddress(value)).toBe(origin);
  });

  it.each([
    'https://photos.example.com',
    'http://second.localhost.example.com:2286',
    'http://localhost.example.com:2286',
    'http://example.com/.localhost',
    'http://second.localhost.:2286',
    'http://.localhost:2286',
    'http://192.0.2.10:2283',
    'http://100.64.0.1:2283',
    'http://0.0.0.0:2283',
    'http://127.0.0.2:2283',
    'http://user:secret@second.localhost:2286',
    'http://user@second.localhost:2286',
    'ftp://second.localhost:2286',
    'ws://second.localhost:2286',
    'file:///home',
    'javascript:alert(1)',
    'data:text/html,<p>hi</p>',
    '//second.localhost:2286',
    '/photos',
    'second.localhost:2286',
    '',
  ])('refuses %s, which is not an address on this computer', (value) => {
    expect(libraryAddress(value)).toBeUndefined();
  });

  it.each([undefined, null, 2286, {}, ['http://localhost:2286']])('refuses %s, which is no address at all', (value) => {
    expect(libraryAddress(value)).toBeUndefined();
  });
});
