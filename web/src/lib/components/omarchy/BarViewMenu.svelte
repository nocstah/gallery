<script lang="ts">
  // Local Omarchy layer: the one bar's view menu. What you set now and then, not every minute, lives here instead of
  // in the bar: the order (on a page that can be sorted), and for photo grids the thumbnail size, day labels,
  // expanded stacks and the compact grid; then the theme (following Omarchy, the default, or held light or dark: the
  // one light/dark control, which Settings › Theme points to) and All themes, the way to Settings › Theme, rounded
  // corners, the inspector window and Cast (when a cast target is around). Shift+wheel, Ctrl+wheel and + - 0 resize
  // the thumbnails directly.
  import { authManager } from '#lib/managers/auth-manager.svelte.ts';
  import { globalSearchManager } from '#lib/managers/global-search-manager.svelte.ts';
  import { inspectorFeed, inspectorFits } from '#lib/managers/inspector-link.svelte.ts';
  import {
    HOVER_ZOOM_MAX_PX,
    HOVER_ZOOM_MIN_PX,
    ZOOM_MAX,
    ZOOM_MIN,
    thumbnailZoomManager,
    type HoverZoomMode,
  } from '#lib/managers/thumbnail-zoom-manager.svelte.ts';
  import { getGlobalActions } from '#lib/services/app.service.ts';
  import { mediaQueryManager } from '#lib/stores/media-query-manager.svelte.ts';
  import { corners } from '#lib/theme/corners.svelte.ts';
  import { FOLLOW_OMARCHY, galleryThemes } from '#lib/theme/theme-manager.svelte.ts';
  import { getSearchablePageState } from '#lib/utils/searchable-page-search.ts';
  import { Icon, ThemePreference, themeManager } from '@immich/ui';
  import { mdiCast, mdiChevronRight, mdiEyeSettingsOutline } from '@mdi/js';
  import { t } from 'svelte-i18n';
  import { page } from '$app/state';

  let open = $state(false);
  let box = $state<HTMLElement>();
  let hasGrid = $state(false);
  let hasTiles = $state(false);

  const searchable = $derived(getSearchablePageState(page.url));
  const order = $derived(searchable.sortOrder === 'asc' ? 'asc' : 'desc');
  const { Cast } = $derived(getGlobalActions($t));
  const canCast = $derived(Cast.$if?.() ?? true);
  const canHoverZoom = $derived(hasTiles && !mediaQueryManager.pointerCoarse);
  // the inspector goes on a second screen: a phone or a touch-first tablet has none, so it is not offered there (one
  // that is open, opened from a wider window, can still be switched off)
  const canInspect = $derived(
    authManager.authenticated && !authManager.isSharedLink && (inspectorFits() || inspectorFeed.listening),
  );
  // the default: Omarchy's palette in the desktop's light or dark; Light or Dark hold that face whatever the desktop does
  const followsOmarchy = $derived(
    galleryThemes.current === FOLLOW_OMARCHY && themeManager.preference === ThemePreference.System,
  );

  const toggle = () => {
    hasGrid = document.querySelector('#asset-grid') !== null;
    hasTiles = hasGrid || document.querySelector('[data-thumbnail-focus-container]') !== null;
    // an inspector not heard from lately is gone, so the switch says what is there
    inspectorFeed.refresh();
    open = !open;
  };

  const close = (event: Event) => {
    if (!open) {
      return;
    }
    if (event instanceof KeyboardEvent ? event.key === 'Escape' : !box?.contains(event.target as Node)) {
      open = false;
    }
  };

  const setOrder = (mode: 'asc' | 'desc') => {
    if (mode !== order) {
      void globalSearchManager.applySearchSort(mode, searchable.query);
    }
  };

  const toggles = $derived([
    {
      label: $t('day_labels'),
      on: thumbnailZoomManager.dayLabels,
      set: (v: boolean) => (thumbnailZoomManager.dayLabels = v),
    },
    {
      label: $t('expand_stacks'),
      on: thumbnailZoomManager.expandStacks,
      set: (v: boolean) => (thumbnailZoomManager.expandStacks = v),
    },
    {
      label: $t('compact_view'),
      on: thumbnailZoomManager.compact,
      set: (v: boolean) => (thumbnailZoomManager.compact = v),
    },
  ]);

  const hoverZoomModes = $derived<{ value: HoverZoomMode; label: string }[]>([
    { value: 'off', label: $t('hover_zoom_off') },
    { value: 'small', label: $t('hover_zoom_small') },
    { value: 'on', label: $t('hover_zoom_always') },
  ]);
</script>

<svelte:window onpointerdown={close} onkeyup={close} />

<div class="ws-view" bind:this={box}>
  <button
    type="button"
    class="ws-bar-icon"
    aria-label={$t('display_options')}
    title={$t('display_options')}
    aria-expanded={open}
    onclick={toggle}
  >
    <Icon icon={mdiEyeSettingsOutline} size="20" />
  </button>

  {#if open}
    <div class="ws-view-sheet" role="group" aria-label={$t('display_options')}>
      {#if searchable.isSearchable}
        <div class="ws-view-seg" role="radiogroup" aria-label={$t('display_options')}>
          <button type="button" role="radio" aria-checked={order === 'desc'} onclick={() => setOrder('desc')}>
            {$t('newest_first')}
          </button>
          <button type="button" role="radio" aria-checked={order === 'asc'} onclick={() => setOrder('asc')}>
            {$t('oldest_first')}
          </button>
        </div>
      {/if}

      {#if hasGrid}
        <label class="ws-view-row ws-view-size">
          <span>{$t('thumbnail_size')}</span>
          <!-- one way: the slider shows the size and sets it only when moved (never writes back on its own) -->
          <input
            type="range"
            min={ZOOM_MIN}
            max={ZOOM_MAX}
            step="0.01"
            value={thumbnailZoomManager.scale}
            oninput={(event) => (thumbnailZoomManager.scale = Number(event.currentTarget.value))}
          />
        </label>
        {#each toggles as item (item.label)}
          <button
            type="button"
            class="ws-view-row"
            role="switch"
            aria-checked={item.on}
            onclick={() => item.set(!item.on)}
          >
            <span>{item.label}</span>
            <span class="ws-view-switch" aria-hidden="true"></span>
          </button>
        {/each}
      {/if}

      {#if canHoverZoom}
        <div class="ws-view-hover-group">
          <div class="ws-view-row ws-view-hover-head">
            <span>{$t('hover_zoom')}</span>
            {#if thumbnailZoomManager.hoverZoom === 'small'}
              <span class="ws-view-value">≤ {thumbnailZoomManager.hoverZoomMaxPx} px</span>
            {/if}
          </div>
          <div class="ws-view-seg ws-view-hover" role="radiogroup" aria-label={$t('hover_zoom')}>
            {#each hoverZoomModes as option (option.value)}
              <button
                type="button"
                role="radio"
                aria-checked={thumbnailZoomManager.hoverZoom === option.value}
                onclick={() => (thumbnailZoomManager.hoverZoom = option.value)}
              >
                {option.label}
              </button>
            {/each}
          </div>
          {#if thumbnailZoomManager.hoverZoom === 'small'}
            <label class="ws-view-row ws-view-size">
              <span>{$t('hover_zoom_max_size')}</span>
              <input
                type="range"
                min={HOVER_ZOOM_MIN_PX}
                max={HOVER_ZOOM_MAX_PX}
                step="10"
                value={thumbnailZoomManager.hoverZoomMaxPx}
                oninput={(event) => (thumbnailZoomManager.hoverZoomMaxPx = Number(event.currentTarget.value))}
              />
            </label>
          {/if}
        </div>
      {/if}

      <hr />
      <div class="ws-view-seg ws-view-theme" role="radiogroup" aria-label={$t('theme')}>
        <button
          type="button"
          role="radio"
          aria-checked={followsOmarchy}
          onclick={() => galleryThemes.choose(FOLLOW_OMARCHY)}
        >
          {$t('theme_follow_omarchy')}
        </button>
        <button
          type="button"
          role="radio"
          aria-checked={!followsOmarchy && themeManager.preference === ThemePreference.Light}
          onclick={() => themeManager.setPreference(ThemePreference.Light)}
        >
          {$t('light')}
        </button>
        <button
          type="button"
          role="radio"
          aria-checked={!followsOmarchy && themeManager.preference === ThemePreference.Dark}
          onclick={() => themeManager.setPreference(ThemePreference.Dark)}
        >
          {$t('dark')}
        </button>
      </div>
      <!-- the themes to wear, where they are chosen (Settings › Theme); a link, so the menu closes behind it as it does
           behind Cast -->
      <a class="ws-view-row" href="/user-settings?isOpen=theme" onclick={() => (open = false)}>
        <span>{$t('view_menu_all_themes')}</span>
        <Icon icon={mdiChevronRight} size="16" aria-hidden />
      </a>
      <button
        type="button"
        class="ws-view-row"
        role="switch"
        aria-checked={corners.rounded}
        onclick={() => corners.set(!corners.rounded)}
      >
        <span>{$t('rounded_corners')}</span>
        <span class="ws-view-switch" aria-hidden="true"></span>
      </button>
      <!-- the inspector, a window of its own for a second screen (managers/inspector-link), for a signed-in account;
           like Cast it opens something else, so the menu closes behind it -->
      {#if canInspect}
        <button
          type="button"
          class="ws-view-row"
          role="switch"
          aria-checked={inspectorFeed.listening}
          aria-keyshortcuts="Shift+I"
          onclick={() => {
            open = false;
            inspectorFeed.toggle();
          }}
        >
          <span>{$t('inspector_window')}</span>
          <span class="ws-view-end">
            <kbd class="ws-view-key" aria-hidden="true">⇧I</kbd>
            <span class="ws-view-switch" aria-hidden="true"></span>
          </span>
        </button>
      {/if}
      {#if canCast}
        <button
          type="button"
          class="ws-view-row"
          onclick={(event) => {
            open = false;
            Cast.onAction?.({ action: Cast, event });
          }}
        >
          <span>{$t('cast')}</span>
          <Icon icon={mdiCast} size="16" />
        </button>
      {/if}
    </div>
  {/if}
</div>

<style>
  .ws-view {
    position: relative;
  }
  /* a sheet under the icon: one frame, the theme's corners, rows edge to edge */
  .ws-view-sheet {
    position: absolute;
    top: calc(100% + 0.5rem);
    right: 0;
    z-index: 60;
    display: grid;
    gap: 2px;
    width: 16.5rem;
    padding: 6px;
    border: 1px solid var(--ws-hairline);
    border-radius: var(--ws-radius);
    background: var(--immich-ui-light);
    box-shadow: 0 12px 32px -8px rgb(0 0 0 / 0.28);
  }
  .ws-view-sheet hr {
    margin: 4px -6px;
    border-color: var(--ws-hairline);
  }
  .ws-view-seg {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 2px;
    margin-bottom: 4px;
    padding: 2px;
    background: color-mix(in oklab, var(--immich-ui-dark) 6%, transparent);
    border-radius: var(--ws-radius);
  }
  /* the default's name keeps its one line; Light and Dark share the rest */
  .ws-view-theme {
    grid-template-columns: max-content 1fr 1fr;
    margin-block: 2px 0;
  }
  .ws-view-theme button {
    white-space: nowrap;
  }
  /* an option not chosen is muted, a step toward the ink (as on a menu's glass, omarchy-world.css): on the track's tint
     the muted ink fell to 4.0:1 in the dark face and 4.2:1 in the light one (2026-10-18) */
  .ws-view-seg button {
    padding: 0.35rem 0.5rem;
    border-radius: var(--ws-radius);
    color: color-mix(in oklab, var(--immich-ui-muted) 70%, var(--immich-ui-dark));
    font-size: var(--ws-text-meta);
    font-weight: 600;
  }
  .ws-view-seg button[aria-checked='true'] {
    background: var(--immich-ui-dark);
    color: var(--immich-ui-light);
  }
  .ws-view-row {
    display: flex;
    gap: 0.75rem;
    align-items: center;
    justify-content: space-between;
    min-height: 2.1rem;
    padding: 0.3rem 0.55rem;
    border-radius: var(--ws-radius);
    color: var(--immich-ui-dark);
    font-size: var(--ws-text-meta);
    font-weight: 500;
    text-align: start;
  }
  button.ws-view-row:hover,
  a.ws-view-row:hover {
    background: color-mix(in oklab, var(--ws-accent) 16%, transparent);
  }
  .ws-view-row:focus-visible,
  .ws-view-seg button:focus-visible {
    outline: var(--ws-border) solid var(--ws-accent);
    outline-offset: -2px;
  }
  .ws-view-size input {
    width: 7.5rem;
    accent-color: var(--immich-ui-dark);
    cursor: pointer;
  }
  .ws-view-hover-group {
    display: grid;
    gap: 2px;
    margin-top: 2px;
  }
  .ws-view-hover-head {
    min-height: 1.75rem;
    padding-block: 0.2rem 0.1rem;
  }
  .ws-view-hover {
    grid-template-columns: repeat(3, 1fr);
    margin-bottom: 0;
  }
  .ws-view-value {
    font-family: var(--ws-font-data);
    font-size: var(--ws-text-data);
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    color: var(--immich-ui-muted);
  }
  /* a switch drawn square, as every switch in the layer (omarchy-world.css): an outlined track whose muted knob fills
     its height but for an even 2px, inverted (ink track, surface knob) when on. A small translucent knob in a faint
     frame read as an empty checkbox, and on it took the accent, which marks focus only */
  .ws-view-switch {
    position: relative;
    flex: none;
    width: 2rem;
    height: 1.125rem;
    border: 1px solid color-mix(in oklab, var(--immich-ui-dark) 55%, transparent);
    border-radius: var(--ws-radius);
    transition:
      background-color 140ms,
      border-color 140ms;
  }
  .ws-view-switch::after {
    content: '';
    position: absolute;
    top: 2px;
    left: 2px;
    width: calc(1.125rem - 6px);
    height: calc(1.125rem - 6px);
    border-radius: var(--ws-radius);
    background: var(--immich-ui-muted);
    transition:
      translate 160ms cubic-bezier(0.22, 1, 0.36, 1),
      background-color 140ms;
  }
  [aria-checked='true'] > .ws-view-switch,
  [aria-checked='true'] > .ws-view-end > .ws-view-switch {
    border-color: var(--immich-ui-dark);
    background: var(--immich-ui-dark);
  }
  [aria-checked='true'] > .ws-view-switch::after,
  [aria-checked='true'] > .ws-view-end > .ws-view-switch::after {
    translate: calc(2rem - 1.125rem) 0;
    background: var(--immich-ui-light);
  }
  @media (prefers-reduced-motion: reduce) {
    .ws-view-switch,
    .ws-view-switch::after {
      transition: none;
    }
  }
  /* a row's key, in data type before its switch */
  .ws-view-end {
    display: inline-flex;
    gap: 0.6rem;
    align-items: center;
  }
  .ws-view-key {
    font-family: var(--ws-font-data);
    font-size: var(--ws-text-data);
    font-weight: 600;
    color: var(--immich-ui-muted);
  }
  /* pointed at, the row's key takes its words' ink: on the accent's wash the muted key fell under AA (2026-10-18) */
  button.ws-view-row:hover .ws-view-key {
    color: inherit;
  }
</style>
