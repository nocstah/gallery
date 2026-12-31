<script lang="ts">
  // Local Omarchy layer: 1-level floating submenu for TileContextMenu. Supports hover intent with diagonal-sweep grace,
  // click/tap toggle, viewport edge flipping & vertical clamping, RTL mirroring, smart inline single-item promotion
  // (mode="inline") and empty-group hiding (mode="hidden"), while portaling the submenu sheet to <body> so parent
  // ContextMenu overflow never clips it.
  import { languageManager } from '#lib/managers/language-manager.svelte.ts';
  import { selectedIdStore } from '#lib/stores/context-menu.store.ts';
  import { Icon, type IconLike } from '@immich/ui';
  import { mdiChevronLeft, mdiChevronRight } from '@mdi/js';
  import type { Snippet } from 'svelte';
  import { useSubmenuContext } from './submenu-context.svelte';

  interface Props {
    text: string;
    icon?: IconLike;
    shortcutLabel?: string;
    testId?: string;
    /**
    'submenu' renders a trigger row that opens a floating submenu panel;
    'inline' promotes its content directly into the parent menu (no 1-item submenus);
    'hidden' renders nothing.
    */
    mode?: 'submenu' | 'inline' | 'hidden';
    children: Snippet;
  }

  let { text, icon, shortcutLabel = '', testId, mode = 'submenu', children }: Props = $props();

  const id = $props.id();
  const submenuId = `submenu-${id}`;
  const controller = useSubmenuContext();

  let triggerElement: HTMLButtonElement | undefined = $state();
  let panelScrollView: HTMLDivElement | undefined = $state();
  let panelElement: HTMLUListElement | undefined = $state();
  let measured = $state(0);
  let windowInnerWidth = $state(0);
  let windowInnerHeight = $state(0);

  const isOpen = $derived(mode === 'submenu' && controller?.activeId === id);
  const isActive = $derived($selectedIdStore === id);
  const rtl = $derived(languageManager.rtl);

  $effect(() => {
    if (isOpen) {
      controller?.register(id, panelElement, triggerElement);
      return () => controller?.unregister(id);
    }
  });

  const toBody = (node: HTMLElement) => {
    (document.fullscreenElement ?? document.body).append(node);
    return { destroy: () => node.remove() };
  };

  const watchSize = (node: HTMLElement) => {
    if (typeof ResizeObserver === 'undefined') {
      return {};
    }
    const observer = new ResizeObserver(() => measured++);
    observer.observe(node);
    if (panelElement) {
      observer.observe(panelElement);
    }
    return { destroy: () => observer.disconnect() };
  };

  const position = $derived.by(() => {
    if (!isOpen || !triggerElement || !panelScrollView || !panelElement) {
      return { left: 0, top: 0, maxHeight: 0, needScrollBar: false };
    }
    void measured;
    const margin = 8;
    const overlap = 2;
    const sheetPadding = 6;
    const vw = windowInnerWidth || window.innerWidth || 1024;
    const vh = windowInnerHeight || window.innerHeight || 768;

    const triggerRect = triggerElement.getBoundingClientRect();
    const panelRect = panelScrollView.getBoundingClientRect();
    const style = getComputedStyle(panelScrollView);
    /* eslint-disable unicorn/prefer-number-coercion */
    const frame =
      (Number.parseFloat(style.paddingTop) || 0) +
      (Number.parseFloat(style.paddingBottom) || 0) +
      (Number.parseFloat(style.borderTopWidth) || 0) +
      (Number.parseFloat(style.borderBottomWidth) || 0);
    /* eslint-enable unicorn/prefer-number-coercion */

    const width = panelRect.width || 224;
    const height = (panelElement.scrollHeight || panelRect.height) + frame;

    const rightStart = triggerRect.right - overlap;
    const leftStart = triggerRect.left - width + overlap;

    let start = rtl ? leftStart : rightStart;
    if (!rtl && start + width > vw - margin && leftStart >= margin) {
      start = leftStart;
    } else if (rtl && start < margin && rightStart + width <= vw - margin) {
      start = rightStart;
    }
    const left = Math.max(margin, Math.min(vw - width - margin, start));

    const idealTop = triggerRect.top - sheetPadding;
    const top = Math.max(margin, Math.min(vh - height - margin, idealTop));
    const maxHeight = Math.max(80, vh - top - margin);
    const needScrollBar = height > maxHeight;

    return { left, top, maxHeight, needScrollBar };
  });

  const handleMouseEnter = () => {
    $selectedIdStore = id;
    controller?.scheduleOpen(id);
  };

  const handleMouseLeave = () => {
    if ($selectedIdStore === id && !isOpen) {
      $selectedIdStore = undefined;
    }
    controller?.scheduleClose();
  };

  const handleClick = (event: MouseEvent) => {
    event.stopPropagation();
    $selectedIdStore = id;
    if (isOpen) {
      controller?.close(id);
    } else {
      controller?.open(id);
    }
  };
</script>

<svelte:window bind:innerWidth={windowInnerWidth} bind:innerHeight={windowInnerHeight} />

{#if mode === 'inline'}
  {@render children()}
{:else if mode === 'submenu'}
  <li role="none">
    <button
      bind:this={triggerElement}
      {id}
      type="button"
      role="menuitem"
      tabindex="-1"
      aria-haspopup="menu"
      aria-expanded={isOpen}
      aria-controls={isOpen ? submenuId : undefined}
      data-submenu-trigger={id}
      data-submenu-open={isOpen ? 'true' : undefined}
      data-testid={testId}
      onclick={handleClick}
      onmouseenter={handleMouseEnter}
      onmouseleave={handleMouseLeave}
      class={[
        'flex w-full cursor-pointer items-center gap-2 p-4 text-start text-sm font-medium text-immich-fg focus:ring-2 focus:outline-none focus:ring-inset dark:text-immich-dark-bg',
        isActive ? 'bg-slate-300' : 'bg-slate-100',
      ]}
    >
      {#if icon}
        <Icon {icon} aria-hidden size="18" />
      {/if}
      <span class="flex w-full items-center justify-between gap-2">
        <span>{text}</span>
        <span class="flex shrink-0 items-center gap-1" aria-hidden="true">
          {#if shortcutLabel}
            <span class="ps-2 text-gray-500">{shortcutLabel}</span>
          {/if}
          <Icon icon={rtl ? mdiChevronLeft : mdiChevronRight} aria-hidden size="16" class="ws-submenu-chevron" />
        </span>
      </span>
    </button>
  </li>

  {#if isOpen}
    <div
      bind:this={panelScrollView}
      class={[
        'ws-submenu-panel fixed w-max max-w-75 min-w-48 immich-scrollbar rounded-lg shadow-lg',
        position.needScrollBar ? 'overflow-auto' : 'overflow-hidden',
      ]}
      style:left="{position.left}px"
      style:top="{position.top}px"
      style:max-height="{position.maxHeight}px"
      style:z-index={2_147_483_001}
      data-submenu-portal={id}
      use:toBody
      use:watchSize
      onmouseenter={() => controller?.cancelClose()}
      onmouseleave={() => controller?.scheduleClose()}
      role="presentation"
      tabindex="-1"
    >
      <ul
        id={submenuId}
        bind:this={panelElement}
        aria-label={text}
        class="flex flex-col outline-none"
        role="menu"
        tabindex="-1"
      >
        {@render children()}
      </ul>
    </div>
  {/if}
{/if}
