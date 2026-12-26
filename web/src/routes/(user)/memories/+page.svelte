<script lang="ts">
  import { scrollMemory } from '#lib/actions/scroll-memory.svelte.ts';
  import UserPageLayout from '#lib/components/layouts/UserPageLayout.svelte';
  import MemoryCard from '#lib/components/memories/MemoryCard.svelte';
  import InfiniteScrollSentinel from '#lib/components/shared-components/infinite-scroll-sentinel.svelte';
  import { createMemoryPagesQuery } from '#lib/gallery/queries/memory-pages.query.ts';
  import SeriesButton from '#lib/gallery/series/SeriesButton.svelte';
  import { authManager } from '#lib/managers/auth-manager.svelte.ts';
  import { memoryFacts } from '#lib/managers/memory-facts.svelte.ts';
  import { memoryManager } from '#lib/managers/memory-manager.svelte.ts';
  import { userPreferencesManager } from '#lib/managers/user-preferences-manager.svelte.ts';
  import MemoriesSettingsModal from '#lib/modals/MemoriesSettingsModal.svelte';
  import { createQuery } from '#lib/queries/client.ts';
  import { memoriesStatisticsQuery } from '#lib/queries/memory.query.ts';
  import { Route } from '#lib/route.ts';
  import { locale } from '#lib/stores/preferences.store.ts';
  import { getAssetMediaUrl, memoryLaneTitle } from '#lib/utils.ts';
  import { MEMORY_SECTIONS, cardsByFacts, memoryCardLine, type MemorySection } from '#lib/utils/memory-cards.ts';
  import { memoryCover } from '#lib/utils/memory-title.ts';
  import { getAltText } from '#lib/utils/thumbnail-util.ts';
  import { toTimelineAsset } from '#lib/utils/timeline-util.ts';
  import { Button, IconButton, LoadingSpinner, modalManager } from '@immich/ui';
  import { mdiFilterOutline, mdiTelevisionPlay } from '@mdi/js';
  import { t } from 'svelte-i18n';
  import type { PageData } from './$types';

  type Props = {
    data: PageData;
  };

  const { data }: Props = $props();

  const queries = {
    memories: createMemoryPagesQuery(() => memoryManager.filters),
    total: createQuery(() => memoriesStatisticsQuery(memoryManager.filters)),
  };
  const memories = $derived((queries.memories.data ?? []).filter(({ id }) => !memoryManager.isHeld(id)));

  // Local Omarchy layer: the memories as cards (cardsByFacts, utils/memory-cards): those that read the same are
  // one card, which plays them as one film; today's first under a heading of their own, then the earlier days' the
  // server still keeps, then the upcoming ones (generated a few days ahead) when the reader shows them. Upstream put
  // the upcoming ones first, as the server sorts them, under a body-size label.
  const SECTION_TITLES = {
    today: 'memories_today',
    earlier: 'memories_earlier',
    upcoming: 'memories_upcoming',
  } as const satisfies Record<MemorySection, string>;

  // Curator's facts title the cards, pick their covers and tell which memories read the same (memoryFacts: once per
  // memory, owner only)
  $effect(() => {
    memoryFacts.request(memories.map(({ id }) => id));
  });
  // the cards wait for them (a moment at most) before they are laid out, so none joins another or changes its cover
  // and title under the reader's eyes
  const ready = $derived(memoryFacts.settledAll(memories.map(({ id }) => id)));
  const allCards = $derived(cardsByFacts(memories));
  const sections = $derived(
    MEMORY_SECTIONS.map((section) => ({
      section,
      cards: allCards.filter((card) => card.section === section),
    })).filter(({ cards }) => cards.length > 0),
  );
  // the bar counts the cards on the page once they are laid out, and nothing before (2026-10-23, the owner's "counts
  // that match the cards"). It had shown the server's count of memories until every one was in, which never came: the
  // statistics count memories its search leaves out (37 against 36 found), and the cards fold memories that read the
  // same (23 of them), so the bar read "(37)" over 23 cards
  const count = $derived(queries.total.data === undefined || !ready ? undefined : allCards.length);

  const handleSettings = async () => {
    const settings = await modalManager.show(MemoriesSettingsModal);
    if (!settings) {
      return;
    }

    userPreferencesManager.memories = settings;
    void memoryManager.applyPreferences();
  };
</script>

<UserPageLayout
  title={data.meta.title}
  description={count === undefined ? undefined : `(${count.toLocaleString($locale)})`}
  {@attach scrollMemory({ routeStartsWith: Route.memories() })}
>
  {#snippet buttons()}
    <div class="flex place-items-center gap-2">
      <!-- Local Omarchy layer: a memory a day, from the beginning: the owner's Coming up (gallery/series) -->
      <SeriesButton />
      <!-- Local Omarchy layer: today's memories across the room, full screen (components/room) -->
      <Button
        href={Route.room()}
        leadingIcon={mdiTelevisionPlay}
        variant="ghost"
        size="small"
        color="secondary"
        title={$t('room_play')}
        aria-label={$t('room_play')}
        data-testid="memories-room"
      >
        <span class="ws-action-label">{$t('room')}</span>
      </Button>
      <IconButton
        shape="round"
        color="secondary"
        variant="ghost"
        indicator={userPreferencesManager.hasMemoryPreferences() ? 'primary' : undefined}
        icon={mdiFilterOutline}
        aria-label={$t('filters')}
        onclick={handleSettings}
      />
    </div>
  {/snippet}
  {#if ready && allCards.length > 0}
    <div class="ws-sharing">
      {#each sections as { section, cards } (section)}
        <section class="ws-sharing-section" aria-labelledby="memories-{section}" data-testid="memories-{section}">
          <h2 class="ws-sharing-heading" id="memories-{section}">
            {$t(SECTION_TITLES[section])}
            <span class="ws-inbox-meta">{cards.length.toLocaleString($locale)}</span>
          </h2>
          <div class="grid w-full grid-cols-1 gap-(--ws-gap) md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
            {#each cards as card (card.lead.id)}
              {const cover = $derived(memoryCover(card.lead, memoryFacts.get(card.lead.id)))}
              <MemoryCard
                class="size-full"
                item={{
                  id: card.lead.id,
                  title: $memoryLaneTitle(card.lead),
                  subtitle: memoryCardLine(card, $t, $locale),
                  href: Route.viewMemory({
                    id: card.lead.id,
                    assetId: card.assets[0].id,
                    isSaved: userPreferencesManager.memories.onlyFavorites || undefined,
                  }),
                  src: getAssetMediaUrl({ id: cover.id, cacheKey: cover.asset?.thumbhash }),
                  alt: $getAltText(toTimelineAsset(cover.asset ?? card.assets[0])),
                  isSaved: card.isSaved,
                  type: card.lead.type,
                }}
              />
            {/each}
          </div>
        </section>
      {/each}
    </div>
    <InfiniteScrollSentinel
      hasMore={queries.memories.hasNextPage}
      loading={queries.memories.isFetchingNextPage}
      onLoadMore={() => void queries.memories.fetchNextPage()}
      itemCount={memories.length}
    />
  {:else if queries.memories.isFetching || !ready}
    <div class="flex items-center justify-center py-16">
      <LoadingSpinner size="giant" />
    </div>
  {:else}
    <!-- Local Omarchy layer: an empty Memories page says why, and offers the next step. -->
    <div class="ws-empty" data-testid="memories-empty">
      <h2 class="ws-empty-title">{$t('memories_empty_title')}</h2>
      <p class="ws-empty-body">{$t('memories_empty_body')}</p>
      <div class="ws-empty-actions">
        <button type="button" class="ws-empty-action" onclick={handleSettings}>{$t('memories_empty_settings')}</button>
        {#if authManager.authenticated && authManager.user.isAdmin}
          <a class="ws-empty-link" href={Route.queues()}>{$t('memories_empty_queues')}</a>
        {/if}
      </div>
    </div>
  {/if}
</UserPageLayout>
