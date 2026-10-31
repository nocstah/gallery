/* eslint-disable unicorn/prefer-https -- Kioku's own page is http on this computer's own names, which this rule takes for
   a public host */
import { AssetVisibility } from '@immich/sdk';
import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/svelte';
import { tick } from 'svelte';
import { loadLibraryContext, resetLibraryContext } from '$lib/gallery/libraries/library-context.svelte';
import MoveToActions from '$lib/gallery/moves/MoveToActions.svelte';
import { assetMultiSelectManager } from '$lib/managers/asset-multi-select-manager.svelte';
import { timelineAssetFactory } from '@test-data/factories/asset-factory';
import {
  cleanupLibrary,
  libraryContextFile,
  mainLibrary,
  secondLibrary,
  serving,
} from '@test-data/factories/library-context-factory';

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

const select = (...fields: Array<{ ownerId?: string; isTrashed?: boolean; visibility?: AssetVisibility }>) => {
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

// Merged with Move to <library> (gallery/moves): its rows come first, then the vault's; and a library move cannot read
// the Locked Folder, so the Locked Folder's menus offer the vault's row alone.
describe('MoveToActions beside the library rows', () => {
  beforeEach(async () => {
    resetLibraryContext();
    await loadLibraryContext(serving(libraryContextFile(mainLibrary, [mainLibrary, secondLibrary, cleanupLibrary])));
  });
  afterEach(() => {
    resetLibraryContext();
    mockPage.url = new URL('http://kioku.localhost:2283/photos');
  });

  const rows = (container: HTMLElement) =>
    [...container.querySelectorAll<HTMLElement>('[data-testid="move-to-library"], [data-testid="vault-move-to"]')].map(
      (row) => row.dataset.testid,
    );

  it('comes after a row for each other library', async () => {
    select({}, {});
    const { container } = render(MoveToActions, { menuItem: true });
    await tick();
    expect(rows(container)).toEqual(['move-to-library', 'move-to-library', 'vault-move-to']);
  });

  it('is the only row for Locked Folder photos', async () => {
    mockPage.url = new URL('http://kioku.localhost:2283/locked');
    select({ visibility: AssetVisibility.Locked }, { visibility: AssetVisibility.Locked });
    const { container } = render(MoveToActions, { menuItem: true });
    await tick();
    expect(rows(container)).toEqual(['vault-move-to']);
  });
});
