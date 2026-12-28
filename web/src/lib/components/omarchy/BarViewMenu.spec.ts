import { HOVER_ZOOM_DEFAULT_PX, thumbnailZoomManager } from '#lib/managers/thumbnail-zoom-manager.svelte.ts';
import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import BarViewMenu from './BarViewMenu.svelte';

// Local Omarchy layer: the View menu holds the one light/dark control (Follow Omarchy, Light, Dark) and the way to the
// themes (Settings › Theme), the owner's "one light/dark control instead of three". The test harness's svelte-i18n
// resolves keys to themselves (src/test-data/setup.ts).
describe('BarViewMenu', () => {
  beforeEach(() => {
    thumbnailZoomManager.hoverZoom = 'small';
    thumbnailZoomManager.hoverZoomMaxPx = HOVER_ZOOM_DEFAULT_PX;
  });

  afterEach(() => {
    document.querySelector('#asset-grid')?.remove();
  });

  it('offers Follow Omarchy, Light and Dark as one choice, then the way to every theme', async () => {
    render(BarViewMenu);
    await userEvent.click(screen.getByRole('button', { name: 'display_options' }));

    const theme = screen.getByRole('radiogroup', { name: 'theme' });
    expect([...theme.querySelectorAll('[role=radio]')].map((radio) => radio.textContent?.trim())).toEqual([
      'theme_follow_omarchy',
      'light',
      'dark',
    ]);
    expect(screen.getByRole('link', { name: 'view_menu_all_themes' })).toHaveAttribute(
      'href',
      '/user-settings?isOpen=theme',
    );
  });

  it('lets the user switch hover zoom between off, small thumbnails only, and always, with a max size slider in small mode', async () => {
    const grid = document.createElement('section');
    grid.id = 'asset-grid';
    document.body.append(grid);

    render(BarViewMenu);
    await userEvent.click(screen.getByRole('button', { name: 'display_options' }));

    const group = screen.getByRole('radiogroup', { name: 'hover_zoom' });
    expect([...group.querySelectorAll('[role=radio]')].map((radio) => radio.textContent?.trim())).toEqual([
      'hover_zoom_off',
      'hover_zoom_small',
      'hover_zoom_always',
    ]);
    expect(screen.getByRole('radio', { name: 'hover_zoom_small' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByText('≤ 200 px')).toBeInTheDocument();

    const slider = screen.getByLabelText('hover_zoom_max_size') as HTMLInputElement;
    await fireEvent.input(slider, { target: { value: '140' } });
    expect(thumbnailZoomManager.hoverZoomMaxPx).toBe(140);
    expect(screen.getByText('≤ 140 px')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('radio', { name: 'hover_zoom_off' }));
    expect(thumbnailZoomManager.hoverZoom).toBe('off');
    expect(screen.queryByLabelText('hover_zoom_max_size')).not.toBeInTheDocument();
    expect(screen.queryByText('≤ 140 px')).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('radio', { name: 'hover_zoom_always' }));
    expect(thumbnailZoomManager.hoverZoom).toBe('on');
    expect(screen.queryByLabelText('hover_zoom_max_size')).not.toBeInTheDocument();
  });
});
