import { queryClient } from '#lib/queries/client.ts';
import { getAssetDuplicatesQuery } from '#lib/queries/duplicate.query.ts';
import { authenticate } from '#lib/utils/auth.ts';
import { curator } from '#lib/utils/curator.ts';
import { getFormatter } from '#lib/utils/i18n.ts';
import type { PageLoad } from './$types';

export const load = (async ({ url }) => {
  // Local Omarchy layer: one of the owner's tools ("Owner tools only for me"): a family account lands on Photos
  await authenticate(url, { admin: true });
  // Local Omarchy layer: payment slips with a QR code look alike to Gallery's duplicate detection although each is its
  // own transaction; Curator finds them (jobs/qrcodes.py) and the page leaves those groups out unless asked
  const [, qrDuplicateIds, $t] = await Promise.all([
    queryClient.query({ ...getAssetDuplicatesQuery(), staleTime: 0 }),
    curator
      .duplicatesWithQr()
      .then(({ groups }) => new Set(groups))
      .catch(() => new Set<string>()),
    getFormatter(),
  ]);

  return {
    qrDuplicateIds,
    meta: {
      title: $t('duplicates'),
    },
  };
}) satisfies PageLoad;
