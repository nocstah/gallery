<script lang="ts">
  import { optionClickCallbackStore, selectedIdStore } from '#lib/stores/context-menu.store.ts';
  import {
    Icon,
    shortcutLabel as computeShortcutLabel,
    navigateTo,
    shortcuts,
    type IconLike,
    type Shortcut,
  } from '@immich/ui';

  type OnClick = (event: KeyboardEvent | MouseEvent) => void;

  type ButtonProps = {
    onClick: OnClick;
    href?: never;
  };

  type LinkProps = {
    onClick?: OnClick;
    href: string;
  };

  type Props = (ButtonProps | LinkProps) & {
    text: string;
    subtitle?: string;
    icon?: IconLike;
    activeColor?: string;
    textColor?: string;
    disabled?: boolean;
    shortcut?: Shortcut | null;
    shortcutLabel?: string;
    /** Local Omarchy layer: 'danger' marks a destructive item (the menus draw it red) */
    tone?: 'danger';
    /** Local Omarchy layer: a test hook, for a control that moved from the bar into a menu and keeps its id */
    testId?: string;
  };

  let {
    text,
    subtitle = '',
    icon,
    activeColor = 'bg-slate-300',
    textColor = 'text-immich-fg dark:text-immich-dark-bg',
    onClick,
    href,
    disabled = false,
    shortcut = null,
    shortcutLabel = '',
    tone,
    testId,
  }: Props = $props();

  const id = $props.id();
  const isActive = $derived($selectedIdStore === id);
  const label = $derived(shortcutLabel || (shortcut ? computeShortcutLabel(shortcut) : ''));

  const handleClick = (event: MouseEvent) => {
    if (disabled) {
      return;
    }
    // Svelte props can be lazy getters. Resolve the action while the menu's selection still exists, before closing
    // clears it (for example a video download whose handler captures the selected clips).
    const action = onClick;
    // eslint-disable-next-line unicorn/no-optional-chaining-on-undeclared-variable
    $optionClickCallbackStore?.();
    action?.(event);
  };

  const handleShortcut = (event: KeyboardEvent) => {
    onClick?.(event);
    if (href) {
      void navigateTo(href);
    }
  };
</script>

<svelte:window {@attach shortcuts(shortcut && !disabled ? [{ shortcut, onShortcut: handleShortcut }] : [])} />

<li role="none">
  <svelte:element
    this={href ? 'a' : 'button'}
    {id}
    href={disabled ? undefined : href}
    type={href ? undefined : 'button'}
    role="menuitem"
    tabindex="-1"
    aria-disabled={disabled}
    onclick={handleClick}
    onmouseenter={() => ($selectedIdStore = id)}
    onmouseleave={() => ($selectedIdStore = undefined)}
    data-tone={tone}
    data-testid={testId}
    class={[
      'flex w-full items-center gap-2 p-4 text-start text-sm font-medium focus:ring-2 focus:outline-none focus:ring-inset',
      textColor,
      disabled ? 'cursor-not-allowed opacity-50' : 'cursor-pointer',
      isActive && !disabled ? activeColor : 'bg-slate-100',
    ]}
  >
    {#if icon}
      <Icon {icon} aria-hidden size="18" />
    {/if}
    <span class="w-full">
      <span class="flex justify-between">
        {text}
        {#if label}
          <!-- Local Omarchy layer: the hint is for the eye; the item's name stays its action ("Download", not
               "Download ⇧D"), as screen readers and the tests read it -->
          <span class="ps-4 text-gray-500" aria-hidden="true">{label}</span>
        {/if}
      </span>
      {#if subtitle}
        <span class="block text-xs text-gray-500">{subtitle}</span>
      {/if}
    </span>
  </svelte:element>
</li>
