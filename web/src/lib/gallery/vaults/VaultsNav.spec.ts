/* eslint-disable unicorn/prefer-https -- Kioku's own page is http on this computer's own names, which this rule takes for
   a public host */
import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/svelte';
import VaultsNav from './VaultsNav.svelte';
import { forgetMove, rememberMove } from './move/last-move.svelte';

// Local Omarchy layer: under Vaults, Continue a move (always, for the owner on this desktop: it carries no selection)
// and Move again (once this tab has handed a selection over).

const mockPage = vi.hoisted(() => ({ url: new URL('http://kioku.localhost:2283/photos') }));
vi.mock('$app/state', () => ({ page: mockPage }));
const mocks = vi.hoisted(() => ({
  authManager: { authenticated: true, isSharedLink: false, user: { id: 'owner-id', isAdmin: true } },
  openMoveToVault: vi.fn(),
}));
vi.mock('$lib/managers/auth-manager.svelte', () => ({ authManager: mocks.authManager }));
vi.mock('$lib/gallery/vaults/move/open', () => ({ openMoveToVault: mocks.openMoveToVault }));

let agent: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  vi.clearAllMocks();
  forgetMove();
  localStorage.clear();
  mocks.authManager.user.isAdmin = true;
  agent = vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (X11; Linux x86_64)');
});
afterEach(() => agent.mockRestore());

const open = async () => {
  render(VaultsNav);
  expect(await screen.findByRole('link', { name: 'photo_vaults' })).toHaveAttribute('href', 'kioku-vault://open');
  // the tree remembers being open (a persisted store), so it opens only when it is closed
  if (!screen.queryByTestId('vault-move-resume')) {
    await fireEvent.click(screen.getByRole('button', { name: 'expand_named' }));
  }
};

describe('VaultsNav', () => {
  it('offers Continue a move under Vaults, with no selection', async () => {
    await open();
    expect(screen.queryByTestId('vault-move-again')).not.toBeInTheDocument();
    await fireEvent.click(screen.getByTestId('vault-move-resume'));
    expect(mocks.openMoveToVault).toHaveBeenCalledWith({ kind: 'resume' });
  });

  it('offers Move again once this tab has handed a selection over', async () => {
    rememberMove({ kind: 'selection', ids: ['one', 'two'] });
    await open();
    await fireEvent.click(screen.getByTestId('vault-move-again'));
    expect(mocks.openMoveToVault).toHaveBeenCalledWith({ kind: 'selection', ids: ['one', 'two'] });
  });

  it('shows nothing to anyone but the owner, or away from this desktop', () => {
    mocks.authManager.user.isAdmin = false;
    render(VaultsNav);
    expect(screen.queryByRole('link', { name: 'photo_vaults' })).not.toBeInTheDocument();
    expect(screen.queryByTestId('vault-move-resume')).not.toBeInTheDocument();
  });
});
