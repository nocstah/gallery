import { specialAlbums } from '#lib/managers/special-albums.svelte.ts';
import { Route } from '#lib/route.ts';
import { authenticate } from '#lib/utils/auth.ts';
import { getFormatter } from '#lib/utils/i18n.ts';
import { getAllAlbums } from '@immich/sdk';
import { error, redirect } from '@sveltejs/kit';
import type { PageLoad } from './$types';

// Local Omarchy layer: a special album's sidebar row (/todo, /villa: managers/special-albums) opens the album, or, before
// anything has gone there, says how to fill it
export const load = (async ({ params, url }) => {
  await authenticate(url);
  const special = specialAlbums.find(({ slug }) => slug === params.special);
  if (!special) {
    error(404);
  }
  // Villa and QR are the owner's own: a family account lands on Photos (managers/special-albums, `offered`)
  if (!special.offered) {
    redirect(307, Route.photos());
  }
  const [album] = await getAllAlbums({ name: special.name, isOwned: true });
  if (album) {
    const folder = url.searchParams.get('folder');
    const target = folder
      ? `${Route.viewAlbum({ id: album.id })}?folder=${encodeURIComponent(folder)}`
      : Route.viewAlbum({ id: album.id });
    redirect(307, target);
  }
  const $t = await getFormatter();

  return {
    slug: special.slug,
    meta: {
      title: $t(special.words.label),
    },
  };
}) satisfies PageLoad;
