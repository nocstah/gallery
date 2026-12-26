import { createFilterState } from '#lib/components/filter-panel/filter-panel.ts';
import { EXPLORE_MEMORY_COUNT } from '#lib/gallery/queries/memory-pages.query.ts';
import { authManager } from '#lib/managers/auth-manager.svelte.ts';
import { memoryManager } from '#lib/managers/memory-manager.svelte.ts';
import { queryClient } from '#lib/queries/client.ts';
import { searchMemoriesQuery } from '#lib/queries/memory.query.ts';
import { getAllPeopleQuery } from '#lib/queries/person.query.ts';
import { getExploreDataQuery } from '#lib/queries/search.query.ts';
import { authenticate } from '#lib/utils/auth.ts';
import { getFormatter } from '#lib/utils/i18n.ts';
import { buildPhotosTimelineOptions } from '#lib/utils/photos-filter-options.ts';
import { weekDaysAcrossYears, weekYears, type WeekYear } from '#lib/utils/week-across-years.ts';
import {
  TimeBucketSize,
  getAssetsByCity,
  getTimeBucketCovers,
  getTimeBuckets,
  type AssetResponseDto,
} from '@immich/sdk';
import type { PageLoad } from './$types';

/**
Local Omarchy layer: this week in every past year with photos in it, one photo each (utils/week-across-years), from
the Photos page's own timeline: its months, then the covers of this week's days in the years that have photos in
the week's months. Two requests; a failure leaves the row out.
*/
const loadWeekAcrossYears = async (): Promise<WeekYear[]> => {
  if (!authManager.authenticated) {
    return [];
  }
  const scope = buildPhotosTimelineOptions(createFilterState(), authManager.user.id) as Parameters<
    typeof getTimeBuckets
  >[0];
  const today = new Date();
  const months = await getTimeBuckets({ ...authManager.params, ...scope, bucketSize: TimeBucketSize.Month });
  const days = weekDaysAcrossYears(today, months);
  if (days.length === 0) {
    return [];
  }
  const covers = await getTimeBucketCovers({
    ...authManager.params,
    ...scope,
    bucketSize: TimeBucketSize.Day,
    timeBuckets: days.map(({ key }) => key),
  });
  return weekYears(today, days, covers);
};

export const load = (async ({ url }) => {
  await authenticate(url);
  void memoryManager.applyPreferences();

  const [memories, cities, week] = await Promise.all([
    queryClient.query(searchMemoriesQuery({ ...memoryManager.filters, size: EXPLORE_MEMORY_COUNT })),
    // Local Omarchy layer: every place, for the row of those that hold the most photos (managers/place-stats); a
    // failure leaves the row out rather than the page
    getAssetsByCity().catch((): AssetResponseDto[] => []),
    loadWeekAcrossYears().catch((): WeekYear[] => []),
    queryClient.query({ ...getAllPeopleQuery({ withHidden: false, withSharedSpaces: true }), staleTime: 0 }),
    queryClient.query({ ...getExploreDataQuery(), staleTime: 0 }),
  ]);
  const $t = await getFormatter();

  return {
    memories,
    cities,
    week,
    meta: {
      title: $t('explore'),
    },
  };
}) satisfies PageLoad;
