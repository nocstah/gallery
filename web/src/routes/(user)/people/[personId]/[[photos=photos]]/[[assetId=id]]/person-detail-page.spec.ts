import TestWrapper from '#lib/components/TestWrapper.svelte';
import { sdkMock } from '#lib/gallery/__mocks__/sdk.mock.ts';
import { spacesQueryKey } from '#lib/gallery/spaces/space.query.ts';
import { authManager } from '#lib/managers/auth-manager.svelte.ts';
import { queryClient } from '#lib/queries/client.ts';
import { isSuggestionSnoozed, snoozeSuggestions } from '#lib/utils/face-suggestion-snooze.ts';
import { preferencesFactory } from '#test/kioku/factories/preferences-factory.ts';
import { sharedSpaceFactory } from '#test/kioku/factories/shared-space-factory.ts';
import { userAdminFactory } from '#test/kioku/factories/user-factory.ts';
import {
  SharedSpaceRole,
  Type,
  type PersonFaceSuggestionPageResponseDto,
  type PersonResponseDto,
  type PersonStatisticsResponseDto,
  type SharedSpaceMemberResponseDto,
  type SharedSpaceResponseDto,
} from '@immich/sdk';
import { modalManager, toastManager } from '@immich/ui';
import '@testing-library/jest-dom';
import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import type { Component } from 'svelte';
import PersonDetailPage from './+page.svelte';

const {
  afterNavigateMock,
  featureFlagsMock,
  formatMessage,
  gotoMock,
  refreshAllMock,
  mockAssetMultiSelectManager,
  mockPage,
} = vi.hoisted(() => {
  const formatCount = (count: unknown, singular: string, plural: string) => {
    const value = Number(count);
    return `${value.toLocaleString('en-US')} ${value === 1 ? singular : plural}`;
  };

  const formatMessage = (key: string, options?: { values?: Record<string, unknown> }) => {
    if (key === 'assets_count') {
      return formatCount(options?.values?.count, 'asset', 'assets');
    }

    if (key === 'faces_count') {
      return formatCount(options?.values?.count, 'face', 'faces');
    }

    if (key === 'cmdk_preview_photo_count') {
      return formatCount(options?.values?.count, 'photo', 'photos');
    }

    if (key === 'person_birthdate') {
      return `Born on ${String(options?.values?.date)}`;
    }

    return key;
  };

  return {
    afterNavigateMock: vi.fn(),
    featureFlagsMock: { value: { peopleStatistics: true } },
    formatMessage,
    gotoMock: vi.fn(),
    refreshAllMock: vi.fn(),
    mockAssetMultiSelectManager: {
      selectionActive: false,
      assets: [],
      clear: vi.fn(),
      isAllUserOwned: true,
      isAllFavorite: false,
      isAllArchived: false,
    },
    mockPage: {
      url: new URL('https://gallery.test/people/person-1'),
      route: { id: '/(user)/people/[personId]/[[photos=photos]]/[[assetId=id]]' },
      params: { personId: 'person-1' },
    },
  };
});

vi.mock('#lib/managers/feature-flags-manager.svelte.ts', () => ({
  featureFlagsManager: featureFlagsMock,
}));

// the global fake's other exports stay (a factory mock throws on a name it does not return)
vi.mock('$app/navigation', async () => ({
  ...(await import('#test/unit/mocks/app-navigation.ts')),
  afterNavigate: afterNavigateMock,
  goto: gotoMock,
  refreshAll: refreshAllMock,
}));

// the page reads `page` from $app/state, and its scroll memory clearer `navigating`
vi.mock('$app/state', () => ({ page: mockPage, navigating: { to: null } }));

vi.mock('svelte-i18n', () => ({
  t: {
    subscribe: (run: (formatter: typeof formatMessage) => void) => {
      run(formatMessage);
      return () => {};
    },
  },
  // the person actions ask getFormatter for their toasts
  locale: {
    subscribe: (run: (value: string) => void) => {
      run('en');
      return () => {};
    },
  },
  waitLocale: () => Promise.resolve(),
}));

vi.mock('#lib/managers/asset-multi-select-manager.svelte.ts', () => ({
  assetMultiSelectManager: mockAssetMultiSelectManager,
}));

vi.mock('@immich/ui', async (importOriginal) => {
  const original = await importOriginal<typeof import('@immich/ui')>();
  const { default: MockContextMenuButton } = await import('#lib/gallery/__mocks__/action-context-menu.stub.svelte');
  return {
    ...original,
    ContextMenuButton: MockContextMenuButton,
    modalManager: { show: vi.fn(), showDialog: vi.fn() },
    toastManager: { primary: vi.fn(), success: vi.fn(), warning: vi.fn(), danger: vi.fn() },
  };
});

// Local Omarchy layer: the page lives in the shell; the stand-in renders the bar's leading and buttons snippets inline
// and carries the description, so they can be read and clicked
vi.mock('#lib/components/layouts/UserPageLayout.svelte', async () => {
  const { default: MockComponent } = await import('#lib/components/spaces/mock-user-page-layout.test-wrapper.svelte');
  return { default: MockComponent };
});

vi.mock('#lib/components/OnEvents.svelte', async () => {
  const { default: MockComponent } = await import('#lib/gallery/__mocks__/noop-component.svelte');
  return { default: MockComponent };
});

vi.mock('#lib/components/timeline/Timeline.svelte', async () => {
  const { default: MockComponent } =
    await import('./../../../../spaces/[spaceId]/people/[personId]/[[photos=photos]]/[[assetId=id]]/mock-space-person-timeline.test-wrapper.svelte');
  return { default: MockComponent };
});

vi.mock('#lib/components/assets/thumbnail/ImageThumbnail.svelte', async () => {
  const { default: MockComponent } = await import('#lib/gallery/__mocks__/image-thumbnail.stub.svelte');
  return { default: MockComponent };
});

vi.mock('#lib/components/people/people-merge-selector.svelte', async () => {
  const { default: MockComponent } = await import('#lib/gallery/__mocks__/people-merge-selector.stub.svelte');
  return { default: MockComponent };
});

vi.mock('#lib/modals/RepresentativeFacePickerModal.svelte', async () => {
  const { default: MockComponent } = await import('#lib/gallery/__mocks__/noop-component.svelte');
  return { default: MockComponent };
});

vi.mock('#lib/gallery/people/PersonSuggestionReviewModal.svelte', async () => {
  const { default: MockComponent } = await import('#lib/gallery/__mocks__/noop-component.svelte');
  return { default: MockComponent };
});

function makePerson(overrides: Partial<PersonResponseDto> = {}): PersonResponseDto {
  return {
    otherPeople: [],
    sharedBy: [],
    sharedWith: [],
    id: 'person-1',
    name: 'Alice',
    birthDate: null,
    thumbnailPath: '/thumb.jpg',
    isHidden: false,
    isFavorite: false,
    color: undefined,
    updatedAt: '2026-01-02T00:00:00.000Z',
    type: 'person',
    species: null,
    ...overrides,
  };
}

// The viewer's own row: the role is all that changes between spaces.
function makeMember(role: SharedSpaceRole): SharedSpaceMemberResponseDto {
  const userId = 'current-user-id';
  return {
    userId,
    role,
    email: `${userId}@test.dev`,
    name: userId,
    joinedAt: '2026-01-01T00:00:00.000Z',
    sharePersonMetadata: true,
    showInTimeline: true,
  };
}

// The viewer's role in each space comes from the spaces list (getAllSpaces embeds members).
function mockSpaceRoles(roles: Record<string, SharedSpaceRole>) {
  sdkMock.getAllSpaces.mockResolvedValue(
    Object.entries(roles).map(([id, role]) => sharedSpaceFactory.build({ id, members: [makeMember(role)] })),
  );
}

function makeSuggestion(overrides: Partial<PersonFaceSuggestionPageResponseDto['items'][number]> = {}) {
  return {
    assetFaceId: 'face-1',
    assetId: 'asset-1',
    distance: 0.6,
    imageWidth: 100,
    imageHeight: 100,
    boundingBoxX1: 10,
    boundingBoxX2: 40,
    boundingBoxY1: 10,
    boundingBoxY2: 40,
    ...overrides,
  };
}

// vi.resetAllMocks() also empties the setup's matchMedia stand-in, which the page's MediaQuery reads: put it back, as a
// wide screen unless a test asks for a phone
function stubMatchMedia(matches = false) {
  vi.mocked(matchMedia).mockImplementation(
    (query: string) =>
      ({
        matches,
        media: query,
        onchange: null,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      }) as unknown as MediaQueryList,
  );
}

function renderPage({
  person = makePerson(),
  statistics = { assets: 5, faces: 6 },
}: {
  person?: PersonResponseDto;
  statistics?: PersonStatisticsResponseDto;
} = {}) {
  authManager.setUser(userAdminFactory.build({ id: 'current-user-id' }));
  authManager.setPreferences(preferencesFactory.build());

  const props = {
    data: {
      person,
      statistics,
      meta: { title: person.name || 'Person' },
    },
  };

  return render(TestWrapper as Component<{ component: typeof PersonDetailPage; componentProps: typeof props }>, {
    component: PersonDetailPage,
    componentProps: props,
  });
}

describe('Person detail page', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    stubMatchMedia();
    queryClient.removeQueries({ queryKey: spacesQueryKey });
    gotoMock.mockResolvedValue(undefined);
    refreshAllMock.mockResolvedValue(undefined);
    mockAssetMultiSelectManager.selectionActive = false;
    mockAssetMultiSelectManager.assets = [];
    sdkMock.getPerson.mockResolvedValue(makePerson());
    sdkMock.getPersonFaceSuggestions.mockResolvedValue({ total: 0, items: [] });
    featureFlagsMock.value.peopleStatistics = true;
  });

  it('asks for the photos as the person page, which lists those hidden from the timeline too', () => {
    renderPage();

    const options = JSON.parse(screen.getByTestId('timeline-options').textContent ?? '{}');
    expect(options).toMatchObject({ personIds: ['person-1'], isPersonPage: true });
  });

  it('uses same-person repair when merging a personal person with a space-primary candidate', async () => {
    renderPage();

    await userEvent.click(screen.getByText('merge_people'));
    await userEvent.click(screen.getByTestId('merge-space-candidate'));

    expect(sdkMock.mergeScopedPeople).toHaveBeenCalledWith({
      mergeScopedPeopleDto: {
        target: { type: 'person', id: 'person-1' },
        sources: [{ type: 'space-person', id: 'space-person-candidate', spaceId: 'space-2' }],
      },
    });
    expect(sdkMock.mergePersonLegacy).not.toHaveBeenCalled();
  });

  it('shows the descriptive message and does not merge a classic merge blocked across owners', async () => {
    vi.mocked(sdkMock.isHttpError).mockImplementation((error) => !!(error as { __http?: boolean })?.__http);
    sdkMock.mergePersonLegacy.mockRejectedValueOnce({
      __http: true,
      status: 403,
      data: { code: 'cross_owner_merge_blocked', message: 'An administrator can enable it.' },
      message: 'raw',
    });

    renderPage();

    await userEvent.click(screen.getByText('merge_people'));
    await userEvent.click(screen.getByTestId('merge-personal-candidate'));

    await waitFor(() => expect(toastManager.danger).toHaveBeenCalled());
    expect(sdkMock.mergePersonLegacy).toHaveBeenCalledTimes(1);
    expect(modalManager.showDialog).not.toHaveBeenCalled();
  });

  it('re-runs a classic merge with the cross-owner acknowledgement once the user confirms', async () => {
    vi.mocked(sdkMock.isHttpError).mockImplementation((error) => !!(error as { __http?: boolean })?.__http);
    sdkMock.mergePersonLegacy
      .mockRejectedValueOnce({
        __http: true,
        status: 409,
        data: { code: 'cross_owner_merge_confirmation_required', impactedOwnerCount: 1 },
        message: 'raw',
      })
      .mockResolvedValueOnce([{ id: 'person-candidate', success: true }]);
    vi.mocked(modalManager.showDialog as (...args: unknown[]) => Promise<boolean>).mockResolvedValue(true);

    renderPage();

    await userEvent.click(screen.getByText('merge_people'));
    await userEvent.click(screen.getByTestId('merge-personal-candidate'));

    await waitFor(() => expect(sdkMock.mergePersonLegacy).toHaveBeenCalledTimes(2));
    expect(sdkMock.mergePersonLegacy).toHaveBeenNthCalledWith(1, {
      id: 'person-1',
      mergePersonDto: { ids: ['person-candidate'] },
    });
    expect(sdkMock.mergePersonLegacy).toHaveBeenNthCalledWith(2, {
      id: 'person-1',
      mergePersonDto: { ids: ['person-candidate'], confirmCrossOwner: true },
    });
  });

  // Local Omarchy layer: the person's name, which comes through the bar's leading, is the page's one h1; their face
  // stands beside it, outside the heading
  it("names the person as the page's one h1", () => {
    renderPage({ person: makePerson({ name: 'Alice' }) });

    const heading = screen.getByRole('heading', { level: 1 });
    expect(heading).toHaveAccessibleName('Alice');
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
  });

  it('puts the photo and face counts in the bar, worded as photos', () => {
    renderPage({
      person: makePerson({ name: 'Alice' }),
      statistics: { assets: 7, faces: 10 },
    });

    const layout = screen.getByTestId('user-page-layout');
    expect(layout).toHaveAttribute('data-description', '7 photos · 10 faces');
    expect(layout.dataset.description).not.toMatch(/asset/);
  });

  it('leaves the face count out of the bar when the peopleStatistics feature flag is disabled', () => {
    featureFlagsMock.value.peopleStatistics = false;
    renderPage({
      person: makePerson({ name: 'Alice' }),
      statistics: { assets: 7, faces: 10 },
    });

    expect(screen.getByTestId('user-page-layout')).toHaveAttribute('data-description', '7 photos');
  });

  it('adds the birthday to the bar when it is known', () => {
    featureFlagsMock.value.peopleStatistics = false;
    renderPage({
      person: makePerson({ name: 'Alice', birthDate: '1990-03-04' }),
      statistics: { assets: 1, faces: 1 },
    });

    expect(screen.getByTestId('user-page-layout')).toHaveAttribute('data-description', '1 photo · Born on Mar 4, 1990');
  });

  it('keeps the page person as the repair target when a space candidate is promoted by auto-swap', async () => {
    renderPage({ person: makePerson({ name: '' }) });

    await userEvent.click(screen.getByText('merge_people'));
    await userEvent.click(screen.getByTestId('merge-swapped-space-candidate'));

    expect(sdkMock.mergeScopedPeople).toHaveBeenCalledWith({
      mergeScopedPeopleDto: {
        target: { type: 'person', id: 'person-1' },
        sources: [{ type: 'space-person', id: 'space-person-candidate', spaceId: 'space-2' }],
      },
    });
    expect(sdkMock.getPerson).toHaveBeenCalledWith({ id: 'person-1' });
  });

  it('routes swapped space candidates to their space-person detail page', async () => {
    renderPage();

    await userEvent.click(screen.getByText('merge_people'));
    await userEvent.click(screen.getByTestId('swap-space-candidate'));

    expect(gotoMock).toHaveBeenCalledWith(
      '/spaces/space-2/people/space-person-candidate?previousRoute=%2Fpeople&action=merge',
    );
  });

  // #1366: the rename waits for the merge lookup, and a failed lookup still saves the name.
  it('waits for the merge lookup to return before saving the new name', async () => {
    let finishLookup!: (people: PersonResponseDto[]) => void;
    sdkMock.searchPerson.mockReturnValue(new Promise((resolve) => (finishLookup = resolve)));
    sdkMock.updatePerson.mockResolvedValue(makePerson({ name: 'Bob' }));

    renderPage();
    await userEvent.click(screen.getByTitle('edit_name'));
    const input = screen.getByPlaceholderText('add_a_name');
    await userEvent.clear(input);
    await userEvent.type(input, 'Bob{Enter}');

    expect(sdkMock.updatePerson).not.toHaveBeenCalled();

    finishLookup([]);
    await waitFor(() =>
      expect(sdkMock.updatePerson).toHaveBeenCalledWith({ id: 'person-1', personUpdateDto: { name: 'Bob' } }),
    );
  });

  it('saves the new name when the merge lookup fails', async () => {
    sdkMock.searchPerson.mockRejectedValue(new Error('timeout'));
    sdkMock.updatePerson.mockResolvedValue(makePerson({ name: 'Bob' }));
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});

    renderPage();
    await userEvent.click(screen.getByTitle('edit_name'));
    const input = screen.getByPlaceholderText('add_a_name');
    await userEvent.clear(input);
    await userEvent.type(input, 'Bob{Enter}');

    await waitFor(() =>
      expect(sdkMock.updatePerson).toHaveBeenCalledWith({ id: 'person-1', personUpdateDto: { name: 'Bob' } }),
    );
    expect(log).toHaveBeenCalled();
    log.mockRestore();
  });

  it('searches merge candidates with shared spaces enabled', async () => {
    renderPage();

    await userEvent.click(screen.getByText('merge_people'));
    await userEvent.click(screen.getByTestId('search-merge-candidates'));

    expect(sdkMock.searchPerson).toHaveBeenCalledWith({ name: 'Alice', withHidden: true, withSharedSpaces: true });
  });

  it('loads the global person timeline with shared-space assets included', () => {
    renderPage();

    const options = JSON.parse(screen.getByTestId('timeline-stub').dataset.options ?? '{}');
    expect(options).toEqual(
      expect.objectContaining({
        personIds: ['person-1'],
        visibility: 'timeline',
        withSharedSpaces: true,
      }),
    );
  });

  // Local Omarchy layer: the person's timeline ends where it begins, as Photos does (TimelineBeginning)
  it("ends the person's timeline where it begins", () => {
    renderPage();

    expect(screen.getByTestId('space-person-timeline')).toHaveAttribute('data-beginning', 'true');
  });

  it('uses the scoped person token for identity-wide shared-space timelines', () => {
    renderPage({
      person: makePerson({
        id: 'space-person-1',
        filterId: 'space-person:space-person-1',
        primaryProfile: { type: Type.SpacePerson, id: 'space-person-1', spaceId: 'space-1' },
      }),
    });

    const options = JSON.parse(screen.getByTestId('timeline-stub').dataset.options ?? '{}');
    expect(options).toEqual(
      expect.objectContaining({
        personIds: ['space-person:space-person-1'],
        visibility: 'timeline',
        withSharedSpaces: true,
      }),
    );
  });

  it('renders person timeline grouping controls and passes mobile grouping props', async () => {
    renderPage();

    expect(await screen.findByTestId('timeline-desktop-grouping-control')).toBeInTheDocument();
    expect(screen.getByTestId('timeline-grouping-day')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('timeline-mobile-grouping-props')).toHaveTextContent(
      JSON.stringify({ grouping: 'day', hasHandler: true }),
    );
  });

  it('shows the add-all-to-collection button when the surface has results', async () => {
    renderPage({ statistics: { assets: 3, faces: 6 } });

    expect(await screen.findByTestId('add-all-to-collection')).toBeInTheDocument();
  });

  it('hides the add-all-to-collection button when empty', async () => {
    renderPage({ statistics: { assets: 0, faces: 6 } });

    await screen.findByTestId('timeline-stub');
    expect(screen.queryByTestId('add-all-to-collection')).not.toBeInTheDocument();
  });

  it('keeps the grouping control outside the scrolling timeline so it stays visible while scrolling', async () => {
    renderPage();

    const personPage = screen.getByTestId('person-page');
    const timeline = screen.getByTestId('space-person-timeline');
    const details = await screen.findByTestId('person-details');
    const control = await screen.findByTestId('timeline-desktop-grouping-control');

    // Regression guard for Hagen's report: the switcher must not scroll away with the photo
    // grid, so it must live outside the timeline scroll container and the person's details
    // (both of which scroll) — pinned in the sticky page chrome instead, exactly like Tags.
    expect(timeline).not.toContainElement(control);
    expect(details).not.toContainElement(control);
    expect(personPage).toContainElement(control);
  });

  it('changes person timeline grouping while preserving person scope without temporal chips', async () => {
    renderPage();

    await fireEvent.click(await screen.findByTestId('timeline-grouping-year'));

    await waitFor(() => {
      expect(screen.getByTestId('timeline-options')).toHaveTextContent('"grouping":"year"');
    });
    expect(screen.getByTestId('timeline-options')).toHaveTextContent('"personIds":["person-1"]');
    expect(screen.getByTestId('timeline-options')).toHaveTextContent('"withSharedSpaces":true');
    expect(screen.queryByTestId('active-filters-bar')).not.toBeInTheDocument();
    expect(screen.getByTestId('timeline-anchor')).toHaveTextContent('null');
  });

  it('activating person year and month buckets preserves person scope without temporal chips', async () => {
    renderPage();

    await fireEvent.click(await screen.findByTestId('activate-year-bucket'));
    await waitFor(() => {
      expect(screen.getByTestId('timeline-options')).toHaveTextContent('"grouping":"month"');
      expect(screen.getByTestId('timeline-options')).toHaveTextContent('"personIds":["person-1"]');
      expect(screen.getByTestId('timeline-options')).not.toHaveTextContent('"takenAfter"');
      expect(screen.getByTestId('timeline-options')).not.toHaveTextContent('"takenBefore"');
      expect(screen.queryByTestId('active-filters-bar')).not.toBeInTheDocument();
      expect(screen.getByTestId('timeline-anchor')).toHaveTextContent('{"year":2015}');
    });

    await fireEvent.click(screen.getByTestId('activate-month-bucket'));
    await waitFor(() => {
      expect(screen.getByTestId('timeline-options')).toHaveTextContent('"grouping":"day"');
      expect(screen.getByTestId('timeline-options')).toHaveTextContent('"personIds":["person-1"]');
      expect(screen.getByTestId('timeline-options')).not.toHaveTextContent('"takenAfter"');
      expect(screen.getByTestId('timeline-options')).not.toHaveTextContent('"takenBefore"');
      expect(screen.queryByTestId('active-filters-bar')).not.toBeInTheDocument();
      expect(screen.getByTestId('timeline-anchor')).toHaveTextContent('{"year":2015,"month":8}');
    });
  });

  it('person bucket activation keeps scope without rendering ActiveFiltersBar', async () => {
    renderPage();

    await fireEvent.click(await screen.findByTestId('activate-year-bucket'));

    await waitFor(() => {
      expect(screen.getByTestId('timeline-options')).toHaveTextContent('"grouping":"month"');
      expect(screen.getByTestId('timeline-options')).toHaveTextContent('"personIds":["person-1"]');
      expect(screen.getByTestId('timeline-options')).toHaveTextContent('"withSharedSpaces":true');
      expect(screen.queryByTestId('active-filters-bar')).not.toBeInTheDocument();
      expect(screen.getByTestId('timeline-anchor')).toHaveTextContent('{"year":2015}');
    });
  });

  it('selection mode hides timeline grouping controls on the person page', () => {
    mockAssetMultiSelectManager.selectionActive = true;

    renderPage();

    expect(screen.queryByTestId('timeline-desktop-grouping-control')).not.toBeInTheDocument();
  });

  it('ignores person bucket activation while selection mode is active', async () => {
    mockAssetMultiSelectManager.selectionActive = true;

    renderPage();
    await fireEvent.click(await screen.findByTestId('activate-year-bucket'));

    await waitFor(() => {
      expect(screen.getByTestId('timeline-options')).toHaveTextContent('"grouping":"day"');
      expect(screen.getByTestId('timeline-anchor')).toHaveTextContent('null');
    });
    expect(screen.queryByTestId('active-filters-bar')).not.toBeInTheDocument();
  });

  it('uses the shared-space thumbnail for a space-primary identity-wide person page', () => {
    renderPage({
      person: makePerson({
        id: 'space-person-1',
        filterId: 'space-person:space-person-1',
        primaryProfile: { type: Type.SpacePerson, id: 'space-person-1', spaceId: 'space-1' },
      }),
    });

    expect(screen.getByRole('img', { name: 'Alice' }).getAttribute('src')).toContain(
      '/shared-spaces/space-1/people/space-person-1/thumbnail?updatedAt=2026-01-02T00%3A00%3A00.000Z',
    );
  });

  it('hides space-person write actions when the current user is a space viewer', async () => {
    mockSpaceRoles({ 'viewer-space-detail': SharedSpaceRole.Viewer });
    renderPage({
      person: makePerson({
        id: 'space-person-1',
        primaryProfile: { type: Type.SpacePerson, id: 'space-person-1', spaceId: 'viewer-space-detail' },
      }),
    });

    await waitFor(() => expect(queryClient.getQueryData(spacesQueryKey)).toBeDefined());
    await waitFor(() => expect(screen.queryByText('set_date_of_birth')).not.toBeInTheDocument());
    expect(screen.queryByText('hide_person')).not.toBeInTheDocument();
    expect(screen.queryByText('select_representative_face')).not.toBeInTheDocument();
  });

  it('does not invite a space viewer to name a person they cannot edit', async () => {
    mockSpaceRoles({ 'viewer-space-detail': SharedSpaceRole.Viewer });
    renderPage({
      person: makePerson({
        name: '',
        primaryProfile: { type: Type.SpacePerson, id: 'space-person-1', spaceId: 'viewer-space-detail' },
      }),
    });

    await waitFor(() => expect(queryClient.getQueryData(spacesQueryKey)).toBeDefined());
    expect(screen.queryByText('add_a_name')).not.toBeInTheDocument();
    expect(screen.getByText('unknown')).toBeInTheDocument();
  });

  it('hides the merge option for a space-primary person the actor cannot edit', async () => {
    mockSpaceRoles({ 'viewer-space-detail-merge-gate': SharedSpaceRole.Viewer });
    renderPage({
      person: makePerson({
        id: 'space-person-1',
        primaryProfile: { type: Type.SpacePerson, id: 'space-person-1', spaceId: 'viewer-space-detail-merge-gate' },
      }),
    });

    await waitFor(() => expect(queryClient.getQueryData(spacesQueryKey)).toBeDefined());
    expect(screen.queryByText('merge_people')).not.toBeInTheDocument();
  });

  it('offers space-person write actions until the spaces list resolves, then hides them from a viewer', async () => {
    let resolveSpaces!: (spaces: SharedSpaceResponseDto[]) => void;
    sdkMock.getAllSpaces.mockReturnValue(new Promise((resolve) => (resolveSpaces = resolve)));
    renderPage({
      person: makePerson({
        id: 'space-person-1',
        primaryProfile: { type: Type.SpacePerson, id: 'space-person-1', spaceId: 'loading-space-detail' },
      }),
    });

    await waitFor(() => expect(sdkMock.getAllSpaces).toHaveBeenCalledOnce());
    expect(await screen.findByText('set_date_of_birth')).toBeInTheDocument();

    resolveSpaces([
      sharedSpaceFactory.build({
        id: 'loading-space-detail',
        members: [makeMember(SharedSpaceRole.Viewer)],
      }),
    ]);

    await waitFor(() => expect(screen.queryByText('set_date_of_birth')).not.toBeInTheDocument());
    expect(sdkMock.getMembers).not.toHaveBeenCalled();
  });

  it('keeps space-person write actions for space editors', async () => {
    mockSpaceRoles({ 'editor-space-detail': SharedSpaceRole.Editor });
    renderPage({
      person: makePerson({
        id: 'space-person-1',
        primaryProfile: { type: Type.SpacePerson, id: 'space-person-1', spaceId: 'editor-space-detail' },
      }),
    });

    expect(await screen.findByText('set_date_of_birth')).toBeInTheDocument();
    expect(screen.getByText('hide_person')).toBeInTheDocument();
    expect(screen.getByText('select_representative_face')).toBeInTheDocument();
  });

  // #1098: a space editor naming a person from someone else's library owns none of the existing
  // people, so an owner-only search suggested nothing.
  it('suggests shared-space people while a space editor renames a space-primary person', async () => {
    mockSpaceRoles({ 'editor-space-rename': SharedSpaceRole.Editor });
    sdkMock.searchPerson.mockResolvedValue([
      makePerson({
        id: 'space-person-norgy',
        name: 'Norgy',
        primaryProfile: { type: Type.SpacePerson, id: 'space-person-norgy', spaceId: 'editor-space-rename' },
      }),
    ]);
    renderPage({
      person: makePerson({
        id: 'space-person-1',
        name: '',
        primaryProfile: { type: Type.SpacePerson, id: 'space-person-1', spaceId: 'editor-space-rename' },
      }),
    });

    await waitFor(() => expect(sdkMock.getAllSpaces).toHaveBeenCalled());
    await userEvent.click(screen.getByTitle('edit_name'));
    await userEvent.type(screen.getByPlaceholderText('add_a_name'), 'Norg');

    // The search waits for the typing pause (#1366), so it sends the whole typed name once.
    await vi.waitFor(() =>
      expect(sdkMock.searchPerson).toHaveBeenCalledWith(
        expect.objectContaining({ name: 'Norg', withSharedSpaces: true }),
        expect.anything(),
      ),
    );
    const suggestion = await screen.findByRole('menuitem', { name: 'Norgy' });
    expect(suggestion.querySelector('img')?.getAttribute('src')).toContain(
      '/shared-spaces/editor-space-rename/people/space-person-norgy/thumbnail',
    );
  });

  it('offers to merge into a shared-space person whose name the renamed person now matches', async () => {
    mockSpaceRoles({ 'editor-space-merge': SharedSpaceRole.Editor });
    const norgy = makePerson({
      id: 'space-person-norgy',
      name: 'Norgy',
      primaryProfile: { type: Type.SpacePerson, id: 'space-person-norgy', spaceId: 'editor-space-merge' },
    });
    sdkMock.searchPerson.mockResolvedValue([norgy]);
    vi.mocked(modalManager.show).mockResolvedValue(undefined as never);
    sdkMock.updateSpacePerson.mockResolvedValue({ id: 'space-person-1', name: 'Norgy' } as never);
    renderPage({
      person: makePerson({
        id: 'space-person-1',
        name: '',
        primaryProfile: { type: Type.SpacePerson, id: 'space-person-1', spaceId: 'editor-space-merge' },
      }),
    });

    await waitFor(() => expect(sdkMock.getAllSpaces).toHaveBeenCalled());
    await userEvent.click(screen.getByTitle('edit_name'));
    await userEvent.type(screen.getByPlaceholderText('add_a_name'), 'Norgy');
    await userEvent.keyboard('{Enter}');

    await waitFor(() =>
      expect(sdkMock.searchPerson).toHaveBeenCalledWith({ name: 'Norgy', withHidden: true, withSharedSpaces: true }),
    );
    await waitFor(() =>
      expect(modalManager.show).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ personToBeMergedInto: norgy }),
      ),
    );
  });

  it('opens the representative face picker from the person menu', async () => {
    renderPage();

    await userEvent.click(screen.getByText('select_representative_face'));

    expect(modalManager.show).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        title: 'select_representative_face',
        loadFaces: expect.any(Function),
        updateFace: expect.any(Function),
        canUpdate: true,
        getThumbnailUrl: expect.any(Function),
      }),
    );
  });

  it('uses exact-face SDK calls for personal representative selection', async () => {
    sdkMock.getPersonFaces.mockResolvedValue({ faces: [], hasNextPage: false });
    sdkMock.updateRepresentativeFace.mockResolvedValue(makePerson({ updatedAt: '2026-02-01T00:00:00.000Z' }));
    renderPage();

    await userEvent.click(screen.getByText('select_representative_face'));
    const props = vi.mocked(modalManager.show).mock.calls[0][1] as unknown as {
      loadFaces: (request: { page: number; size: number }) => Promise<unknown>;
      updateFace: (faceId: string) => Promise<unknown>;
    };

    await props.loadFaces({ page: 2, size: 50 });
    await props.updateFace('face-1');

    expect(sdkMock.getPersonFaces).toHaveBeenCalledWith({ id: 'person-1', page: 2, size: 50 });
    expect(sdkMock.updateRepresentativeFace).toHaveBeenCalledWith({
      id: 'person-1',
      representativeFaceUpdateDto: { assetFaceId: 'face-1' },
    });
  });

  it('does not enter timeline single-select mode for representative face picker', async () => {
    renderPage();

    await userEvent.click(screen.getByText('select_representative_face'));

    expect(modalManager.show).toHaveBeenCalled();
    expect(screen.getByTestId('timeline-stub')).not.toHaveAttribute('singleSelect');
    expect(screen.getByTestId('timeline-stub')).not.toHaveAttribute('isSelectionMode');
  });

  it('detaches the personal profile after confirmation', async () => {
    vi.mocked(modalManager.showDialog as (...args: unknown[]) => Promise<boolean>).mockResolvedValue(true);
    renderPage();

    await userEvent.click(screen.getByText('separate_from_grouped_person'));

    expect(sdkMock.detachScopedPerson).toHaveBeenCalledWith({
      detachScopedPersonDto: { profile: { type: 'person', id: 'person-1' } },
    });
    expect(refreshAllMock).toHaveBeenCalled();
  });
});

// Local Omarchy layer: the person page in the shell (2026-10-15): its back arrow, name, rename and buttons sit in the
// one bar
describe('the person in the bar', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    stubMatchMedia();
    queryClient.removeQueries({ queryKey: spacesQueryKey });
    gotoMock.mockResolvedValue(undefined);
    refreshAllMock.mockResolvedValue(undefined);
    mockAssetMultiSelectManager.selectionActive = false;
    mockAssetMultiSelectManager.assets = [];
    sdkMock.getPerson.mockResolvedValue(makePerson());
    sdkMock.getPersonFaceSuggestions.mockResolvedValue({ total: 0, items: [] });
    sdkMock.searchPerson.mockResolvedValue([]);
    featureFlagsMock.value.peopleStatistics = true;
  });

  it('goes up to People from the back arrow', async () => {
    renderPage();

    await userEvent.click(screen.getByRole('button', { name: 'back' }));

    expect(gotoMock).toHaveBeenCalledWith('/people');
  });

  it('shows the face and the name, and Add a name for someone unnamed', () => {
    const { unmount } = renderPage();
    expect(screen.getByRole('img', { name: 'Alice' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Alice' })).toBeInTheDocument();
    unmount();

    renderPage({ person: makePerson({ name: '' }) });
    expect(screen.getByRole('button', { name: 'add_a_name' })).toBeInTheDocument();
  });

  it('renames the person in place: Enter saves the new name', async () => {
    sdkMock.updatePerson.mockResolvedValue(makePerson({ name: 'Alicia' }));
    renderPage();

    await userEvent.click(screen.getByRole('button', { name: 'Alice' }));
    const field = screen.getByRole('textbox');
    expect(field).toHaveValue('Alice');
    await userEvent.clear(field);
    await userEvent.type(field, 'Alicia{Enter}');

    await waitFor(() =>
      expect(sdkMock.updatePerson).toHaveBeenCalledWith({ id: 'person-1', personUpdateDto: { name: 'Alicia' } }),
    );
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
  });

  it('keeps the old name when the field is left with Escape', async () => {
    renderPage();

    await userEvent.click(screen.getByRole('button', { name: 'Alice' }));
    await userEvent.type(screen.getByRole('textbox'), 'xyz{Escape}');

    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Alice' })).toBeInTheDocument();
    expect(sdkMock.updatePerson).not.toHaveBeenCalled();
    expect(gotoMock).not.toHaveBeenCalled();
  });

  it('keeps the old name on Escape from the list of matches too', async () => {
    // Chromium fires focusout when it removes the focused element (happy-dom does not). Closing the list removes the
    // focused match inside the portal's teardown, where Svelte reads state as it was, and that focusout once saved
    // the half-typed name (2026-10-15)
    const remove = Element.prototype.remove;
    const removing = vi.spyOn(Element.prototype, 'remove').mockImplementation(function (this: Element) {
      const active = document.activeElement;
      if (active && this.contains(active)) {
        active.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: null }));
      }
      remove.call(this);
    });
    try {
      sdkMock.searchPerson.mockResolvedValue([makePerson({ id: 'person-2', name: 'Bob' })]);
      renderPage();

      await userEvent.click(screen.getByRole('button', { name: 'Alice' }));
      const field = screen.getByRole('textbox');
      await userEvent.clear(field);
      await userEvent.type(field, 'Bo');
      await screen.findByRole('menuitem', { name: 'Bob' });
      await userEvent.keyboard('{ArrowDown}');
      expect(screen.getByRole('menuitem', { name: 'Bob' })).toHaveFocus();
      await userEvent.keyboard('{Escape}');

      expect(screen.queryByRole('menuitem')).not.toBeInTheDocument();
      expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
      expect(sdkMock.searchPerson).not.toHaveBeenCalledWith({ name: 'Bo', withHidden: true });
      expect(sdkMock.updatePerson).not.toHaveBeenCalled();
    } finally {
      removing.mockRestore();
    }
  });

  it('offers to merge with a person picked from the matches, without renaming', async () => {
    sdkMock.searchPerson.mockResolvedValue([makePerson({ id: 'person-2', name: 'Bob' })]);
    renderPage();

    await userEvent.click(screen.getByRole('button', { name: 'Alice' }));
    const field = screen.getByRole('textbox');
    await userEvent.clear(field);
    await userEvent.type(field, 'Bo');
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Bob' }));

    expect(modalManager.show).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        personToMerge: expect.objectContaining({ id: 'person-1' }),
        personToBeMergedInto: expect.objectContaining({ id: 'person-2' }),
      }),
    );
    expect(sdkMock.updatePerson).not.toHaveBeenCalled();
  });

  it('offers no rename to a space viewer', async () => {
    mockSpaceRoles({ 'viewer-space-rename': SharedSpaceRole.Viewer });
    renderPage({
      person: makePerson({
        id: 'space-person-1',
        primaryProfile: { type: Type.SpacePerson, id: 'space-person-1', spaceId: 'viewer-space-rename' },
      }),
    });

    await waitFor(() => expect(queryClient.getQueryData(spacesQueryKey)).toBeDefined());
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Alice' })).not.toBeInTheDocument());
    expect(screen.getByText('Alice')).toBeInTheDocument();
  });

  it('favourites the person from the heart, and keeps the rest in the menu', async () => {
    sdkMock.updatePerson.mockResolvedValue(makePerson({ isFavorite: true }));
    renderPage();

    expect(screen.getByRole('button', { name: 'merge_people' })).toBeInTheDocument();
    expect(screen.getByText('set_date_of_birth')).toBeInTheDocument();
    expect(screen.queryByText('to_favorite')).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'to_favorite', pressed: false }));

    await waitFor(() =>
      expect(sdkMock.updatePerson).toHaveBeenCalledWith({ id: 'person-1', personUpdateDto: { isFavorite: true } }),
    );
  });

  it('folds the heart into the menu on a phone, keeping Merge in the bar', () => {
    stubMatchMedia(true);
    renderPage();

    // the heart is the toggle (aria-pressed); the menu's Favorite is a plain item
    expect(screen.queryByRole('button', { name: 'to_favorite', pressed: false })).not.toBeInTheDocument();
    expect(screen.getByText('to_favorite')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'merge_people' })).toBeInTheDocument();
  });

  it('shows the heart for a space person and favourites via favoriteSpacePerson', async () => {
    sdkMock.favoriteSpacePerson.mockResolvedValue(undefined as never);
    renderPage({
      person: makePerson({
        id: 'space-person-1',
        primaryProfile: { type: Type.SpacePerson, id: 'space-person-1', spaceId: 'space-heart' },
      }),
    });

    await userEvent.click(screen.getByRole('button', { name: 'to_favorite', pressed: false }));
    await waitFor(() =>
      expect(sdkMock.favoriteSpacePerson).toHaveBeenCalledWith({ id: 'space-heart', personId: 'space-person-1' }),
    );
  });
});

describe('face suggestions', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    stubMatchMedia();
    queryClient.removeQueries({ queryKey: spacesQueryKey });
    gotoMock.mockResolvedValue(undefined);
    refreshAllMock.mockResolvedValue(undefined);
    mockAssetMultiSelectManager.selectionActive = false;
    mockAssetMultiSelectManager.assets = [];
    sdkMock.getPerson.mockResolvedValue(makePerson());
    sdkMock.getPersonFaceSuggestions.mockResolvedValue({ total: 0, items: [] });
    sdkMock.confirmPersonFaceSuggestion.mockResolvedValue(undefined as never);
    sdkMock.dismissPersonFaceSuggestion.mockResolvedValue(undefined as never);
    sdkMock.ignorePersonFaceSuggestion.mockResolvedValue(undefined as never);
    sdkMock.getSpacePersonFaceSuggestions.mockResolvedValue({ total: 0, items: [] });
    sdkMock.confirmSpacePersonFaceSuggestion.mockResolvedValue(undefined as never);
    sdkMock.dismissSpacePersonFaceSuggestion.mockResolvedValue(undefined as never);
    sdkMock.ignoreSpacePersonFaceSuggestion.mockResolvedValue(undefined as never);
    mockSpaceRoles({
      'space-suggest-banner': SharedSpaceRole.Editor,
      'space-suggest-thumbnail': SharedSpaceRole.Editor,
      'space-suggest-modal': SharedSpaceRole.Editor,
      'space-snooze-consistency': SharedSpaceRole.Editor,
    });
  });

  it('renders the banner when the API returns suggestions for a named owned person', async () => {
    sdkMock.getPersonFaceSuggestions.mockResolvedValue({
      total: 4,
      items: [
        {
          assetFaceId: 'f1',
          assetId: 'a1',
          distance: 0.6,
          imageWidth: 100,
          imageHeight: 100,
          boundingBoxX1: 10,
          boundingBoxX2: 40,
          boundingBoxY1: 10,
          boundingBoxY2: 40,
        },
      ],
    });
    renderPage({ person: makePerson({ name: 'Alice' }) });
    await screen.findByTestId('person-suggestion-banner');
    expect(sdkMock.getPersonFaceSuggestions).toHaveBeenCalledWith({ id: 'person-1', page: 1, size: 5 });
  });

  // S12.3 (pin): the new canEditSpacePerson gate (S12.2) must never suppress the banner for a personal
  // (non-space) person — that flag is a space-write-role check, not a general "may this viewer act" gate, and
  // it must stay true unconditionally when there is no space profile to check a role against.
  it('pin: a personal (non-space) person always renders the banner for its owner', async () => {
    sdkMock.getPersonFaceSuggestions.mockResolvedValue({
      total: 2,
      items: [makeSuggestion()],
    });
    renderPage({ person: makePerson({ name: 'Alice', primaryProfile: undefined }) });

    await screen.findByTestId('person-suggestion-banner');
  });

  it('renders no banner when the API returns total 0 (server read-gate: edges 7/13)', async () => {
    sdkMock.getPersonFaceSuggestions.mockResolvedValue({ total: 0, items: [] });
    renderPage({ person: makePerson({ name: 'Alice' }) });
    await new Promise((r) => setTimeout(r, 0));
    expect(screen.queryByTestId('person-suggestion-banner')).not.toBeInTheDocument();
  });

  // A space member who owns no person row for the identity reaches the shared person through this
  // (global) route from the main People list — their primaryProfile is the space profile. Suggestions
  // must come from the space endpoint there, not be skipped, otherwise the banner is only ever
  // reachable inside /spaces/... and a non-owner never sees it (#834 follow-up).
  it('loads suggestions from the space endpoint for a space-primary person', async () => {
    sdkMock.getSpacePersonFaceSuggestions.mockResolvedValue({
      total: 4,
      items: [makeSuggestion({ assetFaceId: 'face-1' })],
    });

    renderPage({
      person: makePerson({
        id: 'space-person-1',
        name: 'Alice',
        primaryProfile: { type: Type.SpacePerson, id: 'space-person-1', spaceId: 'space-suggest-banner' },
      }),
    });

    await screen.findByTestId('person-suggestion-banner');
    expect(sdkMock.getSpacePersonFaceSuggestions).toHaveBeenCalledWith({
      id: 'space-suggest-banner',
      personId: 'space-person-1',
      page: 1,
      size: 5,
    });
    expect(sdkMock.getPersonFaceSuggestions).not.toHaveBeenCalled();
  });

  // S12.2: client-side defence in depth, mirroring S12.1 on the space route. The server already returns
  // `{ total: 0 }` to non-editors (covered above), but that is enforced only by the read endpoint. This test
  // uses the SAME non-zero suggestion data for both halves, differing only in role, so it cannot pass on
  // `total: 0` alone. One spaces list carries both roles, so each render reads its own space's role.
  it('gates the banner on canEditSpacePerson: a space viewer with pending suggestions renders none, an editor with the same data does', async () => {
    sdkMock.getSpacePersonFaceSuggestions.mockResolvedValue({
      total: 3,
      items: [makeSuggestion({ assetFaceId: 'face-1' })],
    });

    mockSpaceRoles({
      'space-suggest-gate-viewer': SharedSpaceRole.Viewer,
      'space-suggest-gate-editor': SharedSpaceRole.Editor,
    });
    const viewerRender = renderPage({
      person: makePerson({
        id: 'space-person-1',
        name: 'Alice',
        primaryProfile: { type: Type.SpacePerson, id: 'space-person-1', spaceId: 'space-suggest-gate-viewer' },
      }),
    });
    await waitFor(() => expect(queryClient.getQueryData(spacesQueryKey)).toBeDefined());
    await waitFor(() => expect(screen.queryByTestId('person-suggestion-banner')).not.toBeInTheDocument());
    viewerRender.unmount();

    renderPage({
      person: makePerson({
        id: 'space-person-1',
        name: 'Alice',
        primaryProfile: { type: Type.SpacePerson, id: 'space-person-1', spaceId: 'space-suggest-gate-editor' },
      }),
    });
    await screen.findByTestId('person-suggestion-banner');
  });

  it('renders no banner for a space-primary person when the space endpoint returns total 0', async () => {
    sdkMock.getSpacePersonFaceSuggestions.mockResolvedValue({ total: 0, items: [] });

    renderPage({
      person: makePerson({
        id: 'space-person-1',
        name: 'Alice',
        primaryProfile: { type: Type.SpacePerson, id: 'space-person-1', spaceId: 'space-suggest-viewer' },
      }),
    });

    await waitFor(() => expect(sdkMock.getSpacePersonFaceSuggestions).toHaveBeenCalled());
    expect(screen.queryByTestId('person-suggestion-banner')).not.toBeInTheDocument();
  });

  it('shows the space thumbnail as the banner reference for a space-primary person', async () => {
    sdkMock.getSpacePersonFaceSuggestions.mockResolvedValue({
      total: 1,
      items: [makeSuggestion({ assetFaceId: 'face-1' })],
    });

    renderPage({
      person: makePerson({
        id: 'space-person-1',
        name: 'Alice',
        primaryProfile: { type: Type.SpacePerson, id: 'space-person-1', spaceId: 'space-suggest-thumbnail' },
      }),
    });

    const reference = await screen.findByTestId('suggestion-banner-reference');
    expect(reference.getAttribute('src')).toContain(
      '/shared-spaces/space-suggest-thumbnail/people/space-person-1/thumbnail',
    );
  });

  it('opens the review modal with space SDK actions for a space-primary person', async () => {
    let closeModal!: (value: { confirmed: number }) => void;
    sdkMock.getSpacePersonFaceSuggestions
      .mockResolvedValueOnce({ total: 1, items: [makeSuggestion({ assetFaceId: 'face-1' })] })
      .mockResolvedValueOnce({ total: 0, items: [] });
    vi.mocked(modalManager.show).mockReturnValue(
      new Promise((resolve) => {
        closeModal = resolve;
      }) as never,
    );

    renderPage({
      person: makePerson({
        id: 'space-person-1',
        name: 'Alice',
        primaryProfile: { type: Type.SpacePerson, id: 'space-person-1', spaceId: 'space-suggest-modal' },
      }),
    });

    await userEvent.click(await screen.findByTestId('suggestion-review-btn'));

    const modalProps = vi.mocked(modalManager.show).mock.calls[0][1] as unknown as {
      loadPage: (request: { page: number; size: number }) => Promise<PersonFaceSuggestionPageResponseDto>;
      confirm: (assetFaceId: string) => Promise<void>;
      dismiss: (assetFaceId: string) => Promise<void>;
      ignore: (assetFaceId: string) => Promise<void>;
    };

    await modalProps.loadPage({ page: 2, size: 50 });
    expect(sdkMock.getSpacePersonFaceSuggestions).toHaveBeenLastCalledWith({
      id: 'space-suggest-modal',
      personId: 'space-person-1',
      page: 2,
      size: 50,
    });

    await modalProps.confirm('face-1');
    expect(sdkMock.confirmSpacePersonFaceSuggestion).toHaveBeenCalledWith({
      id: 'space-suggest-modal',
      personId: 'space-person-1',
      assetFaceId: 'face-1',
    });

    await modalProps.dismiss('face-2');
    expect(sdkMock.dismissSpacePersonFaceSuggestion).toHaveBeenCalledWith({
      id: 'space-suggest-modal',
      personId: 'space-person-1',
      assetFaceId: 'face-2',
    });

    await modalProps.ignore('face-3');
    expect(sdkMock.ignoreSpacePersonFaceSuggestion).toHaveBeenCalledWith({
      id: 'space-suggest-modal',
      personId: 'space-person-1',
      assetFaceId: 'face-3',
    });

    expect(sdkMock.confirmPersonFaceSuggestion).not.toHaveBeenCalled();

    closeModal({ confirmed: 0 });

    await waitFor(() => {
      expect(sdkMock.getSpacePersonFaceSuggestions).toHaveBeenLastCalledWith({
        id: 'space-suggest-modal',
        personId: 'space-person-1',
        page: 1,
        size: 5,
      });
    });
  });

  it('opens the review modal with personal SDK actions including ignore', async () => {
    let closeModal!: (value: { confirmed: number }) => void;
    sdkMock.getPersonFaceSuggestions
      .mockResolvedValueOnce({ total: 1, items: [makeSuggestion({ assetFaceId: 'face-1' })] })
      .mockResolvedValueOnce({ total: 0, items: [] });
    vi.mocked(modalManager.show).mockReturnValue(
      new Promise((resolve) => {
        closeModal = resolve;
      }) as never,
    );

    renderPage({ person: makePerson({ name: 'Alice' }) });

    await userEvent.click(await screen.findByTestId('suggestion-review-btn'));

    const modalProps = vi.mocked(modalManager.show).mock.calls[0][1] as unknown as {
      loadPage: (request: { page: number; size: number }) => Promise<PersonFaceSuggestionPageResponseDto>;
      confirm: (assetFaceId: string) => Promise<void>;
      dismiss: (assetFaceId: string) => Promise<void>;
      ignore: (assetFaceId: string) => Promise<void>;
    };

    await modalProps.loadPage({ page: 2, size: 50 });
    expect(sdkMock.getPersonFaceSuggestions).toHaveBeenLastCalledWith({
      id: 'person-1',
      page: 2,
      size: 50,
    });

    await modalProps.confirm('face-1');
    expect(sdkMock.confirmPersonFaceSuggestion).toHaveBeenCalledWith({ id: 'person-1', assetFaceId: 'face-1' });

    await modalProps.dismiss('face-2');
    expect(sdkMock.dismissPersonFaceSuggestion).toHaveBeenCalledWith({ id: 'person-1', assetFaceId: 'face-2' });

    await modalProps.ignore('face-3');
    expect(sdkMock.ignorePersonFaceSuggestion).toHaveBeenCalledWith({ id: 'person-1', assetFaceId: 'face-3' });

    closeModal({ confirmed: 0 });

    await waitFor(() => {
      expect(sdkMock.getPersonFaceSuggestions).toHaveBeenLastCalledWith({ id: 'person-1', page: 1, size: 5 });
    });
  });

  it('keeps modal actions scoped to the person the review was opened for after route navigation', async () => {
    let closeModal!: (value: { confirmed: number }) => void;
    sdkMock.getPersonFaceSuggestions
      .mockResolvedValueOnce({ total: 1, items: [makeSuggestion({ assetFaceId: 'face-1' })] })
      .mockResolvedValueOnce({ total: 2, items: [makeSuggestion({ assetFaceId: 'face-2' })] })
      .mockResolvedValueOnce({ total: 0, items: [] });
    vi.mocked(modalManager.show).mockReturnValue(
      new Promise((resolve) => {
        closeModal = resolve;
      }) as never,
    );

    const secondPerson = makePerson({
      id: 'person-2',
      name: 'Bob',
      updatedAt: '2026-01-03T00:00:00.000Z',
    });
    const view = renderPage({ person: makePerson({ name: 'Alice' }) });

    await userEvent.click(await screen.findByTestId('suggestion-review-btn'));

    const modalProps = vi.mocked(modalManager.show).mock.calls[0][1] as unknown as {
      loadPage: (request: { page: number; size: number }) => Promise<PersonFaceSuggestionPageResponseDto>;
      confirm: (assetFaceId: string) => Promise<void>;
      dismiss: (assetFaceId: string) => Promise<void>;
      ignore: (assetFaceId: string) => Promise<void>;
    };

    await view.rerender({
      component: PersonDetailPage,
      componentProps: {
        data: {
          person: secondPerson,
          statistics: { assets: 5, faces: 6 },
          meta: { title: 'Bob' },
        },
      },
    });

    await waitFor(() => {
      expect(sdkMock.getPersonFaceSuggestions).toHaveBeenLastCalledWith({ id: 'person-2', page: 1, size: 5 });
    });

    await modalProps.loadPage({ page: 2, size: 50 });
    await modalProps.confirm('face-1');
    await modalProps.dismiss('face-2');
    await modalProps.ignore('face-3');

    expect(sdkMock.getPersonFaceSuggestions).toHaveBeenLastCalledWith({
      id: 'person-1',
      page: 2,
      size: 50,
    });
    expect(sdkMock.confirmPersonFaceSuggestion).toHaveBeenCalledWith({ id: 'person-1', assetFaceId: 'face-1' });
    expect(sdkMock.dismissPersonFaceSuggestion).toHaveBeenCalledWith({ id: 'person-1', assetFaceId: 'face-2' });
    expect(sdkMock.ignorePersonFaceSuggestion).toHaveBeenCalledWith({ id: 'person-1', assetFaceId: 'face-3' });

    closeModal({ confirmed: 0 });

    await waitFor(() => {
      expect(sdkMock.getPersonFaceSuggestions).toHaveBeenLastCalledWith({ id: 'person-1', page: 1, size: 5 });
    });
  });

  // S12.11/F32a: cross-route snooze consistency (pin). The space route's snoozeId is `person.id` (its own
  // SharedSpacePersonResponseDto id — see space-person-detail-page.spec.ts); this route's snoozeId for the
  // identical space-primary profile is `getSuggestionTarget(person).personId`. Rendering both routes' pages in
  // one spec file isn't practical (each pulls in a distinct set of top-level `vi.mock()`s), so this drives the
  // REAL, unmocked face-suggestion-snooze module directly for the "other route" half of each assertion —
  // exactly the calls that route's own banner would make with the same id.
  //
  // Pin, not a fresh red/green: the server always sets `person.id === primaryProfile.id` for a space-primary
  // identity (FaceIdentityRepository.mapAccessiblePerson), so with realistic fixtures this passes even against
  // the pre-fix code that derived the key from `person.id` directly — the two values coincide here regardless.
  // What this guards is the WIRING: that `snoozeId` is actually threaded from `getSuggestionTarget(person)`,
  // not a value that merely happens to match. Confirmed by mutating `snoozeId` to a wrong constant and back
  // (see the slice-12 report's Pin evidence) — this test goes red under that mutation and green again on revert.
  describe('cross-route snooze consistency (F32a)', () => {
    const PROFILE_ID = 'space-person-1';
    const spacePrimaryPerson = () =>
      makePerson({
        id: PROFILE_ID,
        name: 'Alice',
        primaryProfile: { type: Type.SpacePerson, id: PROFILE_ID, spaceId: 'space-snooze-consistency' },
      });

    beforeEach(() => {
      localStorage.clear();
    });

    it('a snooze recorded by the space route (keyed on the raw profile id) suppresses this route’s banner', async () => {
      sdkMock.getSpacePersonFaceSuggestions.mockResolvedValue({
        total: 3,
        items: [makeSuggestion()],
      });
      // The snooze module keys on the authenticated user (both `user` AND `preferences` — see
      // AuthManager#authenticated), so the (real, unmocked) session has to be established before recording it,
      // exactly as it would be by the time the space route runs.
      authManager.setUser(userAdminFactory.build({ id: 'current-user-id' }));
      authManager.setPreferences(preferencesFactory.build());
      // What clicking "Not now" on /spaces/… would do: it passes snoozeId={person.id}, the space-person's own
      // (raw) id — identical to PROFILE_ID here.
      snoozeSuggestions(PROFILE_ID, 3);

      renderPage({ person: spacePrimaryPerson() });

      await waitFor(() => expect(sdkMock.getSpacePersonFaceSuggestions).toHaveBeenCalled());
      expect(screen.queryByTestId('person-suggestion-banner')).not.toBeInTheDocument();
    });

    it('a snooze recorded on this route reads back as snoozed under the raw profile id the space route uses', async () => {
      sdkMock.getSpacePersonFaceSuggestions.mockResolvedValue({
        total: 3,
        items: [makeSuggestion()],
      });

      renderPage({ person: spacePrimaryPerson() });
      await screen.findByTestId('person-suggestion-banner');
      await userEvent.click(screen.getByTestId('suggestion-snooze-btn'));
      expect(screen.queryByTestId('person-suggestion-banner')).not.toBeInTheDocument();

      // What the space route's banner would check for the same profile: isSuggestionSnoozed(person.id, total).
      expect(isSuggestionSnoozed(PROFILE_ID, 3)).toBe(true);
    });
  });
});
