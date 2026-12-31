import { authManager } from '#lib/managers/auth-manager.svelte.ts';

/**
Holds the last route data value satisfying `isValid` across SvelteKit 3 route teardowns.
During navigation away from a route, SvelteKit can briefly pass the incoming route's `data`
or empty `params` to the outgoing component before unmounting it; returning the last valid
snapshot keeps `$derived` and `$effect` blocks from throwing mid-teardown.
*/
export function keepRouteData<T>(
  read: () => T,
  isValid: (value: T) => boolean = (value) => value !== undefined && value !== null,
) {
  let kept: T | undefined;
  const current = $derived.by(() => {
    const next = read();
    if (next !== undefined && next !== null && isValid(next)) {
      kept = next;
    }
    return kept ?? next;
  });

  return {
    get current() {
      return current;
    },
  };
}

/**
Returns the signed-in user, or `undefined` while signed out or tearing down on logout,
without throwing `AuthManager.user is undefined`.
*/
export function authUser() {
  if ('authenticated' in authManager && !authManager.authenticated) {
    return undefined;
  }
  try {
    return authManager.user;
  } catch {
    return undefined;
  }
}

/**
Returns the signed-in user's preferences, or `undefined` while signed out or tearing down on logout,
without throwing `AuthManager.preferences is undefined`.
*/
export function authPreferences() {
  if ('authenticated' in authManager && !authManager.authenticated) {
    return undefined;
  }
  try {
    return authManager.preferences;
  } catch {
    return undefined;
  }
}
