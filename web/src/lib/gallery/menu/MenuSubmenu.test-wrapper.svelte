<script lang="ts">
  import MenuOption from '#lib/components/shared-components/context-menu/MenuOption.svelte';
  import { optionClickCallbackStore, selectedIdStore } from '#lib/stores/context-menu.store.ts';
  import MenuSubmenu from './MenuSubmenu.svelte';
  import { createSubmenuContext } from './submenu-context.svelte';
  import { tileMenuNavigation } from './tile-menu-navigation';

  interface Props {
    rtl?: boolean;
    onClose?: () => void;
    onAction?: (name: string) => void;
    inlineMode?: 'submenu' | 'inline' | 'hidden';
    hiddenMode?: 'submenu' | 'inline' | 'hidden';
  }

  let {
    rtl = false,
    onClose = () => {},
    onAction = () => {},
    inlineMode = 'inline',
    hiddenMode = 'hidden',
  }: Props = $props();

  const submenu = createSubmenuContext();
  let isOpen = $state(true);
  let menuContainer: HTMLUListElement | undefined = $state();

  const close = () => {
    submenu.close();
    isOpen = false;
    $selectedIdStore = undefined;
    onClose();
  };

  $effect(() => {
    if (isOpen) {
      $optionClickCallbackStore = close;
    }
  });

  $effect(() => () => submenu.destroy());
</script>

<div
  {@attach tileMenuNavigation({
    closeDropdown: close,
    container: menuContainer,
    isOpen,
    rtl,
    submenu,
    selectedId: $selectedIdStore,
    selectionChanged: (id) => ($selectedIdStore = id),
  })}
>
  {#if isOpen}
    <ul bind:this={menuContainer} role="menu" aria-label="Root menu" tabindex="-1">
      <MenuOption text="Favorite" onClick={() => onAction('favorite')} />
      <MenuSubmenu text="Move to" shortcutLabel="⇧V" testId="submenu-move">
        <MenuOption text="Villa" onClick={() => onAction('villa')} />
        <MenuOption text="Archive" onClick={() => onAction('archive')} />
      </MenuSubmenu>
      <MenuSubmenu text="Edit" testId="submenu-edit">
        <MenuOption text="Rotate right" onClick={() => onAction('rotate-right')} />
        <MenuOption text="Change date" onClick={() => onAction('change-date')} />
      </MenuSubmenu>
      <MenuSubmenu text="Solo group" mode={inlineMode} testId="submenu-inline">
        <MenuOption text="Promoted download" onClick={() => onAction('download')} />
      </MenuSubmenu>
      <MenuSubmenu text="Empty group" mode={hiddenMode} testId="submenu-hidden">
        <MenuOption text="Hidden item" onClick={() => onAction('hidden')} />
      </MenuSubmenu>
      <MenuOption text="Delete" onClick={() => onAction('delete')} />
    </ul>
  {/if}
</div>
