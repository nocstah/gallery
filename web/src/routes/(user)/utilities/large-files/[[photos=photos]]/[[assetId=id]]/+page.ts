import { queryClient } from '#lib/queries/client.ts';
import { searchLargeAssetsQuery } from '#lib/queries/search.query.ts';
import { authenticate } from '#lib/utils/auth.ts';
import { getFormatter } from '#lib/utils/i18n.ts';
import type { PageLoad } from './$types';

export const load = (async ({ url }) => {
  // Local Omarchy layer: one of the owner's tools ("Owner tools only for me"): a family account lands on Photos
  await authenticate(url, { admin: true });
  await queryClient.query({ ...searchLargeAssetsQuery(), staleTime: 0 });
  const $t = await getFormatter();

  return {
    meta: {
      title: $t('large_files'),
    },
  };
}) satisfies PageLoad;
