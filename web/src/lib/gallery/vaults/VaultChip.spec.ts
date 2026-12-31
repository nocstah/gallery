import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/svelte';
import VaultChip from './VaultChip.svelte';

describe('VaultChip', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('shows nothing in the full edition', () => {
    render(VaultChip);
    expect(screen.queryByTestId('vault-chip')).not.toBeInTheDocument();
  });

  it('shows the Vault indicator in the vault edition', () => {
    vi.stubEnv('VITE_KIOKU_EDITION', 'vault');
    render(VaultChip);
    const chip = screen.getByTestId('vault-chip');
    expect(chip).toBeInTheDocument();
    expect(chip).toHaveTextContent('vault_chip');
  });
});
