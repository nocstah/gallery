import { vaultEdition } from '#lib/gallery/edition.ts';
import {
  LIBRARY_CONTEXT_URL,
  MalformedLibraryContext,
  parseLibraryContext,
  type CuratorFeature,
  type Library,
  type LibraryContext,
  type LibraryFeature,
  type LibraryIdentity,
} from './library-file';

// Local Omarchy layer: which Kioku library this page belongs to, and what it offers. Each library is a Gallery of its
// own (its own database, storage, address and sign-in) serving the same full-edition build, and the deploy writes a
// small static file into each library's web root that says which library it is, what it offers (and the port of a
// Curator of its own, and what that Curator offers), and every library for the switcher. It is read once, before
// anything else runs (hooks.client's init, then the root layout's load waits for it), so nothing asks a service before
// Kioku knows which library it is in. Only an explicit absence (404/406/410 or HTML SPA fallback) means one library
// with every feature; transient network/server/parse errors fail closed while unresolved and retry on the next call. A
// vault's Gallery (the vault edition) never reads one.

type LibraryContextStatus = 'idle' | 'loading' | 'loaded' | 'absent' | 'failed';
type ReadResult = { kind: 'loaded'; context: LibraryContext } | { kind: 'absent' } | { kind: 'failed' };

let context = $state.raw<LibraryContext | undefined>();
let status = $state<LibraryContextStatus>('idle');
let loading: Promise<void> | undefined;
const waiting: (() => void)[] = [];

const flushWaiting = () => {
  for (const callback of waiting.splice(0)) {
    try {
      callback();
    } catch (error) {
      console.error('[kioku-library] a hook on the library context failed', error);
    }
  }
};

const read = async (fetchFn: typeof fetch): Promise<ReadResult> => {
  let response: Response;
  try {
    response = await fetchFn(LIBRARY_CONTEXT_URL, {
      cache: 'no-store',
      credentials: 'same-origin',
      // a server that answers every page with the app's own (Gallery's, for a missing file) answers 406 instead
      headers: { accept: 'application/json' },
    });
  } catch (error) {
    console.warn(`[kioku-library] could not load ${LIBRARY_CONTEXT_URL}: failing closed until retry`, error);
    return { kind: 'failed' };
  }
  // no file: Kioku is one library, as it was before there were two
  if ([404, 406, 410].includes(response.status)) {
    return { kind: 'absent' };
  }
  if (!response.ok) {
    console.warn(`[kioku-library] ${LIBRARY_CONTEXT_URL} answered ${response.status}: failing closed until retry`);
    return { kind: 'failed' };
  }
  if (/^text\/html\b/i.test(response.headers.get('content-type') ?? '')) {
    return { kind: 'absent' };
  }
  let body: string;
  try {
    body = await response.text();
  } catch (error) {
    console.warn(`[kioku-library] could not read ${LIBRARY_CONTEXT_URL}: failing closed until retry`, error);
    return { kind: 'failed' };
  }
  // an HTML SPA fallback served without a text/html content-type still starts with a tag
  if (
    body
      .replace(/^\u{FEFF}/u, '')
      .trimStart()
      .startsWith('<')
  ) {
    return { kind: 'absent' };
  }
  try {
    return { kind: 'loaded', context: parseLibraryContext(JSON.parse(body)) };
  } catch (error) {
    const why = error instanceof MalformedLibraryContext ? error.message : String(error);
    console.warn(`[kioku-library] ignoring a malformed ${LIBRARY_CONTEXT_URL} (${why}): failing closed until retry`);
    return { kind: 'failed' };
  }
};

/**
Reads this library's context: once resolved (loaded or explicitly absent), later calls reuse it without re-fetching.
Transient or parse failures are not permanently memoized: they fail closed while unresolved and retry on the next call.
*/
export const loadLibraryContext = (fetchFn: typeof fetch = fetch): Promise<void> => {
  if (status === 'loaded' || status === 'absent') {
    return Promise.resolve();
  }
  if (loading) {
    return loading;
  }
  if (vaultEdition()) {
    context = undefined;
    status = 'absent';
    flushWaiting();
    return Promise.resolve();
  }
  status = 'loading';
  const attempt = read(fetchFn).then((result) => {
    if (loading !== attempt) {
      return;
    }
    loading = undefined;
    if (result.kind === 'loaded') {
      context = result.context;
      status = 'loaded';
      flushWaiting();
    } else if (result.kind === 'absent') {
      context = undefined;
      status = 'absent';
      flushWaiting();
    } else {
      context = undefined;
      status = 'failed';
    }
  });
  loading = attempt;
  return attempt;
};

/** Runs once the context has been resolved (at once when it has): how Ctrl+K's lists take this library's pages. */
export const whenLibraryKnown = (callback: () => void) => {
  if (status === 'loaded' || status === 'absent') {
    callback();
  } else {
    waiting.push(callback);
  }
};

/** Forgets the context, so the next load reads it again (tests). */
export const resetLibraryContext = () => {
  context = undefined;
  status = 'idle';
  loading = undefined;
  waiting.length = 0;
};

const isResolvedSingleLibrary = (): boolean => status === 'idle' || status === 'absent';

/** This library, when its context says which one it is. */
export const currentLibrary = (): LibraryIdentity | undefined =>
  context && { id: context.id, name: context.name, colour: context.colour };

/** Whether this is Main: true only when confirmed Main or confirmed absent (fails closed while loading/failed). */
export const isMainLibrary = (): boolean => (context ? context.main : isResolvedSingleLibrary());

/** Whether this library offers a feature: fails closed while context load is pending or failed. */
export const libraryHas = (feature: LibraryFeature): boolean =>
  context ? context.features[feature] : isResolvedSingleLibrary();

/**
The port this library's own Curator listens on, when its context names one (without, utils/curator's curatorPort is
Main's 2290). It counts only where the library has a Curator (libraryHas), which utils/curator asks first.
*/
export const libraryCuratorPort = (): number | undefined => context?.curatorPort;

/**
Whether this library's Curator offers a feature (library-file's CuratorFeature): none without a Curator of its own,
every one where its context lists none (Main, and without a context), else the ones it lists. Every page, row,
command and tool that asks Curator for one asks this first, as utils/curator does before any request.
*/
export const curatorOffers = (feature: CuratorFeature): boolean =>
  libraryHas('curator') && (context?.curatorFeatures?.includes(feature) ?? true);

/** Every library the context lists, this one included. */
export const libraries = (): readonly Library[] => context?.libraries ?? [];

/** The libraries besides this one. */
export const otherLibraries = (): readonly Library[] => libraries().filter(({ id }) => id !== context?.id);

/** Whether the context lists another library besides this one. */
export const listsSeveralLibraries = (): boolean => otherLibraries().length > 0;
