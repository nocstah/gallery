import type { AdjustSettings } from '#lib/components/curator/adjust-math.ts';
import type { FilmPlan } from '#lib/components/memories/film/film-plan.ts';
import type { MemoryPresentation } from '#lib/components/memories/memory-sharing.ts';
import { vaultEdition } from '#lib/gallery/edition.ts';
import {
  curatorOffers,
  isMainLibrary,
  libraryCuratorPort,
  libraryHas,
} from '#lib/gallery/libraries/library-context.svelte.ts';
import type { CuratorFeature } from '#lib/gallery/libraries/library-file.ts';
import { authManager } from '#lib/managers/auth-manager.svelte.ts';
import type { PersonStackGroup } from '#lib/managers/timeline-manager/person-stacks.ts';
import type { AssetResponseDto } from '@immich/sdk';

// Local Omarchy layer: client for Curator (~/code/curator), the local AI service behind the AI inbox. Curator runs
// beside Gallery on port 2290 locally (a library with a Curator of its own names that one's port: curatorPort), or
// behind /curator on its private HTTPS address. It authenticates the browser's Gallery session cookie, so every call
// goes out with credentials. Nothing here writes to Gallery directly: accepting a suggestion asks Curator to apply it.

/**
Local Omarchy layer: whether Curator works for whoever is signed in. Curator acts for its owner only (curator/api.py
answers every other Gallery user 403 "Curator acts for its owner only"), and its owner is the owner of its API key,
this server's one admin, so the admin flag says it without asking Curator. Every Curator tool outside the owner's
own pages asks this first: a family member's account is offered none of them, and nothing asks Curator anything for
it. Read in a template, a $derived or an effect, it follows a sign-out and the next sign-in in the same tab. A vault's
Gallery (gallery/edition's vault edition) has no Curator, so there it is nobody's, nor in a library without a Curator
of its own (gallery/libraries), where this host's Curator is Main's. A tool then asks gallery/libraries' curatorOffers
whether this library's Curator offers what it is for (a library's Curator may run only some of Main's jobs).
*/
export const curatorIsMine = (): boolean =>
  !vaultEdition() &&
  libraryHas('curator') &&
  authManager.authenticated &&
  !authManager.isSharedLink &&
  authManager.user.isAdmin;

const CONTROL_CHARS = /\p{Cc}/u;

/**
Validates an internal link returned by Curator (such as a library-health row's `link`). Allows only same-origin
relative paths starting with a single `/`, rejecting protocol-relative (`//`), backslash (`/\`), control characters
(including tabs/newlines stripped by WHATWG URL parsing), `javascript:`, `data:`, and external origins.
*/
export const safeInternalHref = (href: string | null | undefined): string | undefined => {
  if (typeof href !== 'string' || !href || CONTROL_CHARS.test(href)) {
    return undefined;
  }
  if (!href.startsWith('/') || href.startsWith('//') || href.startsWith('/\\')) {
    return undefined;
  }
  try {
    const base =
      typeof location === 'undefined' || location.origin === 'null' ? 'https://gallery.invalid' : location.origin;
    return new URL(href, base).origin === base ? href : undefined;
  } catch {
    return undefined;
  }
};

export type SuggestionStatus = 'pending' | 'rejected' | 'applied' | 'failed' | 'undone' | 'superseded';

export type InboxGroup = {
  key: string;
  kind: string;
  title: string;
  description: string | null;
  created_at: string;
  pending: number;
  applied: number;
  rejected: number;
  preview: string[] | null;
  /** its kind: the key without the run's day (utils/curator-inbox); from Curator since 2026-10-18 */
  series?: string;
  /** the days its waiting proposals were made ('YYYY-MM-DD'), and when the first of them was */
  runs?: string[] | null;
  oldest?: string | null;
};

export type Suggestion = {
  id: number;
  kind: string;
  target_id: string;
  title: string;
  detail: string | null;
  asset_ids: string[];
  payload: Record<string, unknown>;
  confidence: number | null;
  status: SuggestionStatus;
  model: string | null;
  error: string | null;
  created_at: string;
  /** a trip's album or an event's reel: the event's story, which accepting puts in the description */
  story?: Story | null;
};

/** What stories.write told for an event, a trip or a memory (written by the text model from the captions). */
export type Story = {
  text: string;
  model: string;
  written_at: string;
  event_id?: number;
  /** Scene-specific sentences, linked to their source photos/clips; null until alignment is available. */
  cues?: { text: string; assetIds: string[] }[] | null;
};

/**
What Curator knows of a memory (GET /api/memories/facts), for its title and its film: the places worth naming (most
photos first, at most two) and the named people (at most three), the first and last day of its photos
('YYYY-MM-DD'), how many photos it stands for (a trip's whole count, more than the memory shows), the best photo for
its cover, and where the faces are in each photo (normalised centres, 0 to 1), for the film's drift.
*/
export type MemoryFacts = {
  places: string[];
  people: string[];
  start: string;
  end: string;
  count: number;
  cover: string | null;
  focus?: Record<string, [number, number]>;
};

/**
A song from the owner's own library that Curator picked for a memory (GET /api/memories/{id}/music), best first;
`duration` in seconds, `src` a path on Curator's origin that an <audio> plays with the session cookie.
*/
export type MemoryTrack = {
  id: string;
  title: string;
  artist: string;
  duration: number;
  bpm: number | null;
  src: string;
  /** timed lyrics, when the song brings them with it (a family page's day) */
  lyrics?: { at: number; text: string }[];
};

/** A conversation in the library chat (Curator's curator/chat.py), as the chat page lists it. */
export type ChatSummary = { id: string; title: string | null; updated_at: string };

/** What came of a tool the chat used: counts and flags, never the content (that went to the model). */
export type ChatOutcome = {
  error?: string;
  found?: number;
  best_matches?: number;
  total?: number;
  waiting?: number;
  proposed?: boolean;
  started?: boolean;
  photos?: number;
  story?: boolean;
  events?: number;
  people?: number;
  changes?: number;
  counts?: number;
};

/** A tool used while answering; `running` only while the answer streams. */
export type ChatStep = { tool: string; args: Record<string, unknown>; outcome?: ChatOutcome; running?: boolean };
/** The photos a step found or showed (`step` is the step's index). A visual search is `ranked`: its best matches. */
export type ChatPhotos = {
  step: number;
  total: number;
  ids: string[];
  ranked: boolean;
  search_id?: string;
  event_id?: number;
};
/** A suggestion the chat made; it waits in the AI inbox's "Asked in chat" batch for a yes. */
export type ChatProposal = { step: number; id: number; kind: string; title: string; photos: number };
/** A Curator job the chat started (a highlight reel), which proposes its result in the AI inbox. */
export type ChatJob = { step: number; id: number; kind: string; title: string };

export type ChatUserTurn = { role: 'user'; text: string; at?: string };
export type ChatAssistantTurn = {
  role: 'assistant';
  text: string;
  steps: ChatStep[];
  photos: ChatPhotos[];
  proposals: ChatProposal[];
  jobs: ChatJob[];
  error?: string | null;
  /** the person pressed Stop */
  stopped?: boolean;
};
export type ChatTurn = ChatUserTurn | ChatAssistantTurn;
export type ChatDetail = { id: string; title: string | null; turns: ChatTurn[]; updated_at: string };

/** The events a reply streams, in the order they come (POST /api/chat answers with server-sent events). */
export type ChatEvent =
  | { type: 'chat'; data: { id: string } }
  | { type: 'status'; data: { loading: string; making_way_for: string | null } }
  | { type: 'step'; data: { index: number; tool: string; args: Record<string, unknown> } }
  | { type: 'step_done'; data: { index: number; outcome: ChatOutcome } }
  | { type: 'photos'; data: ChatPhotos }
  | { type: 'proposal'; data: ChatProposal }
  | { type: 'job'; data: ChatJob }
  | { type: 'text'; data: { delta: string } }
  | { type: 'error'; data: { message: string } }
  | { type: 'done'; data: { id: string } };

export type GroupPage = {
  group: {
    key: string;
    kind: string;
    title: string;
    description: string | null;
    created_at?: string;
    series?: string;
    runs?: string[] | null;
  };
  total: number;
  items: Suggestion[];
};

export type JobRow = {
  id: number;
  kind: string;
  status: 'queued' | 'running' | 'done' | 'failed' | 'cancelled';
  progress: { done?: number; total?: number; note?: string; paused?: boolean };
  result: Record<string, unknown> | null;
  error: string | null;
  created_at: string;
  started_at: string | null;
  finished_at: string | null;
};

export type JobKind = { kind: string; title: string; heavy: boolean };

/**
A bank transfer slip or payment QR code (Curator's jobs/slips.py) with its two readings of the amount, in baht: one
from Gallery's text recognition, one from the vision model. `agree`: both, and the same; `differ`: both, not the
same; `single`: only one; `none`: no amount (a code to receive money, say).
*/
export type Slip = {
  id: string;
  owner_id: string;
  visibility: string;
  taken_at: string | null;
  bank: string | null;
  amount: number | null;
  checked: number | null;
  status: 'agree' | 'differ' | 'single' | 'none';
  in_qr: boolean;
};

/**
Every slip, the QR album when there is one, a reading under way (its job id), and whether new slips and QR codes are
filed into QR as they arrive (Curator's qr.watch).
*/
export type SlipList = { album_id: string | null; slips: Slip[]; reading: number | null; auto: boolean };

export type Health = {
  gallery: { ok: boolean; owner: string | null };
  schema_drift: string[];
  jobs: Record<string, number>;
  pending: number;
  paused: boolean;
  disk: { free_gb: number; total_gb: number };
  last_backup: { file: string; at: number } | null;
  /** plain sentences from Curator: what waits on something other than review */
  notices: string[];
};

export type HistoryEntry = {
  id: number;
  suggestion_id: number | null;
  action: string;
  target_type: string;
  target_id: string;
  applied_at: string;
  undone_at: string | null;
  title: string | null;
  kind: string | null;
  asset_ids: string[] | null;
};

export type LabelItem = { key: string; asset_ids: string[]; cover: string | null };
export type LabelBatch = { set: string; items: LabelItem[]; labelled: number; target: number };

export type HealthItem = {
  key: string;
  title: string;
  value: number | null;
  attention: boolean;
  detail: string;
  link: string | null;
};

/** A chat app a video can be made ready for (curator/share.py). */
export type ShareApp = 'whatsapp' | 'telegram';

/** A video made ready for a chat app: H.264 and AAC in an MP4 sized for the app. */
export type ShareResult = {
  /** the file's name, e.g. "IMG_1234 (WhatsApp).mp4" */
  name: string;
  size: number;
  width: number;
  height: number;
  fps: number;
  duration: number;
  /** under the app's size limit for a video; else the app sends it as a file, which does not play in the chat */
  fits: boolean;
  limit: number;
  source: string;
};

/** What a photo book is of (Curator's curator/books.py): an album, one of Curator's trips or events, or a year. */
export type BookSubject = { album_id: string } | { event_id: number } | { year: number };

/** A photo book's files: the interior for the print lab, its cover, and a light preview of the spreads to read. */
export type BookPart = 'book' | 'cover' | 'preview';

/** About how many photos a book can be asked for (curator/jobs/books.py); fewer go in when fewer are good. */
export const BOOK_PHOTOS = { least: 12, most: 400, standard: 120 } as const;

/** What book.make made: the PDFs in a folder of their own in ~/Pictures/Photo books. */
export type BookResult = {
  title: string;
  subtitle: string | null;
  /** the book's folder in Photo books */
  folder: string;
  files: Record<BookPart, { name: string; size: number; missing?: boolean }>;
  pages: number;
  photos: number;
  /** the photos it chose from */
  candidates: number;
  chapters: (string | null)[];
};

/** A photo book as it is made: its job, which goes from choosing the photos through the pages to the finishing. */
export type BookJob = {
  id: number;
  status: JobRow['status'];
  progress: { done?: number; total?: number; note?: 'choosing' | 'pages' | 'finishing' } | null;
  result: BookResult | null;
  /** the error's first line */
  error: string | null;
};

/** A memory's film saved as video (Curator's curator/film.py): the plan the film plays, the song playing, and the
title the file is named after. Curator takes five minutes of film at most. */
export type FilmRequest = {
  memoryId: string;
  plan: FilmPlan;
  trackId?: string;
  title?: string;
  size?: '720p' | '1080p' | '2160p';
};
export const FILM_MOST_SECONDS = 300;

/** A film Curator keeps for a shared link (GET /api/memories/shares): the memory it plays, and whether it plays songs. */
export type MemoryShare = { memoryId: string; music: boolean };

/** What forgetting a link's film did: whether one was kept for the link (false the second time), and how many songs no
other film plays went with it. */
export type ForgottenShare = { forgotten: boolean; songs: number };

/** What film.render made: the film as an MP4, 1080p at 30 fps, kept a week. */
export type FilmResult = {
  /** the file's name, the memory's title ("Siem Reap · October 2025.mp4") */
  name: string;
  size: number;
  seconds: number;
  width: number;
  height: number;
  /** no longer kept (a week has gone): saving it again means making it again */
  missing?: boolean;
};

/** A film being saved as video: reading its photos, then frame by frame. */
export type FilmJob = {
  id: number;
  status: JobRow['status'];
  progress: { done?: number; total?: number; note?: 'reading' | 'frames' } | null;
  result: FilmResult | null;
  /** the error's first line */
  error: string | null;
};

/** What needs attention in the library, from Curator's /api/library-health. */
export type LibraryHealth = {
  checked_at: string;
  items: HealthItem[];
  people_unnamed: { id: string; faces: number }[];
  months: { month: string; items: number; bytes: number }[];
  models: { loaded?: string[]; installed?: string[]; error?: string };
};

/** A question's answer: Gallery's own search results (the same asset objects Gallery returns). */
export type AskResult = {
  question: string;
  source: 'rules' | 'llm';
  answer: string | null;
  total: number;
  assets: AssetResponseDto[];
  plan: Record<string, unknown>;
  /** names in the question nobody in the library is called (yet) */
  unused: string[];
};

export type DecideResult = { applied?: number[]; failed?: number[]; rejected?: number; job?: number };

/**
Undo refuses where the photo changed again since (conflicts) and reports what Gallery refused (failed). Only applied
suggestions are taken back (the rest are skipped); with reopen, those taken back wait in the inbox again (reopened).
More than 20 at once go to Curator's worker after its backup rule, as accepting that many does: then only `job`.
*/
export type UndoResult = {
  undone: number[];
  conflicts: { id: number; reason: string }[];
  failed?: { id: number; reason: string }[];
  skipped?: number[];
  reopened?: number[];
  job?: number;
};

/** What Curator's apply.undo job did (an Undo all of more than 20): counts, and the first problems. */
export type UndoJobResult = {
  undone: number;
  reopened: number;
  conflicts: number;
  failed: number;
  skipped: number;
  problems: { id: number; reason: string }[];
};

export type LookUpSubject = {
  kind: 'plant' | 'animal' | 'landmark' | 'art' | 'food' | 'nature' | 'object' | 'other';
  name: string;
  about: string;
  sure: 'high' | 'medium' | 'low';
};
export type LookUpAnswer = { asset_id: string; model: string; subjects: LookUpSubject[] };

/** A video's frame saved as a photo (Curator's frame.save): the new photo, and where it came from. */
export type SavedFrame = {
  /** the new photo in Gallery */
  asset_id: string;
  /** the video it was taken from (a Live Photo's video half) */
  video_id: string;
  seconds: number;
  /** its capture time: the video's plus the moment, with the video's UTC offset */
  taken: string;
  file_name: string;
  width: number;
  height: number;
  /** tone-mapped from HDR, as the playback copy is */
  hdr: boolean;
  /** where it is: the video's own place, archived with an archived video */
  visibility: 'timeline' | 'archive';
  /** the album it joined (the one the viewer had the video open in), or null */
  album_id: string | null;
};

export type StackPickPlace = {
  asset_id: string;
  judge: number;
  vlm: number | null;
  flaw: string | null;
  score: number;
};
/** what pick.best found: the pick, why (the vision model's words and the measured reasons), and every photo's place */
export type StackPick = {
  stack_id: string;
  best: string;
  cover: string;
  is_cover: boolean;
  judge_best: string;
  vlm_best: string | null;
  agree: boolean;
  decided_by: 'both' | 'vision' | 'measurements';
  why: string;
  measured: string[];
  note: string;
  sure: string;
  shots: number;
  places: StackPickPlace[];
  suggestion_id: number | null;
  model: string | null;
};

/** one backup copy: whether its last run went well, and when it last did (ISO) */
export type BackupCopy = { ok: boolean | null; last_ok: string | null; error: string | null };

/** the command center's view of Curator and the machine (/api/overview) */
export type CuratorOverview = {
  schedule: {
    enabled: boolean;
    next_night: string;
    last_night: string | null;
    jobs: { kind: string; title: string }[];
  };
  gpu: { name: string; used_mib: number; total_mib: number; busy: number; at: number } | null;
  models_loaded: { name: string; vram_gb: number }[];
  /** gallery-backup's two copies (the My Book every night, B2 once its key is in), as curator-health last saw them */
  backups: {
    mybook: BackupCopy;
    b2: BackupCopy & { configured: boolean };
  } | null;
  paused: boolean;
  pending: number;
  decided_today: number;
};

export type SmartStrictness = 'loose' | 'normal' | 'strict';
/** a smart album's saved search: Gallery's metadata-search filters, the typed words, and the Photos page URL it came
from (to open it there again for editing) */
export type SmartRule = {
  search: Record<string, unknown>;
  query?: string | null;
  strictness: SmartStrictness;
  filters: { url?: string };
  /** one of Apple's media types Curator tells from the camera data (selfies, panoramas, …); no Photos page search
  holds it, so such a rule is not edited there */
  media?: string | null;
  /** with two or more people in the search, how many of them each photo holds: from 1 (any of them) to one fewer than
  all. Left out, all of them together, as Gallery's search finds them */
  people_at_least?: number | null;
};
export type SmartAlbum = {
  id: number;
  album_id: string;
  name: string;
  rule: SmartRule;
  count: number;
  excluded: number;
  synced_at: string | null;
};
export type SmartPreview = { count: number; newest: string[]; weakest: string[] };

export class CuratorError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

/** Curator's port on this host: Main's Curator's, and any library's whose kioku-library.json names no other. */
const CURATOR_PORT = 2290;

/**
The port Curator listens on, which the words for Curator not answering name: Main's 2290, or the one a library with
a Curator of its own names in its kioku-library.json (gallery/libraries).
*/
export const curatorPort = (): number => libraryCuratorPort() ?? CURATOR_PORT;

// HTTPS access uses the same origin for API calls, streams and downloads. The local Curator listener is HTTP;
// guessing https://host:2290 breaks those features when Gallery is reached through Tailscale Serve. A vault's Gallery
// has no Curator address at all, so nothing it builds can reach one: each call fails, before any request, as calls
// fail while Curator is not answering. Neither has a library without a Curator of its own (gallery/libraries): port
// 2290 on this host is Main's Curator, so there the address is never made, whatever port its file names. A library
// with a Curator of its own reaches it over HTTP on the port its file names (curatorPort), over HTTPS at /curator;
// one whose file turns Curator on but names no port has no address either, as 2290 would be Main's.
const origin = () => {
  if (vaultEdition()) {
    throw new CuratorError('Curator is not part of a vault', 0);
  }
  if (!libraryHas('curator')) {
    throw new CuratorError('Curator is not part of this library', 0);
  }
  if (!isMainLibrary() && libraryCuratorPort() === undefined) {
    throw new CuratorError("This library's Curator has no address", 0);
  }
  return location.protocol === 'https:'
    ? `${location.origin}/curator`
    : `${location.protocol}//${location.hostname}:${curatorPort()}`;
};

// Local Omarchy layer: what each of Curator's endpoints is for, by the first part of its path under /api
// (gallery/libraries' CuratorFeature). A library whose Curator runs only some of Main's jobs lists what it offers
// (curatorFeatures), and there an endpoint of anything else gets no address, so no call, song, file or stream of it is
// ever asked for, whatever asks: it fails before any request, as a call does while Curator is not answering. What is
// left out here every Curator answers: whether it answers (health), its jobs and their kinds, a suggestion and the
// decisions on it, a new version's files and a reel (restored, reels), a person's stacks and Duplicates' QR slips.
const FEATURE_OF: Readonly<Record<string, CuratorFeature>> = {
  inbox: 'inbox',
  history: 'inbox',
  'library-health': 'inbox',
  labels: 'inbox',
  overview: 'inbox',
  schedule: 'inbox',
  chat: 'chat',
  chats: 'chat',
  ask: 'chat',
  lookup: 'chat',
  memories: 'memories',
  music: 'memories',
  stories: 'memories',
  films: 'memories',
  series: 'memories',
  books: 'books',
  inpaint: 'restore',
  'live-effect': 'live',
  adjust: 'live',
  frame: 'live',
  subject: 'live',
  share: 'share',
  stacks: 'picks',
  'smart-albums': 'smart',
  slips: 'slips',
};

/** Curator's origin for one of its endpoints (`path`, under /api), where this library's Curator offers what it is for. */
const originFor = (path: string) => {
  const root = origin();
  const [, first] = path.split(/[/?]/, 2);
  const feature = Object.hasOwn(FEATURE_OF, first) ? FEATURE_OF[first] : undefined;
  if (feature && !curatorOffers(feature)) {
    throw new CuratorError(`This library's Curator does not offer ${feature}`, 0);
  }
  return root;
};
/** The address of one of Curator's endpoints: `path` under its /api. */
const api = (path: string) => `${originFor(path)}/api${path}`;

/** A song Curator serves (a MemoryTrack's `src`, a path on its origin), for an <audio> element: no crossorigin, so the
session cookie goes with it as with an image. */
export const musicUrl = (src: string) => (/^https?:\/\//.test(src) ? src : `${originFor('/music')}${src}`);

/** A song's timed lyrics; none when Curator has none or cannot be reached, for the film goes on without them. */
export const curatorLyrics = async (trackId: string): Promise<{ at: number; text: string }[]> => {
  try {
    const response = await fetch(api(`/music/${encodeURIComponent(trackId)}/lyrics`), { credentials: 'include' });
    return response.ok ? (((await response.json()) as { lines?: { at: number; text: string }[] }).lines ?? []) : [];
  } catch {
    return [];
  }
};

/** subject lift: the photo's main subject on transparency, as a PNG (a few seconds) */
export const curatorSubject = async (assetId: string): Promise<Blob> => {
  const response = await fetch(api('/subject'), {
    method: 'POST',
    credentials: 'include',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ asset_id: assetId }),
  });
  if (!response.ok) {
    let detail = response.statusText;
    try {
      detail = ((await response.json()) as { detail?: string }).detail ?? detail;
    } catch {
      // not JSON
    }
    throw new CuratorError(detail, response.status);
  }
  return response.blob();
};

/** The file Curator made for a chat app, sent as an attachment under its own name, so the browser saves it. */
export const shareVideoUrl = (assetId: string, app: ShareApp) =>
  api(`/share/${encodeURIComponent(assetId)}/${encodeURIComponent(app)}.mp4`);
/** One of a photo book's PDFs: shown by the browser, or with `download` saved under its own name. */
export const bookFileUrl = (jobId: number, part: BookPart, download = false) =>
  api(`/books/${encodeURIComponent(jobId)}/${encodeURIComponent(part)}.pdf${download ? '?download=true' : ''}`);
/** A memory's film saved as video, sent as an attachment under the memory's title, so the browser saves it. */
export const filmFileUrl = (jobId: number) => api(`/films/${encodeURIComponent(jobId)}/film.mp4`);
/** A pending highlight reel, streamed by Curator (byte ranges, so the player can seek). */
export const reelUrl = (suggestionId: number) => api(`/reels/${encodeURIComponent(suggestionId)}.mp4`);
/** a restore suggestion's original ('before') or restored version ('after'): a photo `width` pixels across, or a clip */
export const restoredUrl = (suggestionId: number, which: 'before' | 'after', media: 'jpg' | 'mp4', width?: number) =>
  api(
    `/restored/${encodeURIComponent(suggestionId)}/${encodeURIComponent(which)}.${encodeURIComponent(media)}${width ? `?width=${encodeURIComponent(width)}` : ''}`,
  );
/**
Local Omarchy layer: a person on a "People in this video" card at their moment, read from the video by Curator: a
square of the frame round their face (`face`, the card's picture) or the whole frame with the face boxed (`frame`,
the inspector's), `width` pixels across.
*/
export const videoPersonUrl = (suggestionId: number, personId: string, view: 'face' | 'frame', width?: number) =>
  api(
    `/video-people/${encodeURIComponent(suggestionId)}/${encodeURIComponent(personId)}.jpg?view=${encodeURIComponent(view)}${width ? `&width=${encodeURIComponent(width)}` : ''}`,
  );

const call = async <T>(path: string, init: RequestInit = {}): Promise<T> => {
  let response: Response;
  try {
    response = await fetch(api(path), {
      ...init,
      credentials: 'include',
      headers: init.body ? { 'content-type': 'application/json' } : undefined,
    });
  } catch {
    throw new CuratorError('Curator is not answering', 0);
  }
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new CuratorError(body.detail ?? response.statusText, response.status);
  }
  if (response.status === 204) {
    return undefined as T;
  }
  return response.json() as Promise<T>;
};

const post = <T>(path: string, body: unknown) => call<T>(path, { method: 'POST', body: JSON.stringify(body) });

/** The same calls for a fork module with Curator calls of its own (gallery/series): one address, credentials and
errors for all of them. */
export { call as curatorCall, post as curatorPost };

export const curator = {
  personStacks: (personId: string, signal?: AbortSignal) =>
    call<PersonStackGroup[]>(`/people/${encodeURIComponent(personId)}/stacks`, { signal }),
  albumPins: (albumId: string, signal?: AbortSignal) =>
    call<{ pins: Record<string, number> }>(`/albums/${encodeURIComponent(albumId)}/pins`, { signal }),
  health: () => call<Health>('/health'),
  inbox: (signal?: AbortSignal) => call<InboxGroup[]>('/inbox', signal ? { signal } : undefined),
  group: (key: string, status = 'pending', limit = 100, offset = 0) =>
    call<GroupPage>(
      `/inbox/${encodeURIComponent(key)}?status=${encodeURIComponent(status)}&limit=${limit}&offset=${offset}`,
    ),
  decide: (ids: number[], decision: 'accept' | 'reject') =>
    post<DecideResult>('/suggestions/decide', { ids, decision }),
  /** take back what was accepted; `reopen` puts each one back in the inbox (Undo all, a card's Undo), History's does not */
  undo: (ids: number[], reopen = false) => post<UndoResult>('/suggestions/undo', { ids, reopen }),
  /** a rejection or a failed apply back to waiting; the ids it leaves out stay as they were (a restored version whose
  file is gone, a week after it was rejected) */
  reopen: (ids: number[]) => post<{ reopened: number[] }>('/suggestions/reopen', { ids }),
  libraryHealth: (signal?: AbortSignal) => call<LibraryHealth>('/library-health', signal ? { signal } : undefined),
  history: (limit = 100, signal?: AbortSignal) =>
    call<HistoryEntry[]>(`/history?limit=${limit}`, signal ? { signal } : undefined),
  kinds: (signal?: AbortSignal) => call<JobKind[]>('/kinds', signal ? { signal } : undefined),
  jobs: (limit = 30, signal?: AbortSignal) => call<JobRow[]>(`/jobs?limit=${limit}`, signal ? { signal } : undefined),
  /** the runs that failed in the last `days` (a Curator from before 2026-10-18 gives the newest runs of any kind:
  filtered here too) */
  failedJobs: (days = 7, limit = 50, signal?: AbortSignal) =>
    call<JobRow[]>(`/jobs?status=failed&days=${days}&limit=${limit}`, signal ? { signal } : undefined).then((rows) =>
      rows.filter((row) => row.status === 'failed'),
    ),
  startJob: (kind: string, params: Record<string, unknown> = {}) => post<{ id: number }>('/jobs', { kind, params }),
  cancelJob: (id: number) => post<{ cancelled: boolean }>(`/jobs/${encodeURIComponent(id)}/cancel`, {}),
  nextLabels: (set: string, count = 10, signal?: AbortSignal) =>
    call<LabelBatch>(`/labels/${encodeURIComponent(set)}/next?count=${count}`, signal ? { signal } : undefined),
  labelStats: (set: string, signal?: AbortSignal) =>
    call<{ labelled: number; target: number }>(`/labels/${encodeURIComponent(set)}`, signal ? { signal } : undefined),
  ask: (question: string, size = 60, signal?: AbortSignal) =>
    call<AskResult>('/ask', { method: 'POST', body: JSON.stringify({ question, size }), signal }),
  /** start loading Ask's language model before the question arrives */
  warmAsk: () => post<{ warming: boolean }>('/ask/warm', {}),
  /** what Curator knows of these memories (all it knows of without `ids`); a memory it knows nothing of is left out */
  memoryFacts: (ids?: string[]) =>
    call<{ memories: Record<string, MemoryFacts> }>(
      `/memories/facts${ids && ids.length > 0 ? `?ids=${ids.map((id) => encodeURIComponent(id)).join(',')}` : ''}`,
    ),
  /** up to `n` songs from the owner's library for a memory's film, best first; none when nothing fits */
  memoryMusic: (memoryId: string, n = 3) =>
    call<{ tracks: MemoryTrack[] }>(`/memories/${encodeURIComponent(memoryId)}/music?n=${n}`),
  memoryExpansion: (memoryId: string) => call<{ ids: string[] }>(`/memories/${encodeURIComponent(memoryId)}/expansion`),
  /** the story of a memory, of an album (by the event its photos come from) or of an event; null until written */
  story: (subject: { memory: string } | { album: string } | { event: number }) =>
    call<{ story: Story | null }>(
      `/stories?${new URLSearchParams(Object.entries(subject).map(([k, v]) => [k, String(v)]))}`,
    ),
  putLabel: (set: string, key: string, value: Record<string, unknown>) =>
    call<{ labelled: number; target: number }>(`/labels/${encodeURIComponent(set)}/${encodeURIComponent(key)}`, {
      method: 'PUT',
      body: JSON.stringify({ value }),
    }),
  suggestion: (id: number, signal?: AbortSignal) =>
    call<Suggestion>(`/suggestions/${encodeURIComponent(id)}`, signal ? { signal } : undefined),
  /** the object-removal brush: a mask painted over a photo (a PNG data URL, white where it is to be filled in); the
  job's result names the suggestion holding the new version */
  inpaint: (assetId: string, mask: string) =>
    post<{ job: number; mask: string }>('/inpaint', { asset_id: assetId, mask }),
  /** the library chat's earlier conversations, newest first */
  chats: () => call<ChatSummary[]>('/chats'),
  chat: (id: string) => call<ChatDetail>(`/chats/${encodeURIComponent(id)}`),
  forgetChat: (id: string) => call<void>(`/chats/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  /** a Live Photo effect picked in the photo viewer (`seconds`: where in the clip, for a key photo); the job's result
  names the suggestion holding the new version */
  liveEffect: (assetId: string, effect: 'loop' | 'bounce' | 'long-exposure' | 'key-photo' | 'cinematic', seconds = 0) =>
    post<{ job: number }>('/live-effect', { asset_id: assetId, effect, seconds }),
  /** the frame a video (or a Live Photo's clip) is on, `seconds` in as the player counts, saved as a new photo that
  joins `albumId` (the album the viewer is open in) when the owner may add to it; the job's result is a SavedFrame */
  saveFrame: (assetId: string, seconds: number, albumId?: string) =>
    post<{ job: number }>('/frame', { asset_id: assetId, seconds, ...(albumId && { album_id: albumId }) }),
  /** Keep in the photo viewer's Adjust panel: the settings its preview showed, rendered at full size; the job's result
  names the suggestion holding the new version */
  adjust: (assetId: string, settings: AdjustSettings) =>
    post<{ job: number }>('/adjust', { asset_id: assetId, settings }),
  overview: (signal?: AbortSignal) => call<CuratorOverview>('/overview', signal ? { signal } : undefined),
  /** Gallery's duplicate groups that are QR-code slips (payment receipts), for the Duplicates page to leave out */
  duplicatesWithQr: () => call<{ groups: string[] }>('/duplicates/qr'),
  /** queue tonight's jobs now */
  runTonightNow: () => post<{ jobs: number[] }>('/schedule/run-now', {}),
  /** a video (or a Live Photo's clip) made ready for WhatsApp or Telegram: the file when it is already made, else the
  job making it (its result is a ShareResult) */
  shareVideo: (assetId: string, app: ShareApp) =>
    post<{ ready?: ShareResult; job?: number }>('/share', { asset_id: assetId, preset: app }),
  /** pick a stack's best photo, carefully (a job of 10-60 seconds; its result is a StackPick) */
  pickBest: (stackId: string) => post<{ job: number }>(`/stacks/${encodeURIComponent(stackId)}/best`, {}),
  /** a photo book of an album, a trip or a year (`title` and `photos` left out: Curator's own); follow it with book() */
  makeBook: (subject: BookSubject, title?: string, photos?: number) =>
    post<{ job: number }>('/books', { ...subject, title, photos }),
  /** a photo book being made, or made */
  book: (jobId: number) => call<BookJob>(`/books/${encodeURIComponent(jobId)}`),
  /** a memory shared as a playable film: Curator keeps the film for the link Gallery made, for the public player */
  shareMemory: (memoryId: string, body: { linkId: string; key: string; presentation: MemoryPresentation }) =>
    post<{ ready: boolean; count: number }>(`/memories/${encodeURIComponent(memoryId)}/share`, body),
  /** the films Curator keeps for shared links, by link id: which links play a memory, which memory, with songs or not */
  memoryShares: () => call<{ shares: Record<string, MemoryShare> }>('/memories/shares'),
  /** once Gallery has deleted the link: Curator forgets the film it kept for it (its snapshot, its key index, the songs
  no other film plays); Curator refuses (409) while Gallery still has the link, and a second call changes nothing */
  forgetMemoryShare: (memoryId: string, linkId: string) =>
    call<ForgottenShare>(`/memories/${encodeURIComponent(memoryId)}/share/${encodeURIComponent(linkId)}`, {
      method: 'DELETE',
    }),
  /** a memory's film saved as video (film.render on Curator's applier); follow it with film() */
  saveFilm: (request: FilmRequest) => post<{ job: number }>('/films', request),
  keepFilm: (jobId: number) => post<{ assetId: string }>(`/films/${encodeURIComponent(jobId)}/gallery`, {}),
  /** a film being saved as video, or saved */
  film: (jobId: number) => call<FilmJob>(`/films/${encodeURIComponent(jobId)}`),
  /** Look Up: what the photo shows that has a name (the kept answer unless `again`) */
  lookUp: (assetId: string, again = false, signal?: AbortSignal) =>
    call<LookUpAnswer>('/lookup', { method: 'POST', body: JSON.stringify({ asset_id: assetId, again }), signal }),
  /** smart albums: saved searches that keep a Gallery album filled */
  smartPreview: (rule: SmartRule, signal?: AbortSignal) =>
    call<SmartPreview>('/smart-albums/preview', { method: 'POST', body: JSON.stringify(rule), signal }),
  smartCreate: (name: string, rule: SmartRule) => post<SmartAlbum>('/smart-albums', { name, rule }),
  smartUpdate: (id: number, rule: SmartRule) =>
    call<SmartAlbum>(`/smart-albums/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify(rule) }),
  smartForAlbum: (albumId: string) => call<SmartAlbum | null>(`/smart-albums/by-album/${encodeURIComponent(albumId)}`),
  smartGet: (id: number) => call<SmartAlbum[]>('/smart-albums').then((all) => all.find((s) => s.id === id)),
  smartStop: (id: number) => call<void>(`/smart-albums/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  /** bank slips and payment QR codes with their amounts, for Utilities › Bank slips */
  slips: () => call<SlipList>('/slips'),
  /** the switch for filing new slips and QR codes into QR as they arrive */
  setSlipsAuto: (enabled: boolean) =>
    call<{ auto: boolean }>('/slips/auto', { method: 'PUT', body: JSON.stringify({ enabled }) }),
};

/**
What became of a link's film once Gallery deleted the link: Curator forgot it, kept none for the link, or could not
forget it now (`later`: not answering, or refusing), so its nightly sweep does; `unsure` when Curator could not even
say whether it kept one.
*/
export type FilmForgotten = 'forgotten' | 'none' | 'later' | 'unsure';

/**
Local Omarchy layer: after a link is turned off (deleted in Gallery), the film Curator kept for it goes too: the films
Curator keeps say whether the link played one, and of which memory, so a memory's link is known for what it is, not
guessed from its shape. Never throws: the link is off whatever Curator answers.
*/
export const forgetLinkFilm = async (linkId: string): Promise<FilmForgotten> => {
  let film: MemoryShare | undefined;
  try {
    const { shares } = await curator.memoryShares();
    film = shares[linkId];
  } catch {
    return 'unsure';
  }
  if (!film) {
    return 'none';
  }
  try {
    await curator.forgetMemoryShare(film.memoryId, linkId);
    return 'forgotten';
  } catch {
    return 'later';
  }
};

/**
Server-sent events, fed in pieces as they arrive: each complete block ("event: name", "data: JSON", a blank line)
becomes one ChatEvent. A block cut between two pieces waits for the rest; a malformed one is skipped.
*/
export const createChatEventParser = (onEvent: (event: ChatEvent) => void) => {
  let buffer = '';
  let pendingCarriageReturn = false;
  const emit = (block: string) => {
    let type = 'message';
    const data: string[] = [];
    for (const line of block.split('\n')) {
      if (line.startsWith('event:')) {
        type = line.slice(6).trim();
      } else if (line.startsWith('data:')) {
        data.push(line.slice(5).replace(/^ /, ''));
      }
    }
    if (data.length === 0) {
      return;
    }
    try {
      onEvent({ type, data: JSON.parse(data.join('\n')) } as ChatEvent);
    } catch {
      // a block that is not JSON is no event of ours
    }
  };
  const push = (piece: string) => {
    if (piece.length === 0) {
      return;
    }
    if (pendingCarriageReturn) {
      pendingCarriageReturn = false;
      if (piece.startsWith('\n')) {
        piece = piece.slice(1);
        if (piece.length === 0) {
          return;
        }
      }
    }
    const normalized = piece.replaceAll('\r\n', '\n');
    pendingCarriageReturn = normalized.endsWith('\r');
    buffer += normalized.replaceAll('\r', '\n');
    let end = buffer.indexOf('\n\n');
    while (end !== -1) {
      emit(buffer.slice(0, end));
      buffer = buffer.slice(end + 2);
      end = buffer.indexOf('\n\n');
    }
  };
  /** the stream ended: a last block without its blank line still counts */
  const finish = () => {
    pendingCarriageReturn = false;
    if (buffer.trim()) {
      emit(buffer);
    }
    buffer = '';
  };
  return { push, finish };
};

/**
Ask the library chat one question (a new conversation when `chatId` is null) and hand each event to `onEvent` as
it streams. Resolves 'ended' when the stream closes and 'aborted' when `signal` stopped it; throws a CuratorError
when Curator does not answer or refuses (status 0: not reachable).
*/
export const chatStream = async (
  chatId: string | null,
  message: string,
  onEvent: (event: ChatEvent) => void,
  signal?: AbortSignal,
): Promise<'ended' | 'aborted'> => {
  let response: Response;
  try {
    response = await fetch(api('/chat'), {
      method: 'POST',
      credentials: 'include',
      headers: { 'content-type': 'application/json', accept: 'text/event-stream' },
      body: JSON.stringify({ chat_id: chatId, message }),
      signal,
    });
  } catch {
    if (signal?.aborted) {
      return 'aborted';
    }
    throw new CuratorError('Curator is not answering', 0);
  }
  if (!response.ok || !response.body) {
    const body = await response.json().catch(() => ({}));
    throw new CuratorError(body.detail ?? response.statusText, response.status);
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  const parser = createChatEventParser(onEvent);
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      parser.push(decoder.decode(value, { stream: true }));
    }
    parser.push(decoder.decode());
    parser.finish();
    return 'ended';
  } catch {
    if (signal?.aborted) {
      return 'aborted';
    }
    throw new CuratorError('The answer was cut off', 0);
  }
};

const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve) => {
    if (signal?.aborted) {
      resolve();
      return;
    }
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });

/**
Poll a Curator job until it leaves the queue, asking every `every` milliseconds (a quick job wants it sooner). Local
Omarchy layer: exits immediately without polling if the caller aborts (`signal`) or another account is signed in
(`!curatorIsMine()`), so polling loops never spin indefinitely after logout or unmount.
*/
export const waitForJob = async (
  id: number,
  onProgress?: (job: JobRow) => void,
  every = 1500,
  signal?: AbortSignal,
): Promise<JobRow | undefined> => {
  while (!signal?.aborted && curatorIsMine()) {
    let jobs: JobRow[];
    try {
      jobs = await (signal ? curator.jobs(50, signal) : curator.jobs(50));
    } catch (error) {
      if (signal?.aborted || !curatorIsMine()) {
        return undefined;
      }
      throw error;
    }
    if (signal?.aborted || !curatorIsMine()) {
      return undefined;
    }
    const job = jobs.find((row) => row.id === id);
    if (!job) {
      return undefined;
    }
    onProgress?.(job);
    if (job.status !== 'queued' && job.status !== 'running') {
      return job;
    }
    await sleep(every, signal);
  }
  return undefined;
};
