<script lang="ts">
  import { scrollMemory } from '#lib/actions/scroll-memory.svelte.ts';
  import ActionMenuItem from '#lib/components/ActionMenuItem.svelte';
  import OnEvents from '#lib/components/OnEvents.svelte';
  import SearchPeople from '#lib/components/faces-page/PeopleSearch.svelte';
  import UserPageLayout from '#lib/components/layouts/UserPageLayout.svelte';
  import EmptyState from '#lib/components/omarchy/EmptyState.svelte';
  import PeopleFaceStatisticsInfo from '#lib/components/people/people-face-statistics-info.svelte';
  import PeopleManagementGrid from '#lib/components/people/people-management-grid.svelte';
  import type { ManagedPerson } from '#lib/components/people/people-types.ts';
  import ButtonContextMenu from '#lib/components/shared-components/context-menu/ButtonContextMenu.svelte';
  import MenuOption from '#lib/components/shared-components/context-menu/MenuOption.svelte';
  import { PEOPLE_PAGE_SIZE, QueryParameter, SessionStorageKey } from '#lib/constants.ts';
  import Dropdown from '#lib/elements/Dropdown.svelte';
  import { isSpaceEditor, updatePersonName } from '#lib/gallery/people/person.service.ts';
  import { searchPeopleWithSharedSpaces } from '#lib/gallery/people/space-person-name-merge.ts';
  import { getAllSpacesQuery } from '#lib/gallery/spaces/space.query.ts';
  import { PeopleFilterBy, PeopleSortBy, peopleViewSettings } from '#lib/gallery/stores/preferences.store.ts';
  import { clearQueryParam } from '#lib/gallery/utils/clear-query-param.ts';
  import { authUser, keepRouteData } from '#lib/gallery/utils/keep-route-data.svelte.ts';
  import { featureFlagsManager } from '#lib/managers/feature-flags-manager.svelte.ts';
  import { personSpans } from '#lib/managers/person-spans.svelte.ts';
  import PersonMergeSuggestionModal from '#lib/modals/PersonMergeSuggestionModal.svelte';
  import { queryClient } from '#lib/queries/client.ts';
  import { Route } from '#lib/route.ts';
  import { getPersonActions, nameChangedDone } from '#lib/services/person.service.ts';
  import { locale } from '#lib/stores/preferences.store.ts';
  import { websocketEvents } from '#lib/stores/websocket.ts';
  import { handlePromiseError } from '#lib/utils.ts';
  import { getGlobalPersonHref, getGlobalPersonThumbnailUrl } from '#lib/utils/global-person-route.ts';
  import { handleError } from '#lib/utils/handle-error.ts';
  import {
    peopleFilterToTypeParam as filterToTypeParam,
    peopleSortToParam,
    resolvePeopleFilterBy,
  } from '#lib/utils/people-filter.ts';
  import { formatPeopleHeaderDescription } from '#lib/utils/people-statistics.ts';
  import { appendUniqueById, sortPeople } from '#lib/utils/people-utils.ts';
  import { isRepeatedName, repeatedNames } from '#lib/utils/person-names.ts';
  import { placeYears } from '#lib/utils/place-stats.ts';
  import { normalizeSearchString } from '#lib/utils/string-utils.ts';
  import {
    getAllPeople,
    getPeopleFaceStatistics,
    getPerson,
    searchPerson,
    type PeopleResponseDto,
    type PeopleStatisticsResponseDto,
    type PersonResponseDto,
  } from '@immich/sdk';
  import { Button, modalManager, toastManager } from '@immich/ui';
  import {
    mdiAccountGroupOutline,
    mdiAccountMultipleCheckOutline,
    mdiAccountMultipleOutline,
    mdiAccountOffOutline,
    mdiDotsVertical,
    mdiPaw,
    mdiSortAlphabeticalAscending,
    mdiSortNumericDescending,
  } from '@mdi/js';
  import { createQuery } from '@tanstack/svelte-query';
  import { onMount } from 'svelte';
  import { t } from 'svelte-i18n';
  import { goto } from '$app/navigation';
  import { page } from '$app/state';

  interface Props {
    data: {
      people: PeopleResponseDto;
      peopleStatistics: PeopleStatisticsResponseDto | null;
      peopleListTotals: { total: number; hidden: number } | null;
    };
  }

  let { data }: Props = $props();
  const routeData = keepRouteData(
    () => data,
    (next) => !!next.people,
  );

  let searchName = $state('');
  let newName = $state('');
  let currentPage = $state(1);
  let nextPage = $state(data?.people?.hasNextPage ? 2 : null);
  let personMerge1 = $state<PersonResponseDto>();
  let personMerge2 = $state<PersonResponseDto>();
  let potentialMergePeople: PersonResponseDto[] = $state([]);
  let editingPerson: PersonResponseDto | null = $state(null);
  let searchedPeopleLocal: PersonResponseDto[] = $state([]);
  let searchPeopleElement = $state<ReturnType<typeof SearchPeople>>();
  // The grid has two independent next-page triggers (the IntersectionObserver and the rAF sentinel
  // re-check), and both are gated on the `loading` prop below. Without it the same page is fetched
  // concurrently and appended twice.
  let loadingPage = $state(false);
  // Bumped whenever the list starts over from page 1 (a filter or order change). A page request
  // answers for the list it was asked for: one that comes back after the list started over is
  // dropped, or it would append rows of the old order and move the paging past the new page 2.
  let listGeneration = 0;
  // Tells the grid a new page 1 has landed, so it checks the sentinel again (see its `listKey`).
  let loadedListKey = $state(0);
  // Totals for the currently applied type filter. The overview-statistics endpoint is unfiltered, so
  // once a filter is active the header has to read the filtered list's own total instead, or it
  // reports the whole library above a filtered grid. `load` already applied the persisted filter, so
  // seed this from its response rather than leaving the header wrong until the first filter change.
  let listTotals = $state<{ total: number; hidden: number } | null>(data.peopleListTotals ?? null);

  onMount(() => {
    const getSearchedPeople = page.url.searchParams.get(QueryParameter.SEARCHED_PEOPLE);
    if (getSearchedPeople) {
      searchName = getSearchedPeople;
      if (searchPeopleElement) {
        handlePromiseError(searchPeopleElement.searchPeople(true, searchName));
      }
    }

    return websocketEvents.on('on_person_thumbnail', (personId: string) => {
      // `people` is a $derived, so its rows are not deeply reactive: replace the row instead of mutating it.
      people = people.map((person) =>
        person.id === personId ? { ...person, updatedAt: new Date().toISOString() } : person,
      );
    });
  });

  const loadInitialScroll = async () => {
    // Save/restore the last loaded page, inclusive. The scroll offset can only be restored once
    // those rows exist again; page 1 alone is too short for a position farther down the list.
    const lastPage = Number(sessionStorage.getItem(SessionStorageKey.INFINITE_SCROLL_PAGE));
    if (!Number.isSafeInteger(lastPage) || lastPage < 2 || nextPage === null) {
      return;
    }

    const generation = listGeneration;
    loadingPage = true;
    try {
      while (nextPage !== null && nextPage <= lastPage) {
        const page: number = nextPage;
        const result = await getAllPeople({
          withHidden: true,
          withSharedSpaces: true,
          page,
          size: PEOPLE_PAGE_SIZE,
          // Restoring scroll must page over the SAME filtered list the first page came
          // from; without this, returning to a filtered grid appends unfiltered people.
          $type: filterToTypeParam(peopleFilterBy),
          sortBy: peopleSortToParam(peopleSortBy),
        });
        if (generation !== listGeneration) {
          return;
        }
        people = appendUniqueById(people, result.people);
        currentPage = page;
        nextPage = result.hasNextPage ? page + 1 : null;
      }
      sessionStorage.removeItem(SessionStorageKey.INFINITE_SCROLL_PAGE);
    } catch (error) {
      if (generation === listGeneration) {
        handleError(error, $t('errors.failed_to_load_people'));
      }
    } finally {
      if (generation === listGeneration) {
        loadingPage = false;
      }
    }
  };

  const loadNextPage = async () => {
    if (loadingPage || !nextPage) {
      return;
    }

    const generation = listGeneration;
    const requestedPage = nextPage;
    loadingPage = true;
    try {
      const { people: newPeople, hasNextPage } = await getAllPeople({
        withHidden: true,
        withSharedSpaces: true,
        page: requestedPage,
        size: PEOPLE_PAGE_SIZE,
        $type: filterToTypeParam(peopleFilterBy),
        sortBy: peopleSortToParam(peopleSortBy),
      });
      if (generation !== listGeneration) {
        return;
      }
      people = appendUniqueById(people, newPeople);
      currentPage = requestedPage;
      nextPage = hasNextPage ? requestedPage + 1 : null;
    } catch (error) {
      if (generation === listGeneration) {
        handleError(error, $t('errors.failed_to_load_people'));
      }
    } finally {
      if (generation === listGeneration) {
        loadingPage = false;
      }
    }
  };

  const handleSearch = async () => {
    const url = new URL(page.url.href);
    const getSearchedPeople = url.searchParams.get(QueryParameter.SEARCHED_PEOPLE);
    if (getSearchedPeople !== searchName) {
      url.searchParams.set(QueryParameter.SEARCHED_PEOPLE, searchName);
      await goto(url, { reset: false });
    }
  };

  const handleMerge = async ({ renameOnDecline = true }: { renameOnDecline?: boolean } = {}) => {
    if (!editingPerson || !personMerge1 || !personMerge2) {
      return;
    }

    const response = await modalManager.show(PersonMergeSuggestionModal, {
      personToMerge: personMerge1,
      personToBeMergedInto: personMerge2,
      potentialMergePeople,
    });

    if (!response) {
      if (renameOnDecline) {
        await updateName(personMerge1, newName);
      }
      return;
    }

    const [personToMerge, personToBeMergedInto] = response;

    const mergedPerson = await getPerson({ id: personToBeMergedInto.id });

    people = people.filter((person: PersonResponseDto) => person.id !== personToMerge.id);
    people = people.map((person: PersonResponseDto) => (person.id === personToBeMergedInto.id ? mergedPerson : person));

    if (personToBeMergedInto.name !== newName && editingPerson.id === personToBeMergedInto.id) {
      /*
       *
       * If the user merges one of the suggested people into the person he's editing, it's merging the suggested person AND renames
       * the person he's editing
       *
       */
      try {
        // Routed by profile: a space person's name lives on the space endpoint, not the owner-only one.
        await updatePersonName(personToBeMergedInto, newName);

        for (const person of people) {
          if (person.id === personToBeMergedInto.id) {
            person.name = newName;
            break;
          }
        }
        toastManager.primary($t('change_name_successfully'));
      } catch (error) {
        handleError(error, $t('errors.unable_to_save_name'));
      }
    }
  };

  const handleMergePeople = async (detail: PersonResponseDto) => {
    await goto(Route.viewPerson(detail, { previousRoute: Route.people(), action: 'merge' }));
  };

  const onResetSearchBar = async () => {
    await clearQueryParam(QueryParameter.SEARCHED_PEOPLE, new URL(page.url.href));
  };

  let people = $derived(routeData.current.people.people);

  let visiblePeople = $derived(people.filter((people) => !people.isHidden));
  let overviewStatistics = $derived(routeData.current.peopleStatistics);
  let peopleCountStatistics = $derived(listTotals ?? overviewStatistics ?? routeData.current.people);
  let hasUnsupportedStatsFilter = $derived(
    !!page.url.searchParams.get(QueryParameter.SEARCHED_PEOPLE) || !!searchName.trim(),
  );
  // Local Omarchy layer: once every person is in (a page holds a library's thousand, PEOPLE_PAGE_SIZE), the bar counts
  // the faces the grid shows (2026-10-23, the owner's "counts that match the cards"). Gallery's totals count a person as
  // hidden only when every profile of theirs is, while the grid hides one whose own profile is: they read "(562)" over
  // 244 faces
  let countVisiblePeople = $derived(
    searchName
      ? searchedPeopleLocal.length
      : nextPage === null
        ? visiblePeople.length
        : peopleCountStatistics.total - peopleCountStatistics.hidden,
  );
  let peopleStatisticsEnabled = $derived(featureFlagsManager.value.peopleStatistics);
  let headerDescription = $derived(
    formatPeopleHeaderDescription({
      visiblePeopleCount: countVisiblePeople,
      detectedFaceCount: overviewStatistics?.detectedFaceCount,
      locale: $locale,
      faceSingular: $t('face'),
      facePlural: $t('faces'),
      includeFaceCount: peopleStatisticsEnabled && !!overviewStatistics && !hasUnsupportedStatsFilter,
      showZeroPeople:
        hasUnsupportedStatsFilter || (peopleStatisticsEnabled && (overviewStatistics?.detectedFaceCount ?? 0) > 0),
    }),
  );
  let showFaceStatisticsInfo = $derived(
    peopleStatisticsEnabled && !!overviewStatistics && !hasUnsupportedStatsFilter && !!headerDescription,
  );
  let globalFaceStatisticsCacheKey = $derived(`user:${authUser()?.id ?? ''}:global:people:withSharedSpaces=true`);
  const loadGlobalFaceStatistics = () => getPeopleFaceStatistics({ withSharedSpaces: true });
  const peopleSortOptions = [PeopleSortBy.PhotoCount, PeopleSortBy.Name];
  const peopleSortIcons: Record<PeopleSortBy, string> = {
    [PeopleSortBy.PhotoCount]: mdiSortNumericDescending,
    [PeopleSortBy.Name]: mdiSortAlphabeticalAscending,
  };
  let peopleSortByNames: Record<PeopleSortBy, string> = $derived({
    [PeopleSortBy.PhotoCount]: $t('sort_people_most_photos'),
    [PeopleSortBy.Name]: $t('name'),
  });
  let peopleSortBy = $derived(
    Object.values(PeopleSortBy).includes($peopleViewSettings.sortBy)
      ? $peopleViewSettings.sortBy
      : PeopleSortBy.PhotoCount,
  );
  let showPeople = $derived(sortPeople(searchName ? searchedPeopleLocal : visiblePeople, peopleSortBy));

  // Every face shows its photo count from the list response. Only repeated names need an
  // additional timeline request for the years that help tell two Daniels apart.
  let repeated = $derived(repeatedNames(showPeople));
  $effect(() => {
    personSpans.request(
      showPeople
        .filter((person) => isRepeatedName(repeated, person.name))
        .map((person) => ({ id: person.id, filterId: person.filterId })),
    );
  });
  const yearsOf = (person: PersonResponseDto) => {
    if (!isRepeatedName(repeated, person.name)) {
      return undefined;
    }
    const span = personSpans.get(person.id);
    return span && span.count > 0 ? placeYears(span) : undefined;
  };
  const countOf = (person: PersonResponseDto) => person.numberOfAssets ?? personSpans.get(person.id)?.count;
  const accessibleNameOf = (person: PersonResponseDto) => {
    const count = countOf(person);
    const name = person.name || $t('cmdk_unnamed_person');
    if (count === undefined) {
      return name;
    }
    const years = yearsOf(person);
    if (years) {
      return $t('person_tile_label', {
        values: { name, count, years },
      });
    }
    return $t('person_tile_label_count', { values: { name, count } });
  };

  // People-page type filter. Server-side rather than a filter over `people`: the grid is paged
  // (PEOPLE_PAGE_SIZE at a time) and pets are a small fraction of a real library, so filtering only
  // what has been loaded would show a near-empty grid until you scrolled to the very end.
  const peopleFilterOptions = [PeopleFilterBy.All, PeopleFilterBy.People, PeopleFilterBy.Pets];
  const peopleFilterIcons: Record<PeopleFilterBy, string> = {
    [PeopleFilterBy.All]: mdiAccountGroupOutline,
    [PeopleFilterBy.People]: mdiAccountMultipleOutline,
    [PeopleFilterBy.Pets]: mdiPaw,
  };
  let peopleFilterNames: Record<PeopleFilterBy, string> = $derived({
    [PeopleFilterBy.All]: $t('all'),
    [PeopleFilterBy.People]: $t('people'),
    [PeopleFilterBy.Pets]: $t('pets'),
  });
  let peopleFilterBy = $derived(resolvePeopleFilterBy($peopleViewSettings.filterBy));
  // A type filter that matches nothing — Pets after a pet-detection reset, say — legitimately
  // empties `people` without meaning the library has none. Gating the toolbar on the loaded rows
  // alone takes the filter dropdown down with them, stranding the user on the empty view with no
  // control to get back to All.
  let hasPeopleControls = $derived(people.length > 0 || peopleFilterBy !== PeopleFilterBy.All);

  // The filter and the order are both applied by the server before it pages (#1417), so changing
  // either starts the list over from page 1.
  const reloadFirstPage = async () => {
    const generation = ++listGeneration;
    loadingPage = true;
    try {
      const result = await getAllPeople({
        withHidden: true,
        withSharedSpaces: true,
        page: 1,
        size: PEOPLE_PAGE_SIZE,
        $type: filterToTypeParam(peopleFilterBy),
        sortBy: peopleSortToParam(peopleSortBy),
      });
      // Two quick changes: only the last one's answer stands.
      if (generation !== listGeneration) {
        return;
      }
      people = result.people;
      loadedListKey = generation;
      listTotals = { total: result.total, hidden: result.hidden };
      currentPage = 1;
      nextPage = result.hasNextPage ? 2 : null;
    } catch (error) {
      if (generation === listGeneration) {
        handleError(error, $t('errors.failed_to_load_people'));
      }
    } finally {
      if (generation === listGeneration) {
        loadingPage = false;
      }
    }
  };

  const handleFilterChange = async (filterBy: PeopleFilterBy) => {
    $peopleViewSettings.filterBy = filterBy;
    await reloadFirstPage();
  };

  const handleSortChange = async (sortBy: PeopleSortBy) => {
    $peopleViewSettings.sortBy = sortBy;
    await reloadFirstPage();
  };

  // Local Omarchy layer: an empty People page says why it is empty, in the Empty State's grammar (DESIGN.md, People).
  // "No people" under an empty Pets filter reads as a claim about the whole library, which is exactly backwards: the
  // library still has people, it just has no pets; and a library whose people are all hidden is not empty either.
  const showAndHide = $derived({ label: $t('show_and_hide_people'), href: '/people/manage' });
  let emptyState = $derived.by(() => {
    if (searchName) {
      return {
        title: $t('search_no_people_named', { values: { name: searchName } }),
        body: $t('people_search_none_body'),
        link: showAndHide,
      };
    }
    if (peopleFilterBy !== PeopleFilterBy.All) {
      const pets = peopleFilterBy === PeopleFilterBy.Pets;
      return {
        title: $t(pets ? 'search_no_pets' : 'search_no_people'),
        body: $t(pets ? 'people_no_pets_body' : 'timeline_empty_filtered_subtitle'),
        action: {
          label: $t('timeline_empty_clear_filters'),
          onclick: () => handlePromiseError(handleFilterChange(PeopleFilterBy.All)),
        },
      };
    }
    if (peopleCountStatistics.hidden > 0) {
      return { title: $t('people_all_hidden_title'), body: $t('people_all_hidden_body'), link: showAndHide };
    }
    return { title: $t('people_empty_title'), body: $t('people_empty_body') };
  });

  const getPersonHref = (person: PersonResponseDto) => getGlobalPersonHref(person, Route.people());

  const getPersonThumbnail = (person: PersonResponseDto) => getGlobalPersonThumbnailUrl(person);

  const isPersonalPrimary = (person: PersonResponseDto) =>
    !person.primaryProfile || person.primaryProfile.type === 'user-person';
  const isSpacePrimary = (person: PersonResponseDto) =>
    person.primaryProfile?.type === 'space-person' && !!person.primaryProfile.spaceId;

  // Space-person renames need the owner/editor role, read from the spaces list; rows stay editable
  // until it says otherwise (the server enforces the role regardless).
  const spacesQuery = createQuery(
    () => ({ ...getAllSpacesQuery(), enabled: !!authUser() && people.some((person) => isSpacePrimary(person)) }),
    () => queryClient,
  );
  const canEditSpacePerson = (person: PersonResponseDto) => {
    const spaceId = person.primaryProfile?.type === 'space-person' ? person.primaryProfile.spaceId : undefined;
    const userId = authUser()?.id;
    return !spaceId || (!!userId && isSpaceEditor(spacesQuery.data, spaceId, userId));
  };
  const canEditName = (person: PersonResponseDto) =>
    isPersonalPrimary(person) || (isSpacePrimary(person) && canEditSpacePerson(person));

  const toManagedPerson = (person: PersonResponseDto): ManagedPerson => ({
    id: person.id,
    displayName: person.name ?? '',
    canonicalName: person.name ?? '',
    thumbnailUrl: getPersonThumbnail(person),
    href: getPersonHref(person),
    isHidden: person.isHidden,
    isFavorite: person.isFavorite,
    type: person.type,
    species: person.species,
    assetCount: person.numberOfAssets,
    canEditPersonalProfile: isPersonalPrimary(person),
    accessibleName: accessibleNameOf(person),
  });

  const onNameChangeSubmit = async (name: string, targetPerson: PersonResponseDto) => {
    editingPerson = targetPerson;
    newName = name;
    try {
      if (name === targetPerson.name) {
        return;
      }

      if (name === '') {
        await updateName(targetPerson, '');
        return;
      }

      const personWithSimilarName = await findPeopleWithSimilarName(name, targetPerson.id);
      if (personWithSimilarName) {
        personMerge1 = targetPerson;
        personMerge2 = personWithSimilarName;
        potentialMergePeople = people
          .filter(
            (person: PersonResponseDto) =>
              normalizeSearchString(personMerge2?.name ?? '') === normalizeSearchString(person.name) &&
              person.id !== personMerge2?.id &&
              person.id !== personMerge1?.id &&
              !person.isHidden,
          )
          .slice(0, 3);
        await handleMerge();
        return;
      }
      await updateName(targetPerson, name);
    } catch (error) {
      handleError(error, $t('errors.unable_to_save_name'));
    }
  };

  const updateName = async (targetPerson: PersonResponseDto, name: string) => {
    const updatedPerson = await updatePersonName(targetPerson, name);
    people = people.map((person: PersonResponseDto) => (person.id === targetPerson.id ? updatedPerson : person));
    newName = '';
    // Local Omarchy layer: a toast with an Undo, kept in the bar's undo history too (services/person)
    nameChangedDone($t, updatedPerson, targetPerson.name ?? '');
  };

  // Picking a suggestion is an explicit "same person" choice, so declining the merge leaves the name alone
  // rather than renaming to the suggestion's name the way a typed exact match does.
  const onSuggestionSelect = async (suggestion: PersonResponseDto, targetPerson: PersonResponseDto) => {
    editingPerson = targetPerson;
    newName = suggestion.name ?? '';
    personMerge1 = targetPerson;
    personMerge2 = suggestion;
    potentialMergePeople = [];
    try {
      await handleMerge({ renameOnDecline: false });
    } catch (error) {
      handleError(error, $t('errors.unable_to_save_name'));
    }
  };

  const findPeopleWithSimilarName = async (name: string, personId: string) => {
    // Shared-space people too: an editor naming a space person owns none of the existing ones (#1100).
    const searchResult = await searchPerson({ name, withHidden: true, withSharedSpaces: true });
    const normalizedName = normalizeSearchString(name);
    return searchResult.find(
      (person) => normalizeSearchString(person.name) === normalizedName && person.id !== personId && person.name,
    );
  };

  const onPersonUpdate = (response: PersonResponseDto) => {
    people = people.map((person: PersonResponseDto) => {
      if (person.id === response.id) {
        return response;
      }
      return person;
    });
  };
</script>

<OnEvents {onPersonUpdate} />

<UserPageLayout
  title={$t('people')}
  description={headerDescription}
  {@attach scrollMemory({
    routeStartsWith: Route.people(),
    anchorSelector: 'a[href^="/people/"]',
    beforeSave: () => {
      if (currentPage) {
        sessionStorage.setItem(SessionStorageKey.INFINITE_SCROLL_PAGE, currentPage.toString());
      }
    },
    beforeClear: () => {
      sessionStorage.removeItem(SessionStorageKey.INFINITE_SCROLL_PAGE);
    },
    beforeScroll: loadInitialScroll,
  })}
>
  {#snippet descriptionTrailing()}
    {#if showFaceStatisticsInfo}
      <PeopleFaceStatisticsInfo cacheKey={globalFaceStatisticsCacheKey} loadStatistics={loadGlobalFaceStatistics} />
    {/if}
  {/snippet}

  {#snippet buttons()}
    {#if hasPeopleControls}
      <div class="flex items-center justify-center gap-2">
        <div class="hidden sm:block">
          <div class="h-10 w-40 lg:w-80">
            <SearchPeople
              bind:this={searchPeopleElement}
              type="searchBar"
              placeholder={$t('search_people')}
              onReset={onResetSearchBar}
              onSearch={handleSearch}
              withSharedSpaces={true}
              bind:searchName
              bind:searchedPeopleLocal
            />
          </div>
        </div>
        <Dropdown
          title={$t('filter_people_by')}
          options={peopleFilterOptions}
          selectedOption={peopleFilterBy}
          onSelect={(filterBy) => handlePromiseError(handleFilterChange(filterBy))}
          render={(filterBy) => ({ title: peopleFilterNames[filterBy], icon: peopleFilterIcons[filterBy] })}
        />
        <Dropdown
          title={$t('sort_people_by')}
          options={peopleSortOptions}
          selectedOption={peopleSortBy}
          onSelect={(sortBy) => handlePromiseError(handleSortChange(sortBy))}
          render={(sortBy) => ({ title: peopleSortByNames[sortBy], icon: peopleSortIcons[sortBy] })}
        />
        <!-- Local Omarchy layer: a crossed-out person, not an eye: the bar's View menu beside it is the eye, and on a
             phone, where the labels go, the two eyes stood side by side -->
        <Button
          leadingIcon={mdiAccountOffOutline}
          onclick={() => goto('/people/manage')}
          size="small"
          variant="ghost"
          color="secondary"
        >
          {$t('show_and_hide_people')}
        </Button>
      </div>
    {/if}
  {/snippet}

  {#if countVisiblePeople > 0 && (!searchName || searchedPeopleLocal.length > 0)}
    <PeopleManagementGrid
      people={showPeople}
      {toManagedPerson}
      hasNextPage={!!nextPage && !searchName}
      loading={loadingPage}
      loadedPages={currentPage}
      listKey={loadedListKey}
      {loadNextPage}
      canEditNames={canEditName}
      canShowActions
      onNameSubmit={onNameChangeSubmit}
      searchNameSuggestions={searchPeopleWithSharedSpaces}
      {onSuggestionSelect}
    >
      {#snippet detail(person)}
        {const count = $derived(countOf(person))}
        <p class="ws-person-span" aria-hidden="true" lang={$locale} data-testid="person-span">
          {#if count !== undefined}
            {$t('cmdk_preview_photo_count', { values: { count } })}
          {/if}
          {#if isRepeatedName(repeated, person.name)}
            <!-- Reserve the years' line while loading; a narrow tile never clips the count. -->
            <span class="ws-person-years">{yearsOf(person) ?? ''}</span>
          {/if}
        </p>
      {/snippet}
      {#snippet actions(person)}
        {const Actions = $derived(getPersonActions($t, person))}
        <ButtonContextMenu
          buttonClass="icon-white-drop-shadow"
          color="secondary"
          size="medium"
          variant="filled"
          icon={mdiDotsVertical}
          title={$t('show_person_options')}
        >
          {#if isPersonalPrimary(person)}
            <ActionMenuItem action={Actions.HidePerson} />
            <ActionMenuItem action={Actions.SetDateOfBirth} />
            <MenuOption
              onClick={() => handleMergePeople(person)}
              icon={mdiAccountMultipleCheckOutline}
              text={$t('merge_people')}
            />
          {/if}
          <ActionMenuItem action={Actions.Favorite} />
          <ActionMenuItem action={Actions.Unfavorite} />
        </ButtonContextMenu>
      {/snippet}
    </PeopleManagementGrid>
  {:else}
    <!-- Local Omarchy layer: on the gutter, where upstream centred a crossed-out person over "No people" -->
    <EmptyState {...emptyState} testId="people-empty" />
  {/if}
</UserPageLayout>

<style>
  /* Photo counts under every face, with years on their own line for names that repeat. */
  .ws-person-span {
    min-height: calc(var(--ws-text-data) * 1.5);
    margin-top: 0.125rem;
    font-family: var(--ws-font-data);
    font-size: var(--ws-text-data);
    font-weight: 600;
    line-height: 1.5;
    font-variant-numeric: tabular-nums;
    color: var(--immich-ui-muted);
    text-align: center;
    white-space: nowrap;
  }

  .ws-person-years {
    display: block;
    min-height: calc(var(--ws-text-data) * 1.5);
  }
</style>
