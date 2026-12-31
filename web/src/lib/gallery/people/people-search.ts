import { maximumLengthSearchPeople, timeBeforeShowLoadingSpinner } from '#lib/constants.ts';
import { isPeopleSearchComplete, searchPersonAfterPause } from '#lib/gallery/people/people-search-request.ts';
import { searchNameLocal } from '#lib/utils/person.ts';
import type { PersonResponseDto } from '@immich/sdk';

type SearchOptions = {
  force?: boolean;
  withSharedSpaces?: boolean;
  numberPeopleToSearch?: number;
};

type SearchCallbacks = {
  onResults: (people: PersonResponseDto[]) => void;
  onLoading: (loading: boolean) => void;
  onError: (error: unknown) => void;
};

export const createPeopleSearch = ({ onResults, onLoading, onError }: SearchCallbacks) => {
  let cached: { name: string; withSharedSpaces: boolean; people: PersonResponseDto[] } | undefined;
  let activeRequest: AbortController | undefined;
  let loadingTimeout: ReturnType<typeof setTimeout> | undefined;

  const cancel = () => {
    activeRequest?.abort();
    activeRequest = undefined;
    clearTimeout(loadingTimeout);
    loadingTimeout = undefined;
    onLoading(false);
  };

  const reset = () => {
    cancel();
    cached = undefined;
    onResults([]);
  };

  const search = async (
    name: string,
    { force = false, withSharedSpaces = false, numberPeopleToSearch = maximumLengthSearchPeople }: SearchOptions = {},
  ) => {
    // Cancel even when the next search can use the cache, or an older request can replace that result.
    cancel();
    if (!name) {
      reset();
      return;
    }

    if (
      !force &&
      cached?.withSharedSpaces === withSharedSpaces &&
      cached.people.length > 0 &&
      isPeopleSearchComplete(cached.people.length, withSharedSpaces) &&
      name.startsWith(cached.name)
    ) {
      onResults(searchNameLocal(name, cached.people, numberPeopleToSearch));
      return;
    }

    const request = new AbortController();
    activeRequest = request;
    loadingTimeout = setTimeout(() => onLoading(true), timeBeforeShowLoadingSpinner);
    const aborted = new Promise<undefined>((resolve) => {
      request.signal.addEventListener('abort', () => resolve(undefined), { once: true });
    });
    try {
      const people = await Promise.race([
        searchPersonAfterPause({ name, withSharedSpaces }, { signal: request.signal, immediate: force }),
        aborted,
      ]);
      if (activeRequest !== request || people === undefined) {
        return;
      }
      cached = { name, withSharedSpaces, people };
      onResults(searchNameLocal(name, people, numberPeopleToSearch));
    } catch (error) {
      if (activeRequest === request) {
        onError(error);
      }
    } finally {
      if (activeRequest === request) {
        clearTimeout(loadingTimeout);
        loadingTimeout = undefined;
        activeRequest = undefined;
        onLoading(false);
      }
    }
  };

  return { search, reset, cancel };
};
