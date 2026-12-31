import { render, screen, waitFor } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import MoveToVaultDialog from './MoveToVaultDialog.svelte';
import { forgetMove, lastMove } from './last-move.svelte';

// Local Omarchy layer: Move to vault's dialog counts, asks for the PIN when Locked Folder photos come, and hands the
// offer to the vault chooser in the click on its real link. Synthetic ids and tokens only.

const { measureMove, createMoveSession, unlockMoveSession, handOffMove, dropMoveSession } = vi.hoisted(() => ({
  measureMove: vi.fn(),
  createMoveSession: vi.fn(),
  unlockMoveSession: vi.fn(),
  handOffMove: vi.fn(),
  dropMoveSession: vi.fn(),
}));
vi.mock('#lib/gallery/moves/move-set.ts', () => ({ measureMove }));
vi.mock('#lib/gallery/vaults/move/handoff.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./handoff')>()),
  createMoveSession,
  unlockMoveSession,
  handOffMove,
  dropMoveSession,
}));

const followNoLink = (event: Event) => {
  if ((event.target as Element | null)?.closest?.('a[href^="kioku-vault:"]')) {
    event.preventDefault();
  }
};

// Drain bits-ui Modal's deferred body-scroll-lock cleanup before happy-dom tears down `document`.
afterEach(async () => {
  document.removeEventListener('click', followNoLink, { capture: true });
  await new Promise((resolve) => setTimeout(resolve, 500));
});

const session = { id: '6a3c3a9e-1f6b-4f53-9b2e-6f0f7f0c1d11', token: 'SyntheticMoveToken0123456789' };

beforeEach(() => {
  vi.clearAllMocks();
  forgetMove();
  // the link opens kioku-vault://move in a browser; happy-dom cannot, and would say so: its default action goes
  document.addEventListener('click', followNoLink, { capture: true });
  createMoveSession.mockResolvedValue(session);
  unlockMoveSession.mockResolvedValue(undefined);
  handOffMove.mockResolvedValue('accepted');
  dropMoveSession.mockResolvedValue(undefined);
});

const pinInput = () => screen.getByTestId('vault-move-pin').querySelector('input') as HTMLInputElement;

describe('MoveToVaultDialog', () => {
  it('waits for the PIN when Locked Folder photos come, then hands the offer over in the link’s click', async () => {
    measureMove.mockResolvedValue({ ids: ['one', 'two'], offline: 0, count: 3, locked: 2, bytes: 8_400_000_000 });
    const onClose = vi.fn();
    render(MoveToVaultDialog, { request: { kind: 'selection', ids: ['one', 'two'] }, onClose });
    await screen.findByText('vault_move_prompt');
    expect(screen.getByText('vault_move_locked')).toBeInTheDocument();
    expect(screen.queryByTestId('vault-move-continue')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'vault_move_continue' })).toBeDisabled();

    await userEvent.type(pinInput(), '123456');
    await screen.findByText('vault_move_pin_accepted');
    expect(unlockMoveSession).toHaveBeenCalledWith(session, '123456');

    const link = screen.getByTestId('vault-move-continue');
    expect(link.tagName).toBe('A');
    expect(link.getAttribute('href')).toBe('kioku-vault://move');
    await userEvent.click(link);
    await screen.findByText('vault_move_accepted');
    expect(createMoveSession).toHaveBeenCalledTimes(1); // the PIN step's session is the one handed over
    expect(handOffMove).toHaveBeenCalledWith(
      {
        assets: ['one', 'two'],
        albums: [],
        locked: true,
        resume: false,
        counts: { photos: 3, bytes: 8_400_000_000, locked: 2 },
      },
      session,
    );
    expect(lastMove()).toEqual({ kind: 'selection', ids: ['one', 'two'] }); // for Move again
    await userEvent.click(screen.getByRole('button', { name: 'done' }));
    expect(onClose).toHaveBeenCalledWith('accepted');
    expect(dropMoveSession).not.toHaveBeenCalled(); // the chooser has it now
  });

  it('says a wrong PIN and keeps Continue closed', async () => {
    measureMove.mockResolvedValue({ ids: ['one'], offline: 0, count: 1, locked: 1, bytes: 1000 });
    unlockMoveSession.mockRejectedValue(new Error('Wrong PIN code'));
    render(MoveToVaultDialog, { request: { kind: 'selection', ids: ['one'] }, onClose: vi.fn() });
    await screen.findByText('vault_move_prompt');
    await userEvent.type(pinInput(), '000000');
    await screen.findByText('wrong_pin_code');
    expect(screen.getByRole('button', { name: 'vault_move_continue' })).toBeDisabled();
  });

  it('deletes a session made for the PIN when the dialog closes without handing it over', async () => {
    measureMove.mockResolvedValue({ ids: ['one'], offline: 0, count: 1, locked: 1, bytes: 1000 });
    const { unmount } = render(MoveToVaultDialog, { request: { kind: 'selection', ids: ['one'] }, onClose: vi.fn() });
    await screen.findByText('vault_move_prompt');
    await userEvent.type(pinInput(), '123456');
    await screen.findByText('vault_move_pin_accepted');
    unmount();
    expect(dropMoveSession).toHaveBeenCalledWith(session);
    expect(handOffMove).not.toHaveBeenCalled();
  });

  it('needs no PIN for photos outside the Locked Folder and makes the session in the click', async () => {
    measureMove.mockResolvedValue({ ids: ['one'], offline: 1, count: 1, locked: 0, bytes: 1000 });
    render(MoveToVaultDialog, { request: { kind: 'selection', ids: ['one', 'offline'] }, onClose: vi.fn() });
    await screen.findByText('vault_move_offline');
    expect(screen.queryByTestId('vault-move-pin')).not.toBeInTheDocument();
    expect(createMoveSession).not.toHaveBeenCalled();
    await userEvent.click(screen.getByTestId('vault-move-continue'));
    await screen.findByText('vault_move_accepted');
    expect(handOffMove).toHaveBeenCalledWith(expect.objectContaining({ assets: ['one'], locked: false }), session);
  });

  it('moves an album by its id, and continues a move with no selection and the PIN offered', async () => {
    render(MoveToVaultDialog, {
      request: { kind: 'album', album: { id: 'album-id', albumName: 'Synthetic album' } },
      onClose: vi.fn(),
    });
    expect(screen.getByText('vault_move_album_prompt')).toBeInTheDocument();
    await userEvent.click(screen.getByTestId('vault-move-continue'));
    await waitFor(() =>
      expect(handOffMove).toHaveBeenCalledWith(
        { assets: [], albums: ['album-id'], locked: false, resume: false, counts: {} },
        session,
      ),
    );
    expect(measureMove).not.toHaveBeenCalled();
  });

  it('continues a move: no selection, and the PIN only if given', async () => {
    render(MoveToVaultDialog, { request: { kind: 'resume' }, onClose: vi.fn() });
    expect(screen.getByText('vault_move_resume_pin')).toBeInTheDocument();
    await userEvent.click(screen.getByTestId('vault-move-continue'));
    await waitFor(() =>
      expect(handOffMove).toHaveBeenCalledWith(
        { assets: [], albums: [], locked: false, resume: true, counts: {} },
        session,
      ),
    );
    expect(lastMove()).toBeUndefined(); // Continue a move is not a selection to move again
  });

  it.each([
    ['unanswered', 'vault_move_unanswered'],
    ['busy', 'vault_move_busy'],
    ['refused', 'vault_move_refused'],
  ])('says so when the hand-off ends %s', async (result, text) => {
    handOffMove.mockResolvedValue(result);
    render(MoveToVaultDialog, { request: { kind: 'resume' }, onClose: vi.fn() });
    await userEvent.click(screen.getByTestId('vault-move-continue'));
    await screen.findByText(text);
    expect(lastMove()).toBeUndefined();
  });
});
