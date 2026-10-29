/* eslint-disable unicorn/prefer-https -- Kioku's own page is http on this computer's own names, which this rule takes for
   a public host */
import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/svelte';
import MoveToActions from '$lib/gallery/moves/MoveToActions.svelte';
import { assetMultiSelectManager } from '$lib/managers/asset-multi-select-manager.svelte';
import { timelineAssetFactory } from '@test-data/factories/asset-factory';

// Local Omarchy layer: Move to a vault… in the photo menus, through MoveToActions, the one line each menu registers.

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
  assetMultiSelectManager.clear();
  mocks.authManager.isSharedLink = false;
  agent = vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (X11; Linux x86_64)');
});
afterEach(() => {
  agent.mockRestore();
  assetMultiSelectManager.clear();
});

const select = (...fields: Array<{ ownerId?: string; isTrashed?: boolean }>) => {
  const assets = fields.map((field, index) =>
    timelineAssetFactory.build({ id: `asset-${index}`, ownerId: 'owner-id', ...field }),
  );
  assetMultiSelectManager.selectAssets(assets);
  return assets;
};

describe('MoveToActions', () => {
  it("offers Move to a vault… for the owner's own photos and opens the dialog for the selection", async () => {
    select({}, {});
    render(MoveToActions, { menuItem: true });
    await fireEvent.click(await screen.findByText('vault_move_to'));
    expect(mocks.openMoveToVault).toHaveBeenCalledWith({ kind: 'selection', ids: ['asset-0', 'asset-1'] });
  });

  it('is not offered for someone else’s photo, a trashed one, or in a shared link', () => {
    select({}, { ownerId: 'someone-else' });
    const { unmount } = render(MoveToActions, { menuItem: true });
    expect(screen.queryByText('vault_move_to')).not.toBeInTheDocument();
    unmount();
    assetMultiSelectManager.clear();
    select({ isTrashed: true });
    const again = render(MoveToActions, { menuItem: true });
    expect(screen.queryByText('vault_move_to')).not.toBeInTheDocument();
    again.unmount();
    assetMultiSelectManager.clear();
    select({});
    mocks.authManager.isSharedLink = true;
    render(MoveToActions, { menuItem: true });
    expect(screen.queryByText('vault_move_to')).not.toBeInTheDocument();
  });
});
