<script lang="ts">
  import { initInput } from '#lib/actions/focus.ts';
  import { maximumLengthSearchPeople } from '#lib/constants.ts';
  import SearchBar from '#lib/elements/SearchBar.svelte';
  import { createPeopleSearch } from '#lib/gallery/people/people-search.ts';
  import { queryClient } from '#lib/queries/client.ts';
  import { QueryKeys } from '#lib/queries/query-keys.ts';
  import { handleError } from '#lib/utils/handle-error.ts';
  import { type PersonResponseDto } from '@immich/sdk';
  import { isCancelledError } from '@tanstack/svelte-query';
  import { onDestroy } from 'svelte';
  import { t } from 'svelte-i18n';

  interface Props {
    searchName: string;
    searchedPeopleLocal: PersonResponseDto[];
    type: 'searchBar' | 'input';
    numberPeopleToSearch?: number;
    inputClass?: string;
    showLoadingSpinner?: boolean;
    placeholder?: string;
    withSharedSpaces?: boolean;
    onReset?: () => void;
    onSearch?: () => void;
  }

  let {
    searchName = $bindable(),

    searchedPeopleLocal = $bindable(),
    type,
    numberPeopleToSearch = maximumLengthSearchPeople,
    inputClass = 'w-full gap-2',
    showLoadingSpinner = $bindable(false),
    placeholder = $t('name_or_nickname'),
    withSharedSpaces = false,
    onReset = () => {},
    onSearch = () => {},
  }: Props = $props();

  const peopleSearch = createPeopleSearch({
    onResults: (people) => (searchedPeopleLocal = people),
    onLoading: (loading) => (showLoadingSpinner = loading),
    onError: (error) => {
      if (!isCancelledError(error)) {
        handleError(error, $t('errors.cant_search_people'));
      }
    },
  });

  const cancel = () => {
    peopleSearch.cancel();
    void queryClient.cancelQueries({ queryKey: QueryKeys.searchPerson() });
  };

  onDestroy(cancel);

  const handleReset = () => {
    peopleSearch.reset();
    void queryClient.cancelQueries({ queryKey: QueryKeys.searchPerson() });
    onReset();
  };

  export async function searchPeople(force?: boolean, name?: string) {
    searchName = name ?? searchName;
    onSearch();
    if (searchName === '') {
      handleReset();
      return;
    }
    await peopleSearch.search(searchName, { force, withSharedSpaces, numberPeopleToSearch });
  }
</script>

{#if type === 'searchBar'}
  <SearchBar
    bind:name={searchName}
    {showLoadingSpinner}
    {placeholder}
    onReset={handleReset}
    onSearch={({ force = false }) => searchPeople(force)}
  />
{:else}
  <input
    class={inputClass}
    type="text"
    {placeholder}
    bind:value={searchName}
    oninput={() => searchPeople(false)}
    {@attach initInput}
  />
{/if}
