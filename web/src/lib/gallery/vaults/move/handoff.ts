// Local Omarchy layer: Move to vault's hand-off, as the vault tools' design has it (its stage 2). Kioku
// makes the move a session of its own, a child of the owner's that ends within 6 h, and unlocks only that one with
// the PIN when Locked Folder photos come. The Continue link opens the vault chooser (kioku-vault://move) inside the
// click, and in the same click Kioku posts the offer to the chooser's receiver on 127.0.0.1:2294, retrying every 0.5 s
// for up to 60 s while the chooser opens. The post omits credentials, so no cookie of Kioku's can go with it, and
// carries no vault: the owner picks the vault in the chooser. A 202 means the chooser took the offer, and Kioku forgets
// the token; anything else deletes the session with DELETE /sessions/{id}, never with logout, whose answer would clear
// the browser's own cookies. Nothing about a vault ever comes back.
import { canLaunchVaultChooser } from '#lib/gallery/vaults/launcher.ts';
import { createSession, deleteSession, unlockAuthSession } from '@immich/sdk';
import type { ReadonlyURL } from '$app/state';

/** The chooser's move link: fixed, with no ids, token or vault in it. */
export const VAULT_MOVE_URI = 'kioku-vault://move';
/** Where the chooser's receiver listens, for 60 s after the move link opens it. */
export const VAULT_HANDOFF_URL = 'http://127.0.0.1:2294/kioku-vault/handoff';
/** A move's session lasts at most 6 h; the chooser and its worker sign it out sooner. */
export const MOVE_SESSION_SECONDS = 21_600;
/** The move's session is listed under this name in Kioku's Authorized devices. */
export const MOVE_DEVICE = 'Kioku move';

export type MoveSession = { id: string; token: string };

/** What Kioku hands over: ids and numbers only. `resume` (Continue a move) carries no selection. */
export type MoveOffer = {
  assets: string[];
  albums: string[];
  /** whether Locked Folder photos come, so the session must be PIN-unlocked */
  locked: boolean;
  resume: boolean;
  counts: Record<string, number>;
};

export type HandOffResult = 'accepted' | 'busy' | 'refused' | 'unanswered';

type Owner = { id: string; isAdmin: boolean };
type Movable = { ownerId: string; isTrashed: boolean; isOffline?: boolean };

/**
Whether Move to a vault is offered: where the Vaults launcher is (gallery/vaults/launcher: Kioku on this desktop, the
owner, never the vault edition), outside a shared link, and only for photos that are all the owner's own, none of
them trashed or offline. An album passes its owner's check through `items` being empty and `album` true.
*/
export const canMoveToVault = (
  url: ReadonlyURL,
  userAgent: string,
  owner: Owner | undefined,
  items: Movable[],
  { sharedLink = false, album = false }: { sharedLink?: boolean; album?: boolean } = {},
) =>
  !!owner &&
  !sharedLink &&
  canLaunchVaultChooser(url, userAgent, owner.isAdmin) &&
  (album || items.length > 0) &&
  items.every((item) => item.ownerId === owner.id && !item.isTrashed && !item.isOffline);

/** The move's own session, made by the owner's session (only a session can make one). */
export const createMoveSession = async (): Promise<MoveSession> => {
  const { id, token } = await createSession({
    sessionCreateDto: { duration: MOVE_SESSION_SECONDS, deviceType: MOVE_DEVICE },
  });
  return { id, token };
};

/**
The PIN unlocks the move's session only: its token in x-immich-user-token, which Kioku's server reads before any
cookie, and no credentials at all, so the browser's own session stays as it was.
*/
export const unlockMoveSession = (session: MoveSession, pinCode: string) =>
  unlockAuthSession(
    { sessionUnlockDto: { pinCode } },
    { headers: { 'x-immich-user-token': session.token }, credentials: 'omit' },
  );

/** Deletes the move's session through the owner's own session: DELETE /sessions/{id}, never logout. */
export const dropMoveSession = async (session: MoveSession) => {
  await deleteSession({ id: session.id }).catch(() => undefined);
};

type Timing = {
  retryMs?: number;
  giveUpMs?: number;
  send?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
};

/**
Hands the offer to the vault chooser, which the click on the move link is opening: posts it to the receiver, every
0.5 s for up to 60 s until something answers. 202: the chooser has it, and the session is its own now. 409: a move
runs already. Anything else, or no answer in time, deletes the session.
*/
export const handOffMove = async (
  offer: MoveOffer,
  session: MoveSession,
  timing: Timing = {},
): Promise<HandOffResult> => {
  const {
    retryMs = 500,
    giveUpMs = 60_000,
    send = (input: RequestInfo | URL, init?: RequestInit) => fetch(input, init),
    sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)),
    now = Date.now,
  } = timing;
  const body = JSON.stringify({
    v: 1,
    token: session.token,
    session: session.id,
    assets: offer.assets,
    albums: offer.albums,
    locked: offer.locked,
    resume: offer.resume,
    counts: offer.counts,
  });
  const deadline = now() + giveUpMs;
  let result: HandOffResult = 'unanswered';
  for (;;) {
    try {
      const response = await send(VAULT_HANDOFF_URL, {
        method: 'POST',
        mode: 'cors',
        credentials: 'omit',
        cache: 'no-store',
        referrerPolicy: 'no-referrer',
        headers: { 'Content-Type': 'application/json' },
        body,
      });
      result = response.status === 202 ? 'accepted' : response.status === 409 ? 'busy' : 'refused';
      break;
    } catch {
      // nothing listens yet: the chooser is still opening, or the browser is asking whether to open it
    }
    if (now() >= deadline) {
      break;
    }
    await sleep(retryMs);
  }
  if (result !== 'accepted') {
    await dropMoveSession(session);
  }
  return result;
};
