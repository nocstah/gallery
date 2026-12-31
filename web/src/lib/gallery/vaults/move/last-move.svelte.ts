// Local Omarchy layer: the last move this tab handed to the vault chooser, for Move again (gallery/vaults/VaultsNav):
// what was chosen, in this tab's memory only. Never the move's token, which went to the chooser; a reload forgets it.

/** What a move starts from: a selection of photos, one album, or nothing at all for Continue a move. */
export type MoveRequest =
  | { kind: 'selection'; ids: string[] }
  | { kind: 'album'; album: { id: string; albumName: string } }
  | { kind: 'resume' };

let last = $state<MoveRequest | undefined>();

export const rememberMove = (request: MoveRequest) => {
  last = request.kind === 'resume' ? last : request;
};

/** The last selection or album handed over in this tab, if any. */
export const lastMove = () => last;

export const forgetMove = () => {
  last = undefined;
};
