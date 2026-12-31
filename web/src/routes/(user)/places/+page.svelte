<script lang="ts">
  import UserPageLayout from '#lib/components/layouts/UserPageLayout.svelte';
  import LoadingSpinner from '#lib/components/shared-components/LoadingSpinner.svelte';
  import { keepRouteData } from '#lib/gallery/utils/keep-route-data.svelte.ts';
  import { placeFaces } from '#lib/managers/place-faces.svelte.ts';
  import { placeStats } from '#lib/managers/place-stats.svelte.ts';
  import { createPreloadedQuery } from '#lib/queries/client.ts';
  import { getAssetsByCityQuery } from '#lib/queries/search.query.ts';
  import { locale, placesViewSettings } from '#lib/stores/preferences.store.ts';
  import { rankPlaces } from '#lib/utils/place-stats.ts';
  import { type AssetResponseDto } from '@immich/sdk';
  import { onMount } from 'svelte';
  import { t } from 'svelte-i18n';
  import PlacesControls from './PlacesControls.svelte';
  import PlacesList from './PlacesList.svelte';

  const query = createPreloadedQuery(getAssetsByCityQuery);
  const keptItems = keepRouteData(() => query.data, Array.isArray);
  const items = $derived(keptItems.current);

  type AssetWithCity = AssetResponseDto & {
    exifInfo: {
      city: string;
    };
  };

  let searchQuery = $state('');
  let searchResultCount = $state(0);
  let placesGroups: string[] = $state([]);

  let cities = $derived(items.filter((item): item is AssetWithCity => !!item.exifInfo?.city));

  // Local Omarchy layer: the places that hold the most photos first (managers/place-stats; upstream: by the city's
  // name), each with its count and years. The grid waits for the counts (a moment at most) and keeps the order it
  // first took, so no tile moves under the reader's eyes; a count that comes later only fills its tile in. A place
  // the Photos page would show nothing for (its photos all archived, or another account's) is left out.
  const PATIENCE_MS = 2000;
  const keyOf = (item: AssetWithCity) => ({ city: item.exifInfo.city, country: item.exifInfo.country });
  let order = $state<string[]>();
  onMount(() => {
    const list = cities;
    const controller = new AbortController();
    void placeStats
      .settle(
        list.map((item) => keyOf(item)),
        PATIENCE_MS,
        controller.signal,
      )
      .then(() => {
        if (controller.signal.aborted) {
          return;
        }
        const ranked = rankPlaces(list, keyOf, (place) => placeStats.get(place), $locale);
        order = ranked.map(({ id }) => id);
        // Local Omarchy layer: the first screen's faces asked for first, the places with the most photos first
        // (managers/place-faces); each tile asks for its own as it comes near the view
        placeFaces.request(ranked.slice(0, placeFaces.firstScreen()).map((item) => keyOf(item)));
      });
    return () => controller.abort();
  });
  let places = $derived.by(() => {
    if (!order) {
      return [];
    }
    const byId = new Map(cities.map((item) => [item.id, item]));
    return order
      .map((id) => byId.get(id))
      .filter((item): item is AssetWithCity => !!item && placeStats.get(keyOf(item))?.count !== 0);
  });
  let countVisiblePlaces = $derived(searchQuery ? searchResultCount : order ? places.length : cities.length);

  let innerHeight: number = $state(0);
</script>

<svelte:window bind:innerHeight />

<UserPageLayout
  title={$t('places')}
  description={countVisiblePlaces === 0 && !searchQuery ? undefined : `(${countVisiblePlaces.toLocaleString($locale)})`}
>
  {#snippet buttons()}
    <div class="flex place-items-center gap-2">
      <PlacesControls {placesGroups} bind:searchQuery />
    </div>
  {/snippet}

  {#if order}
    <PlacesList
      {places}
      userSettings={$placesViewSettings}
      {searchQuery}
      bind:searchResultCount
      bind:placesGroupIds={placesGroups}
      onClearSearch={() => (searchQuery = '')}
    />
  {:else}
    <div class="flex items-center justify-center py-16">
      <LoadingSpinner size="giant" />
    </div>
  {/if}
</UserPageLayout>
