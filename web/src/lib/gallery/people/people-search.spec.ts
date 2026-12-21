import { timeBeforeShowLoadingSpinner } from '#lib/constants.ts';
import { sdkMock } from '#lib/gallery/__mocks__/sdk.mock.ts';
import { peopleSearchDebounceMs } from '#lib/gallery/people/people-search-request.ts';
import { createPeopleSearch } from '#lib/gallery/people/people-search.ts';
import type { PersonResponseDto } from '@immich/sdk';

const person = (name: string): PersonResponseDto =>
  ({ id: name, name, isHidden: false, birthDate: null, thumbnailPath: '' }) as PersonResponseDto;
const rowan = person('Rowan Hale');
const batch = (count: number) => Array.from({ length: count }, (_, index) => person(`Rachel ${index}`));
const callbacks = () => ({ onResults: vi.fn(), onLoading: vi.fn(), onError: vi.fn() });
const deferred = () => {
  let resolve!: (people: PersonResponseDto[]) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<PersonResponseDto[]>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

beforeEach(() => {
  vi.useFakeTimers();
  sdkMock.searchPerson.mockReset();
});
afterEach(() => vi.useRealTimers());

describe('people search', () => {
  it.each([
    { withSharedSpaces: true, count: 50 },
    { withSharedSpaces: false, count: 100 },
  ])('fetches a narrower query after a full $count-result batch', async ({ withSharedSpaces, count }) => {
    const events = callbacks();
    const search = createPeopleSearch(events);
    sdkMock.searchPerson.mockResolvedValueOnce(batch(count)).mockResolvedValueOnce([rowan]);

    const first = search.search('R', { withSharedSpaces, numberPeopleToSearch: 5 });
    await vi.advanceTimersByTimeAsync(peopleSearchDebounceMs);
    await first;
    const second = search.search('Rowan', { withSharedSpaces, numberPeopleToSearch: 5 });
    await vi.advanceTimersByTimeAsync(peopleSearchDebounceMs);
    await second;

    expect(sdkMock.searchPerson).toHaveBeenCalledTimes(2);
    expect(sdkMock.searchPerson).toHaveBeenLastCalledWith(
      { name: 'Rowan', ...(withSharedSpaces && { withSharedSpaces }) },
      { signal: expect.any(AbortSignal) },
    );
    expect(events.onResults).toHaveBeenLastCalledWith([rowan]);
  });

  it('reuses a complete batch when narrowing, and still refreshes on a forced search', async () => {
    const events = callbacks();
    const search = createPeopleSearch(events);
    sdkMock.searchPerson.mockResolvedValue([person('Robin'), rowan]);

    const first = search.search('Ro', { withSharedSpaces: true });
    await vi.advanceTimersByTimeAsync(peopleSearchDebounceMs);
    await first;
    await search.search('Rowan', { withSharedSpaces: true });
    expect(sdkMock.searchPerson).toHaveBeenCalledTimes(1);
    expect(events.onResults).toHaveBeenLastCalledWith([rowan]);

    await search.search('Rowan', { withSharedSpaces: true, force: true });
    expect(sdkMock.searchPerson).toHaveBeenCalledTimes(2);
  });

  it('fetches again when the search scope changes', async () => {
    const search = createPeopleSearch(callbacks());
    sdkMock.searchPerson.mockResolvedValue([rowan]);
    const first = search.search('Ro');
    await vi.advanceTimersByTimeAsync(peopleSearchDebounceMs);
    await first;
    const second = search.search('Rowan', { withSharedSpaces: true });
    await vi.advanceTimersByTimeAsync(peopleSearchDebounceMs);
    await second;
    expect(sdkMock.searchPerson).toHaveBeenCalledTimes(2);
  });

  it('ignores an old response that arrives after the current result', async () => {
    const events = callbacks();
    const search = createPeopleSearch(events);
    const old = deferred();
    sdkMock.searchPerson.mockReturnValueOnce(old.promise).mockResolvedValueOnce([rowan]);
    const pending = search.search('R', { withSharedSpaces: true });
    await vi.advanceTimersByTimeAsync(peopleSearchDebounceMs);
    const signal = sdkMock.searchPerson.mock.calls[0][1]?.signal;
    const next = search.search('Rowan', { withSharedSpaces: true });
    await vi.advanceTimersByTimeAsync(peopleSearchDebounceMs);
    await next;
    expect(signal?.aborted).toBe(true);
    old.resolve(batch(50));
    await pending;

    expect(events.onResults).toHaveBeenCalledTimes(1);
    expect(events.onResults).toHaveBeenLastCalledWith([rowan]);
  });

  it('keeps the current loading state and cancellation when an old request finishes', async () => {
    const events = callbacks();
    const search = createPeopleSearch(events);
    const old = deferred();
    const current = deferred();
    sdkMock.searchPerson.mockReturnValueOnce(old.promise).mockReturnValueOnce(current.promise);
    const first = search.search('R');
    await vi.advanceTimersByTimeAsync(peopleSearchDebounceMs);
    const second = search.search('Rowan');
    await vi.advanceTimersByTimeAsync(peopleSearchDebounceMs);
    old.reject(new DOMException('Aborted', 'AbortError'));
    await first;
    await vi.advanceTimersByTimeAsync(timeBeforeShowLoadingSpinner);
    expect(events.onLoading).toHaveBeenLastCalledWith(true);
    expect(events.onError).not.toHaveBeenCalled();

    search.cancel();
    expect(sdkMock.searchPerson.mock.calls[1][1]?.signal?.aborted).toBe(true);
    expect(events.onLoading).toHaveBeenLastCalledWith(false);
    current.resolve([rowan]);
    await second;
    expect(events.onResults).not.toHaveBeenCalled();
  });

  it('cancels a pending request when returning to a cached prefix', async () => {
    const events = callbacks();
    const search = createPeopleSearch(events);
    const old = deferred();
    sdkMock.searchPerson.mockResolvedValueOnce([rowan]).mockReturnValueOnce(old.promise);
    const first = search.search('Ro');
    await vi.advanceTimersByTimeAsync(peopleSearchDebounceMs);
    await first;
    const pending = search.search('Alice');
    await vi.advanceTimersByTimeAsync(peopleSearchDebounceMs);
    await search.search('Rowan');
    old.resolve([person('Alice')]);
    await pending;
    expect(events.onResults).toHaveBeenLastCalledWith([rowan]);
  });

  it('clears results and cache on reset and ignores a pending response', async () => {
    const events = callbacks();
    const search = createPeopleSearch(events);
    const pending = deferred();
    sdkMock.searchPerson
      .mockResolvedValueOnce([rowan])
      .mockReturnValueOnce(pending.promise)
      .mockResolvedValueOnce([rowan]);
    const first = search.search('Ro');
    await vi.advanceTimersByTimeAsync(peopleSearchDebounceMs);
    await first;
    const work = search.search('Alice');
    await vi.advanceTimersByTimeAsync(peopleSearchDebounceMs);
    search.reset();
    pending.resolve([person('Alice')]);
    await work;
    expect(events.onResults).toHaveBeenLastCalledWith([]);
    const third = search.search('Rowan');
    await vi.advanceTimersByTimeAsync(peopleSearchDebounceMs);
    await third;
    expect(sdkMock.searchPerson).toHaveBeenCalledTimes(3);
    expect(events.onResults).toHaveBeenLastCalledWith([rowan]);
  });

  it('reports a current failure and clears the loading state', async () => {
    const events = callbacks();
    const error = new Error('Offline');
    sdkMock.searchPerson.mockRejectedValue(error);
    const work = createPeopleSearch(events).search('Rowan');
    await vi.advanceTimersByTimeAsync(peopleSearchDebounceMs);
    await work;
    expect(events.onError).toHaveBeenCalledWith(error);
    expect(events.onLoading).toHaveBeenLastCalledWith(false);
  });
});
