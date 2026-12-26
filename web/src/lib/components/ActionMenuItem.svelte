<script lang="ts">
  import MenuOption from '#lib/components/shared-components/context-menu/MenuOption.svelte';
  import { getLinkProps, isEnabled } from '#lib/utils.ts';
  import { shortcutLabel, type ActionItem } from '@immich/ui';

  type Props = {
    action: ActionItem;
    disabled?: boolean;
    /**
    Local Omarchy layer: show the action's key at the row's end, as the menus show B, V, Q and ⇧D (for menus where
    that key does the same thing, such as the photos' right-click menu, which acts on the selection like the bar)
    */
    hint?: boolean;
  };

  const { action, disabled = false, hint = false }: Props = $props();
  const { title, icon } = $derived(action);
  const key = $derived.by(() => {
    const first = Array.isArray(action.shortcuts) ? action.shortcuts[0] : action.shortcuts;
    return hint && first ? shortcutLabel(first) : '';
  });
</script>

{#if icon && isEnabled(action)}
  <MenuOption
    {icon}
    text={title}
    {disabled}
    shortcutLabel={key}
    {...getLinkProps(action)}
    onClick={(event: Event) => action.onAction?.({ event, action })}
  />
{/if}
