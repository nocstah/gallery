<script lang="ts">
  import RecentSpaces from '#lib/components/shared-components/side-bar/recent-spaces.svelte';
  import SharedLinksRow from '#lib/components/shared-components/side-bar/shared-links-row.svelte';
  import AlbumsTree from '#lib/components/sidebar/albums-tree.svelte';
  import NewAlbumDrop from '#lib/components/sidebar/new-album-drop.svelte';
  import PinnedAlbums from '#lib/components/sidebar/pinned-albums.svelte';
  import NavbarGroup from '#lib/components/sidebar/sidebar-nav-group.svelte';
  import NavbarItem from '#lib/components/sidebar/sidebar-nav-item.svelte';
  import Sidebar from '#lib/components/sidebar/sidebar-shell.svelte';
  import VillaTree from '#lib/components/sidebar/villa-tree.svelte';
  import { vaultEdition } from '#lib/gallery/edition.ts';
  import LibrariesNav from '#lib/gallery/libraries/LibrariesNav.svelte';
  import { curatorOffers } from '#lib/gallery/libraries/library-context.svelte.ts';
  import BottomInfo from '#lib/gallery/sidebar/SidebarBottomInfo.svelte';
  import { recentSpacesDropdown } from '#lib/gallery/stores/preferences.store.ts';
  import VaultsNav from '#lib/gallery/vaults/VaultsNav.svelte';
  import { villaFolders } from '#lib/managers/album-folders.svelte.ts';
  import { authManager } from '#lib/managers/auth-manager.svelte.ts';
  import {
    isVillaSubAlbum,
    offeredSpecialAlbums,
    resolveSpecialAlbums,
    specialAlbums,
    villaManager,
    villaTotalCount,
  } from '#lib/managers/special-albums.svelte.ts';
  import { createPreloadedQuery } from '#lib/queries/client.ts';
  import { getUserConfigQuery } from '#lib/queries/config-user.query.ts';
  import { Route } from '#lib/route.ts';
  import { pinnedAlbums } from '#lib/stores/pinned-albums.svelte.ts';
  import { recentAlbumsDropdown, villaTreeDropdown } from '#lib/stores/preferences.store.ts';
  import { sidebarModeStore } from '#lib/stores/sidebar-mode.svelte.ts';
  import { sidebarRowsHidden } from '#lib/stores/sidebar-rows.ts';
  import { showSidebarRowMenu } from '#lib/utils/sidebar-row-menu.ts';
  import {
    mdiAccount,
    mdiAccountOutline,
    mdiArchiveArrowDown,
    mdiArchiveArrowDownOutline,
    mdiCards,
    mdiCardsOutline,
    mdiChat,
    mdiChatOutline,
    mdiCompass,
    mdiCompassOutline,
    mdiDatabaseImportOutline,
    mdiFolderOutline,
    mdiHeart,
    mdiHeartOutline,
    mdiImageAlbum,
    mdiImageMultiple,
    mdiImageMultipleOutline,
    mdiInbox,
    mdiInboxOutline,
    mdiLock,
    mdiLockOutline,
    mdiMap,
    mdiMapMarker,
    mdiMapMarkerOutline,
    mdiMapOutline,
    mdiShareVariant,
    mdiShareVariantOutline,
    mdiTagMultipleOutline,
    mdiTelevisionPlay,
    mdiToolbox,
    mdiToolboxOutline,
    mdiTrashCan,
    mdiTrashCanOutline,
    mdiUploadOutline,
    mdiViewDashboard,
    mdiViewDashboardOutline,
  } from '@mdi/js';
  import { onMount } from 'svelte';
  import { t } from 'svelte-i18n';
  import { fly } from 'svelte/transition';
  import { page } from '$app/state';

  const query = createPreloadedQuery(getUserConfigQuery);
  const config = $derived(query.data);

  const collapsed = $derived(sidebarModeStore.layout === 'rail' && !sidebarModeStore.railExpanded);

  // Local Omarchy layer: the special albums are looked up wherever the sidebar is drawn (once per page load), so an
  // error page's sidebar, outside the user pages' layout, shows To do, Villa and QR with their counts, not as albums
  onMount(resolveSpecialAlbums);

  // Local Omarchy layer: the owner's tools (the command center, Curator's inbox and chat, Utilities, Import) show for
  // the owner only, the server's admin ("Owner tools only for me"); a family account sees the library and what is
  // shared, and those pages send it to Photos (their loaders: authenticate's admin)
  const ownerTools = $derived(authManager.authenticated && authManager.user.isAdmin);

  // Local Omarchy layer: a pinned album on screen lights its row under Pinned, not Albums
  const pinnedOnScreen = () => {
    const id = /^\/albums\/([^/]+)/.exec(page.url.pathname)?.[1];
    return !!id && pinnedAlbums.has(id);
  };

  const currentAlbumId = $derived(/^\/albums\/([^/]+)/.exec(page.url.pathname)?.[1] ?? null);
  const villaHasChildren = $derived(
    villaFolders.folders.length > 0 || villaFolders.linked.some(({ id }) => !villaManager.isAlbum(id)),
  );
  const villaActive = () => {
    const onRoot = page.url.pathname === villaManager.route || villaManager.isAlbumPath(page.url.pathname);
    if (onRoot) {
      return !villaHasChildren || !$villaTreeDropdown || collapsed || !page.url.searchParams.get('folder');
    }
    return isVillaSubAlbum(currentAlbumId) && !pinnedOnScreen() && (!$villaTreeDropdown || collapsed);
  };
</script>

<!-- Local Omarchy layer: the rows in four groups, each headed as Library is: Browse (the views to wander in), Pinned and
     Library (what the library holds), Manage (the owner's tools, the owner's only) and Hidden and deleted (where photos
     go out of sight) at the end. One "Library" had headed fifteen rows of the library, the owner's tools and the bins
     alike, and the first six had none. Manage and Hidden and deleted fold away under their heading (remembered per
     browser, open until folded): with every group open, Trash stood below the AORUS's fold -->
<Sidebar ariaLabel={$t('primary')}>
  <NavbarGroup title={$t('sidebar_browse')} first />

  <NavbarItem title={$t('photos')} href={Route.photos()} icon={mdiImageMultipleOutline} activeIcon={mdiImageMultiple} />

  <!-- Local Omarchy layer: a compass, since the bar's Search button already uses the magnifier -->
  <NavbarItem title={$t('explore')} href={Route.explore()} icon={mdiCompassOutline} activeIcon={mdiCompass} />

  {#if config.map.enabled}
    <NavbarItem title={$t('map')} href={Route.map()} icon={mdiMapOutline} activeIcon={mdiMap} />
  {/if}

  <!-- Local Omarchy layer: Places, the cities with the most photos first (routes/(user)/places), after the Map; only
       Explore's View all had led there -->
  <NavbarItem title={$t('places')} href={Route.places()} icon={mdiMapMarkerOutline} activeIcon={mdiMapMarker} />

  {#if authManager.preferences.memories.enabled && authManager.preferences.memories.sidebarWeb}
    <NavbarItem title={$t('memories')} href={Route.memories()} icon={mdiCardsOutline} activeIcon={mdiCards} />
  {/if}

  <!-- Local Omarchy layer: Room, the archive across the room, full screen without the shell (components/room): today's
       memories, then the albums Curator keeps for the TV -->
  <NavbarItem title={$t('room')} href={Route.room()} icon={mdiTelevisionPlay} />

  <!-- Local Omarchy layer: People is always in Browse while the People feature is on, unless hidden in this browser
       (its right-click menu, or Settings > Features: stores/sidebar-rows). Upstream showed it only with
       people.sidebarWeb, off by default, so a family on a phone never found it in the drawer -->
  {#if authManager.preferences.people.enabled && !$sidebarRowsHidden.people}
    <NavbarItem
      title={$t('people')}
      href={Route.people()}
      icon={mdiAccountOutline}
      activeIcon={mdiAccount}
      menu={(event) => void showSidebarRowMenu(event, 'people', $t('sidebar_people_hidden'))}
    />
  {/if}

  <!-- Local Omarchy layer: the albums pinned to the sidebar, first after the views as the Mac puts Pinned, and above
       Library so a long Albums tree never pushes them out of sight (components/sidebar/pinned-albums) -->
  <PinnedAlbums />

  <NavbarGroup title={$t('library')} size="tiny" />

  <NavbarItem title={$t('favorites')} href={Route.favorites()} icon={mdiHeartOutline} activeIcon={mdiHeart} />

  <!-- Local Omarchy layer: the special albums, photos kept out of Photos (To do, Villa, QR: managers/special-albums),
       with how many each holds; Villa also expands into its sub-albums and folders (components/sidebar/villa-tree) once
       any exist. Photos carried to one move there, as its key moves them (managers/sidebar-drop) -->
  {#each offeredSpecialAlbums() as special (special.key)}
    {#if special === villaManager && villaHasChildren}
      <NavbarItem
        title={$t(special.words.label)}
        href={special.route}
        isActive={villaActive}
        icon={special.icon}
        activeIcon={special.activeIcon}
        count={villaTotalCount()}
        drop={{ kind: 'special', special, name: $t(special.words.label) }}
        bind:expanded={$villaTreeDropdown}
      >
        {#snippet items()}
          <span in:fly={{ y: -20 }} class="hidden md:block">
            <VillaTree />
          </span>
        {/snippet}
      </NavbarItem>
    {:else}
      <NavbarItem
        title={$t(special.words.label)}
        href={special.route}
        isActive={() => page.url.pathname === special.route || special.isAlbumPath(page.url.pathname)}
        icon={special.icon}
        activeIcon={special.activeIcon}
        count={special === villaManager ? villaTotalCount() : special.count}
        drop={{ kind: 'special', special, name: $t(special.words.label) }}
      />
    {/if}
  {/each}

  <!-- Local Omarchy layer: Albums opens into the albums' tree (folders and albums, like the Mac's My Albums), whose
       rows light the folder or album on screen; Albums itself is lit at the top of the Albums page, or for any album
       while its tree is closed -->
  <NavbarItem
    title={$t('albums')}
    href={Route.albums()}
    isActive={() =>
      page.url.pathname.startsWith(Route.albums()) &&
      specialAlbums.every((special) => !special.isAlbumPath(page.url.pathname)) &&
      !isVillaSubAlbum(currentAlbumId) &&
      !pinnedOnScreen() &&
      (!$recentAlbumsDropdown ||
        collapsed ||
        (page.url.pathname === Route.albums() && !page.url.searchParams.get('folder')))}
    icon={{ icon: mdiImageAlbum, flipped: true }}
    bind:expanded={$recentAlbumsDropdown}
  >
    {#snippet items()}
      <span in:fly={{ y: -20 }} class="hidden md:block">
        <AlbumsTree />
      </span>
    {/snippet}
  </NavbarItem>

  <!-- Local Omarchy layer (plan A, "Let's go with A"): one Shared section beside Albums, as the Mac keeps Shared Albums
       beside My Albums. It opens the Shared page (shared albums, Spaces, partners) and holds the Spaces (Library
       excepted: it is the Albums tree's engine), each opening into its own folder tree, then the public links. It
       replaces the separate Spaces, Sharing and Shared links rows; the share arrow, as in Ctrl+K. -->
  {#if !vaultEdition()}
    <NavbarItem
      title={$t('shared')}
      href={Route.sharing()}
      isActive={() => page.url.pathname === Route.sharing() || page.url.pathname === Route.spaces()}
      icon={mdiShareVariantOutline}
      activeIcon={mdiShareVariant}
      bind:expanded={$recentSpacesDropdown}
    >
      {#snippet items()}
        <span in:fly={{ y: -20 }} class="hidden flex-col gap-0.5 pt-0.5 md:flex">
          <RecentSpaces />
          <SharedLinksRow />
        </span>
      {/snippet}
    </NavbarItem>
  {/if}

  {#if authManager.preferences.tags.enabled && authManager.preferences.tags.sidebarWeb}
    <NavbarItem title={$t('tags')} href={Route.tags()} icon={{ icon: mdiTagMultipleOutline, flipped: true }} />
  {/if}

  {#if authManager.preferences.recentlyAdded.sidebarWeb}
    <NavbarItem
      title={$t('recently_added')}
      href={Route.recentlyAdded()}
      icon={{ icon: mdiUploadOutline, flipped: true }}
    />
  {/if}

  {#if authManager.preferences.folders.enabled && authManager.preferences.folders.sidebarWeb}
    <NavbarItem title={$t('folders')} href={Route.folders()} icon={{ icon: mdiFolderOutline, flipped: true }} />
  {/if}

  {#if ownerTools}
    <NavbarGroup
      title={$t('sidebar_manage')}
      collapse="manage"
      holds={['/command', '/inbox', '/chat', Route.utilities(), Route.import()]}
    >
      <!-- Local Omarchy layer: Curator's pages, which a vault's Gallery leaves out (gallery/edition), as does a library
           without a Curator of its own, and one whose Curator does not offer what a page is for (gallery/libraries) -->
      {#if !vaultEdition() && curatorOffers('inbox')}
        <!-- Local Omarchy layer: the command center, everything about the library on one screen (routes/(user)/command) -->
        <NavbarItem
          title={$t('command_title')}
          href="/command"
          icon={mdiViewDashboardOutline}
          activeIcon={mdiViewDashboard}
        />

        <!-- Local Omarchy layer: Curator's suggestions wait here for review (routes/(user)/inbox) -->
        <NavbarItem title={$t('ai_inbox')} href="/inbox" icon={mdiInboxOutline} activeIcon={mdiInbox} />
      {/if}

      {#if !vaultEdition() && curatorOffers('chat')}
        <!-- Local Omarchy layer: a conversation with Curator's local model about the library (routes/(user)/chat) -->
        <NavbarItem title={$t('chat_title')} href="/chat" icon={mdiChatOutline} activeIcon={mdiChat} />
      {/if}

      <NavbarItem title={$t('utilities')} href={Route.utilities()} icon={mdiToolboxOutline} activeIcon={mdiToolbox} />

      <NavbarItem title={$t('import')} href={Route.import()} icon={mdiDatabaseImportOutline} />
    </NavbarGroup>
  {/if}

  <NavbarGroup
    title={$t('sidebar_hidden_deleted')}
    collapse="hidden-deleted"
    holds={[Route.archive(), Route.locked(), Route.trash()]}
  >
    <NavbarItem
      title={$t('archive')}
      href={Route.archive()}
      icon={mdiArchiveArrowDownOutline}
      activeIcon={mdiArchiveArrowDown}
    />

    {#if !vaultEdition()}
      <NavbarItem title={$t('locked_folder')} href={Route.locked()} icon={mdiLockOutline} activeIcon={mdiLock} />
    {/if}
    <VaultsNav />

    {#if config.trash.enabled}
      <NavbarItem title={$t('trash')} href={Route.trash()} icon={mdiTrashCanOutline} activeIcon={mdiTrashCan} />
    {/if}
  </NavbarGroup>

  <!-- Local Omarchy layer: the Libraries switcher, after the Vaults launcher's group (gallery/libraries) -->
  <LibrariesNav />

  <BottomInfo />

  <!-- Local Omarchy layer: New album, at the sidebar's foot while photos are carried (managers/sidebar-drop) -->
  <NewAlbumDrop />
</Sidebar>
