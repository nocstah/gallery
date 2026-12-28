import { authManager } from '#lib/managers/auth-manager.svelte.ts';
import { eventManager } from '#lib/managers/event-manager.svelte.ts';
import { test } from '#test/unit/fixtures.ts';
import { afterEach, beforeEach, describe, expect, vi } from 'vitest';

const ONE_HOUR = 60 * 60 * 1000;

describe('AuthManager', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  test('stays authenticated after the app idles', async ({ data }) => {
    await authManager.load();

    vi.advanceTimersByTime(ONE_HOUR);

    expect(authManager.authenticated).toBe(true);
    expect(authManager.user.id).toBe(data.user.id);
  });

  test('emits AuthLogout before external OAuth logout redirects', async ({ api }) => {
    await authManager.load();
    const events: string[] = [];
    const off = eventManager.on({
      AuthLogout: () => {
        events.push('AuthLogout');
      },
    });
    const onNavigate = (event: NavigateEvent) => {
      events.push(`navigate:${new URL(event.destination.url).pathname}`);
      event.preventDefault();
    };
    navigation.addEventListener('navigate', onNavigate);
    try {
      api.on({
        logout: () => ({ status: 200, json: { successful: true, redirectUri: `${location.origin}/oauth-logout` } }),
      });
      await authManager.logout();
      expect(api.logout).toHaveBeenCalled();
      expect(events).toEqual(['AuthLogout', 'navigate:/oauth-logout']);
      expect(authManager.authenticated).toBe(false);
    } finally {
      navigation.removeEventListener('navigate', onNavigate);
      off();
    }
  });
});
