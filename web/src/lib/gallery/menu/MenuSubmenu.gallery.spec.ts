import { selectedIdStore } from '#lib/stores/context-menu.store.ts';
import type { ActionItem } from '@immich/ui';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import MenuSubmenuHarness from './MenuSubmenu.test-wrapper.svelte';
import { countEnabledActions } from './menu-counts';

const mocks = vi.hoisted(() => ({ rtl: false }));
vi.mock('#lib/managers/language-manager.svelte.ts', () => ({
  languageManager: {
    get rtl() {
      return mocks.rtl;
    },
  },
}));

beforeEach(() => {
  mocks.rtl = false;
  selectedIdStore.set(undefined);
});

afterEach(() => {
  vi.useRealTimers();
  cleanup();
  selectedIdStore.set(undefined);
});

describe('MenuSubmenu & tileMenuNavigation', () => {
  it('promotes inline groups to top-level items and hides empty groups', () => {
    render(MenuSubmenuHarness);
    const rootMenu = screen.getByRole('menu', { name: 'Root menu' });

    expect(within(rootMenu).getByRole('menuitem', { name: 'Promoted download' })).toBeInTheDocument();
    expect(screen.queryByTestId('submenu-inline')).not.toBeInTheDocument();
    expect(screen.queryByTestId('submenu-hidden')).not.toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Hidden item' })).not.toBeInTheDocument();
  });

  it('toggles a submenu on click without closing the root menu, and closes everything when a child item is clicked', async () => {
    const onAction = vi.fn();
    const onClose = vi.fn();
    render(MenuSubmenuHarness, { onAction, onClose });

    const moveTrigger = screen.getByTestId('submenu-move');
    expect(moveTrigger).toHaveAttribute('aria-expanded', 'false');

    await fireEvent.click(moveTrigger);
    expect(moveTrigger).toHaveAttribute('aria-expanded', 'true');
    const subPanel = screen.getByRole('menu', { name: 'Move to' });
    expect(within(subPanel).getByRole('menuitem', { name: 'Villa' })).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();

    // Clicking the trigger again collapses the submenu while keeping the root menu open
    await fireEvent.click(moveTrigger);
    expect(moveTrigger).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('menu', { name: 'Move to' })).not.toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();

    // Re-open and click a child action -> runs action and closes both menus
    await fireEvent.click(moveTrigger);
    await fireEvent.click(screen.getByRole('menuitem', { name: 'Archive' }));
    expect(onAction).toHaveBeenCalledExactlyOnceWith('archive');
    expect(onClose).toHaveBeenCalledOnce();
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  it('uses hover-intent open/close delays and preserves the open panel during diagonal pointer movement', async () => {
    vi.useFakeTimers();
    render(MenuSubmenuHarness);

    const moveTrigger = screen.getByTestId('submenu-move');
    await fireEvent.mouseEnter(moveTrigger);
    // Does not snap open at t=0
    expect(screen.queryByRole('menu', { name: 'Move to' })).not.toBeInTheDocument();

    await vi.advanceTimersByTimeAsync(90);
    const subPanel = screen.getByRole('menu', { name: 'Move to' });
    expect(subPanel).toBeInTheDocument();

    // Pointer leaves trigger toward panel -> stays open during grace period and cancels close on panel enter
    await fireEvent.mouseLeave(moveTrigger);
    await vi.advanceTimersByTimeAsync(80);
    expect(screen.getByRole('menu', { name: 'Move to' })).toBeInTheDocument();

    const portal = subPanel.closest<HTMLElement>('[data-submenu-portal]')!;
    await fireEvent.mouseEnter(portal);
    await vi.advanceTimersByTimeAsync(300);
    expect(screen.getByRole('menu', { name: 'Move to' })).toBeInTheDocument();

    // Leaving the panel closes it after the close grace period
    await fireEvent.mouseLeave(portal);
    await vi.advanceTimersByTimeAsync(180);
    expect(screen.queryByRole('menu', { name: 'Move to' })).not.toBeInTheDocument();
  });

  it('does not leave a submenu stranded when grazing another submenu trigger into empty space', async () => {
    vi.useFakeTimers();
    render(MenuSubmenuHarness);

    const moveTrigger = screen.getByTestId('submenu-move');
    const editTrigger = screen.getByTestId('submenu-edit');

    await fireEvent.click(moveTrigger);
    expect(screen.getByRole('menu', { name: 'Move to' })).toBeInTheDocument();

    // Briefly graze Edit trigger (<80ms) then move off into empty space
    await fireEvent.mouseLeave(moveTrigger);
    await fireEvent.mouseEnter(editTrigger);
    await vi.advanceTimersByTimeAsync(30);
    await fireEvent.mouseLeave(editTrigger);
    await vi.advanceTimersByTimeAsync(200);

    expect(screen.queryByRole('menu', { name: 'Move to' })).not.toBeInTheDocument();
    expect(screen.queryByRole('menu', { name: 'Edit' })).not.toBeInTheDocument();
  });

  it('navigates root and submenu levels with arrow keys, Enter, and two-stage Escape', async () => {
    const onAction = vi.fn();
    const onClose = vi.fn();
    render(MenuSubmenuHarness, { onAction, onClose });

    const rootMenu = screen.getByRole('menu', { name: 'Root menu' });
    const moveTrigger = screen.getByTestId('submenu-move');

    // ArrowDown twice: Favorite -> Move to
    await fireEvent.keyDown(rootMenu, { key: 'ArrowDown' });
    expect(screen.getByRole('menuitem', { name: 'Favorite' }).id).toBeTruthy();
    await fireEvent.keyDown(rootMenu, { key: 'ArrowDown' });
    expect(moveTrigger).toHaveClass('bg-slate-300');

    // ArrowRight opens submenu and highlights first child (Villa)
    await fireEvent.keyDown(rootMenu, { key: 'ArrowRight' });
    const subPanel = await screen.findByRole('menu', { name: 'Move to' });
    const villa = within(subPanel).getByRole('menuitem', { name: 'Villa' });
    const archive = within(subPanel).getByRole('menuitem', { name: 'Archive' });
    expect(villa).toHaveClass('bg-slate-300');

    // ArrowDown stays inside submenu (Villa -> Archive -> wraps to Villa)
    await fireEvent.keyDown(rootMenu, { key: 'ArrowDown' });
    expect(archive).toHaveClass('bg-slate-300');
    await fireEvent.keyDown(rootMenu, { key: 'ArrowDown' });
    expect(villa).toHaveClass('bg-slate-300');

    // ArrowLeft closes submenu and restores selection to Move to trigger
    await fireEvent.keyDown(rootMenu, { key: 'ArrowLeft' });
    expect(screen.queryByRole('menu', { name: 'Move to' })).not.toBeInTheDocument();
    expect(moveTrigger).toHaveClass('bg-slate-300');
    expect(onClose).not.toHaveBeenCalled();

    // Enter re-opens submenu; first Escape closes only submenu, second Escape closes root menu
    await fireEvent.keyDown(rootMenu, { key: 'Enter' });
    expect(await screen.findByRole('menu', { name: 'Move to' })).toBeInTheDocument();

    await fireEvent.keyDown(rootMenu, { key: 'Escape' });
    expect(screen.queryByRole('menu', { name: 'Move to' })).not.toBeInTheDocument();
    expect(screen.getByRole('menu', { name: 'Root menu' })).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();

    await fireEvent.keyDown(rootMenu, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledOnce();
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  it('mirrors arrow-key open/close direction in RTL mode', async () => {
    mocks.rtl = true;
    render(MenuSubmenuHarness, { rtl: true });

    const rootMenu = screen.getByRole('menu', { name: 'Root menu' });
    await fireEvent.keyDown(rootMenu, { key: 'ArrowDown' });
    await fireEvent.keyDown(rootMenu, { key: 'ArrowDown' });

    // In RTL, ArrowLeft opens the submenu and ArrowRight closes it
    await fireEvent.keyDown(rootMenu, { key: 'ArrowLeft' });
    expect(await screen.findByRole('menu', { name: 'Move to' })).toBeInTheDocument();

    await fireEvent.keyDown(rootMenu, { key: 'ArrowRight' });
    expect(screen.queryByRole('menu', { name: 'Move to' })).not.toBeInTheDocument();
  });

  it('flips the submenu panel to the left when the trigger is near the right edge of the viewport', async () => {
    Object.defineProperties(globalThis, {
      innerWidth: { configurable: true, value: 800 },
      innerHeight: { configurable: true, value: 600 },
    });

    render(MenuSubmenuHarness);
    const moveTrigger = screen.getByTestId('submenu-move');
    vi.spyOn(moveTrigger, 'getBoundingClientRect').mockReturnValue({
      left: 580,
      right: 780,
      top: 120,
      bottom: 152,
      width: 200,
      height: 32,
      x: 580,
      y: 120,
      toJSON: () => ({}),
    });

    await fireEvent.click(moveTrigger);
    const subPanel = screen.getByRole('menu', { name: 'Move to' });
    const portal = subPanel.closest<HTMLElement>('[data-submenu-portal]')!;
    const leftPx = Number(portal.style.left.replace('px', ''));
    expect(leftPx).toBeLessThan(580);
  });
});

describe('countEnabledActions', () => {
  it('counts only defined actions with an icon whose $if condition is enabled', () => {
    const enabled = { title: 'A', icon: 'M0', onAction: vi.fn() } as ActionItem;
    const disabled = { title: 'B', icon: 'M0', $if: () => false, onAction: vi.fn() } as ActionItem;
    const noIcon = { title: 'C', onAction: vi.fn() } as ActionItem;
    const activeFn = { title: 'D', icon: 'M0', $if: () => true, onAction: vi.fn() } as ActionItem;

    expect(countEnabledActions(enabled, disabled, noIcon, activeFn, undefined)).toBe(2);
  });
});
