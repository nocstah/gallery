<script lang="ts">
  // Local Omarchy layer: stands in for components/omarchy/OmarchyBar.svelte (which replaced NavigationBar in
  // UserPageLayout) the way navigation-bar-rail-aware.stub does for NavigationBar: it records the `railAware` prop,
  // and renders what the layout passes into the bar (its title row and tools), as the real bar does.
  import type { Snippet } from 'svelte';

  interface Props {
    railAware?: boolean;
    content?: Snippet;
    tools?: Snippet;
  }

  let { railAware, content, tools }: Props = $props();
</script>

<div data-testid="navigation-bar-stub" data-rail-aware={String(railAware)}>
  {@render content?.()}
  {@render tools?.()}
</div>
