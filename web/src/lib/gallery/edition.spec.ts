import type { PublicConfigDto, ServerFeaturesDto } from '@immich/sdk';
import {
  leftOutOfVaults,
  markEdition,
  notInVaults,
  systemSettingInVaults,
  vaultEdition,
  vaultFeatures,
  vaultMapConfig,
} from './edition';

// Local Omarchy layer: one source, two Kiokus. A build is the full edition unless local-build.sh asks for the vault
// edition, which a vault's private Gallery serves: one person's, on this computer only, locked most of the time.
describe('Kioku edition', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('is the full edition unless a build asks for the vault edition', () => {
    expect(vaultEdition()).toBe(false);
    expect(() => notInVaults(new URL('https://kioku.localhost:2283/spaces'))).not.toThrow();
  });

  it('marks the page with its edition', () => {
    markEdition();
    expect(document.documentElement.dataset.kiokuEdition).toBe('full');
    vi.stubEnv('VITE_KIOKU_EDITION', 'vault');
    markEdition();
    expect(document.documentElement.dataset.kiokuEdition).toBe('vault');
  });

  it('knows the pages a vault leaves out by whole path segments', () => {
    const left = [
      '/command',
      '/inbox',
      '/chat',
      '/ask',
      '/utilities/slips',
      '/from-the-beginning',
      '/sharing',
      '/spaces',
      '/spaces/space-1/members',
      '/shared-links',
      '/shared-links/link-1/edit',
      '/partners/user-1',
      '/share/key-1',
      '/s/slug-1',
      '/admin/users',
      '/admin/users/user-1/edit',
      '/admin/user-management',
      '/install',
      '/map',
      '/utilities/geolocation',
      '/admin/library-management/new',
      '/admin/storage-migration',
      '/buy',
      '/locked',
      '/locked/photos/asset-1',
      '/auth/pin-prompt',
    ];
    for (const path of left) {
      expect(leftOutOfVaults(path), path).toBe(true);
    }
    const kept = [
      '/photos',
      '/search',
      '/shares',
      '/albums',
      '/people',
      '/places',
      '/explore',
      '/memories/memory-1',
      '/archive',
      '/trash',
      '/import',
      '/utilities',
      '/utilities/duplicates',
      '/admin',
      '/admin/system-settings',
      '/admin/user',
    ];
    for (const path of kept) {
      expect(leftOutOfVaults(path), path).toBe(false);
    }
  });

  it('decodes percent-encoding, repeated slashes, dot-segments, and fails closed on malformed encoding', () => {
    for (const path of [
      '/%6cocked',
      '/%6Cocked/photos/asset-1',
      '/admin/%73torage-migration',
      '/%73haring',
      '/%69nbox',
      '/utilities/%73lips',
      '/admin/storage%2dmigration',
      '//locked',
      '///admin///%73torage-migration',
      '/a/%2e%2e/locked',
      '/%2e/sharing',
      '/%ZZ',
      '/%E0%A4%A',
      '/photos/%',
    ]) {
      expect(leftOutOfVaults(path), path).toBe(true);
    }
    expect(leftOutOfVaults('/%70hotos')).toBe(false);
  });

  it('also matches SvelteKit route ids, stripping route groups', () => {
    expect(leftOutOfVaults('/anything', '/(user)/locked/[[photos=photos]]/[[assetId=id]]')).toBe(true);
    expect(leftOutOfVaults('/anything', '/admin/users/(list)/new')).toBe(true);
    expect(leftOutOfVaults('/anything', '/admin/storage-migration')).toBe(true);
    expect(leftOutOfVaults('/photos', '/(user)/photos/[[assetId=id]]')).toBe(false);
    expect(leftOutOfVaults('/photos', null)).toBe(false);
  });

  it("sends a vault's Gallery from each page it leaves out to Photos, and from nowhere else", () => {
    vi.stubEnv('VITE_KIOKU_EDITION', 'vault');
    expect(vaultEdition()).toBe(true);
    for (const [url, routeId] of [
      ['https://vault-0123456789.localhost:2295/spaces/space-1', undefined],
      ['https://vault-0123456789.localhost:2295/%6cocked', undefined],
      ['https://vault-0123456789.localhost:2295/admin/%73torage-migration', undefined],
      ['https://vault-0123456789.localhost:2295/%ZZ', undefined],
      ['https://vault-0123456789.localhost:2295/photos', '/(user)/locked/[[photos=photos]]/[[assetId=id]]'],
    ] as const) {
      let thrown: unknown;
      try {
        notInVaults(new URL(url), routeId);
      } catch (error) {
        thrown = error;
      }
      expect(thrown, url).toMatchObject({ status: 307, location: '/photos' });
    }
    expect(() =>
      notInVaults(new URL('https://vault-0123456789.localhost:2295/photos'), '/(user)/photos/[[assetId=id]]'),
    ).not.toThrow();
  });

  it('hides outbound and multi-user admin system settings in the vault edition', () => {
    for (const hidden of ['external-library', 'notifications', 'user-settings', 'version-check']) {
      expect(systemSettingInVaults(hidden), hidden).toBe(false);
    }
    for (const kept of ['machine-learning', 'image', 'trash', 'location', 'storage-template']) {
      expect(systemSettingInVaults(kept), kept).toBe(true);
    }
  });

  it('offers no map or email in a vault, and gives its maps an empty style that asks no tile server', () => {
    const features = { map: true, email: true, search: true } as ServerFeaturesDto;
    const config = {
      map: {
        enabled: true,
        darkStyle: 'https://tiles.example/dark.json',
        lightStyle: 'https://tiles.example/light.json',
      },
      server: { loginPageMessage: 'hello' },
    } as PublicConfigDto;
    expect(vaultFeatures(features)).toBe(features);
    expect(vaultMapConfig(config)).toBe(config);

    vi.stubEnv('VITE_KIOKU_EDITION', 'vault');
    expect(vaultFeatures(features)).toEqual({ map: false, email: false, search: true });
    const vault = vaultMapConfig(config);
    expect(vault.server.loginPageMessage).toBe('hello');
    expect(vault.map.enabled).toBe(false);
    for (const style of [vault.map.darkStyle, vault.map.lightStyle]) {
      const [scheme, body] = style.split(',', 2);
      expect(scheme).toBe('data:application/json');
      expect(JSON.parse(decodeURIComponent(body))).toEqual({ version: 8, sources: {}, layers: [] });
    }
  });
});
