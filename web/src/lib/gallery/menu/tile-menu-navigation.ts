// Local Omarchy layer: keyboard navigation for TileContextMenu with 1-level submenu support.
// ArrowUp/ArrowDown stay inside the active menu level (root or open submenu); ArrowRight/Enter/Space open a focused
// submenu trigger and highlight its first item; ArrowLeft/Escape close an open submenu and restore focus to its trigger
// (a second Escape closes the root menu). Keeps upstream context-menu-navigation.ts untouched.
import { shortcuts } from '@immich/ui';
import { tick } from 'svelte';
import type { SubmenuController } from './submenu-context.svelte';

interface Options {
  closeDropdown: () => void;
  container?: HTMLElement;
  isOpen: boolean;
  rtl?: boolean;
  submenu: SubmenuController;
  selectedId: string | undefined;
  selectionChanged: (id: string | undefined) => void;
}

const menuItemsIn = (container: HTMLElement | undefined): HTMLElement[] =>
  container ? Array.from(container.querySelectorAll<HTMLElement>('[role="menuitem"]')) : [];

export const tileMenuNavigation = (options: Options) => {
  return (node: HTMLElement) => {
    const activeContainer = () => options.submenu.activePanel ?? options.container;

    const getCurrentElement = () => {
      const { selectedId } = options;
      const scope = activeContainer();
      if (!selectedId || !scope) {
        return null;
      }
      return menuItemsIn(scope).find((item) => item.id === selectedId) ?? null;
    };

    const moveSelection = (direction: 'up' | 'down') => {
      if (!options.isOpen) {
        return;
      }
      const items = menuItemsIn(activeContainer());
      if (items.length === 0) {
        return;
      }
      const current = getCurrentElement();
      const index = current ? items.indexOf(current) : -1;
      const delta = (direction === 'up' ? -1 : 1) + (direction === 'up' && index === -1 ? 1 : 0);
      const next = items[(index + delta + items.length) % items.length];
      next?.scrollIntoView?.({ block: 'nearest' });
      options.selectionChanged(next?.id);
    };

    const openFocusedSubmenu = async () => {
      if (!options.isOpen || options.submenu.activeId) {
        return false;
      }
      const current = getCurrentElement();
      const triggerId = current?.dataset.submenuTrigger;
      if (!triggerId) {
        return false;
      }
      options.submenu.open(triggerId);
      await tick();
      const first = menuItemsIn(options.submenu.activePanel)[0];
      if (first?.id) {
        first.scrollIntoView?.({ block: 'nearest' });
        options.selectionChanged(first.id);
      }
      return true;
    };

    const closeOpenSubmenu = () => {
      const activeId = options.submenu.activeId;
      if (!activeId) {
        return false;
      }
      options.submenu.close();
      options.selectionChanged(activeId);
      return true;
    };

    const handleActivate = async () => {
      if (!options.isOpen) {
        return;
      }
      if (!options.selectedId) {
        moveSelection('down');
        return;
      }
      if (await openFocusedSubmenu()) {
        return;
      }
      getCurrentElement()?.click();
    };

    const handleEscape = (event: KeyboardEvent) => {
      if (!options.isOpen) {
        return;
      }
      event.stopPropagation();
      if (closeOpenSubmenu()) {
        return;
      }
      options.selectionChanged(undefined);
      options.closeDropdown();
    };

    const handleHorizontal = (side: 'left' | 'right') => {
      if (!options.isOpen) {
        return;
      }
      const openDir = options.rtl ? 'left' : 'right';
      if (side === openDir) {
        void openFocusedSubmenu();
      } else {
        closeOpenSubmenu();
      }
    };

    return shortcuts([
      { shortcut: { key: 'ArrowUp' }, onShortcut: () => moveSelection('up') },
      { shortcut: { key: 'ArrowDown' }, onShortcut: () => moveSelection('down') },
      { shortcut: { key: 'ArrowRight' }, onShortcut: () => handleHorizontal('right') },
      { shortcut: { key: 'ArrowLeft' }, onShortcut: () => handleHorizontal('left') },
      { shortcut: { key: 'Escape' }, onShortcut: (event) => handleEscape(event), preventDefault: false },
      { shortcut: { key: ' ' }, onShortcut: () => void handleActivate() },
      { shortcut: { key: 'Enter' }, onShortcut: () => void handleActivate() },
    ])(node);
  };
};
