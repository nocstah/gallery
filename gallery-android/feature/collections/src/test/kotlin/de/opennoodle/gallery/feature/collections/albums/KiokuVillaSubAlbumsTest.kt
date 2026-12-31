package de.opennoodle.gallery.feature.collections.albums

import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.longClick
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTextReplacement
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.unit.dp
import androidx.test.ext.junit.runners.AndroidJUnit4
import de.opennoodle.gallery.core.api.Album
import de.opennoodle.gallery.core.api.AlbumFilter
import de.opennoodle.gallery.core.api.AlbumLink
import de.opennoodle.gallery.core.api.AlbumListSettings
import de.opennoodle.gallery.core.api.AlbumSortMode
import de.opennoodle.gallery.core.api.AssetFacts
import de.opennoodle.gallery.core.api.CollectionChange
import de.opennoodle.gallery.core.api.CollectionResult
import de.opennoodle.gallery.core.api.SpaceAlbums
import de.opennoodle.gallery.core.api.SpacePick
import de.opennoodle.gallery.core.api.SyncStatus
import de.opennoodle.gallery.core.api.TimelineScope
import de.opennoodle.gallery.core.api.TimelineState
import de.opennoodle.gallery.core.model.AlbumRole
import de.opennoodle.gallery.core.model.AssetRef
import de.opennoodle.gallery.core.model.RemoteId
import de.opennoodle.gallery.core.model.Route
import de.opennoodle.gallery.core.model.RowKey
import de.opennoodle.gallery.core.model.SpaceRole
import de.opennoodle.gallery.core.model.Tab
import de.opennoodle.gallery.core.rest.search.ListQuery
import de.opennoodle.gallery.core.rest.search.ListSearch
import de.opennoodle.gallery.core.rest.search.SearchedList
import de.opennoodle.gallery.feature.collections.FakeCollections
import de.opennoodle.gallery.feature.collections.FakeMutations
import de.opennoodle.gallery.feature.collections.FakeSettings
import de.opennoodle.gallery.feature.collections.FakeTimelines
import de.opennoodle.gallery.feature.collections.NoPictures
import de.opennoodle.gallery.feature.collections.PlainGrid
import de.opennoodle.gallery.feature.collections.Window
import de.opennoodle.gallery.feature.collections.album
import de.opennoodle.gallery.feature.collections.context
import de.opennoodle.gallery.feature.collections.details
import de.opennoodle.gallery.feature.collections.folder
import de.opennoodle.gallery.feature.collections.id
import de.opennoodle.gallery.feature.collections.pick.AddToChoices
import de.opennoodle.gallery.feature.collections.space
import de.opennoodle.gallery.feature.collections.spaceAlbum
import de.opennoodle.gallery.feature.collections.spaces.SpacesModel
import de.opennoodle.gallery.ui.design.shell.DockFold
import de.opennoodle.gallery.ui.design.shell.ShellRoom
import de.opennoodle.gallery.ui.design.shell.TabHost
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config

/**
 * Kioku: Villa sub-albums and nested folders on Android — shown inside Villa (both with root photos and inbox-zero),
 * navigable with breadcrumbs inside sub-albums, grouped cleanly in AlbumsTab while remaining searchable, and keeping
 * the internal `"Villa"` engine space out of SpacesTab, AlbumOptions, and AddToSheet.
 */
@OptIn(ExperimentalCoroutinesApi::class)
@RunWith(AndroidJUnit4::class)
@Config(qualifiers = "w800dp-h1280dp-mdpi")
class KiokuVillaSubAlbumsTest {
  @get:Rule val compose = createAndroidComposeRule<ComponentActivity>()

  private val collections = FakeCollections()
  private val mutations = FakeMutations()
  private val timelines = FakeTimelines()
  private val opened = ArrayList<Route>()
  private var left = 0

  private val villaSpaceId = id("VillaSpace")
  private val villaRoot = album("Villa", photos = 3)
  private val construction = album("Construction", photos = 5)
  private val electrical = album("Electrical", photos = 4)
  private val pool = album("Pool", photos = 2)
  private val alps = album("Alps", photos = 8)

  private fun seedVillaTree(includeRootAlbum: Boolean = true, rootPhotos: Int = 3) {
    val root = album("Villa", photos = rootPhotos)
    val villaSpace = de.opennoodle.gallery.core.api.Space(
      villaSpaceId, "Villa", VILLA_SPACE_DESCRIPTION, "blue", id("me"), null, null, true, true,
      de.opennoodle.gallery.feature.collections.NOW, de.opennoodle.gallery.feature.collections.NOW - 1000,
      de.opennoodle.gallery.feature.collections.NOW, emptyList(), 11, 4, emptyList(), SpaceRole.Owner, true,
    )
    collections.spaceList.value = listOf(villaSpace, space("Family", SpaceRole.Owner))
    collections.albumList.value = buildList {
      if (includeRootAlbum) add(root)
      add(construction)
      add(electrical)
      add(pool)
      add(alps)
    }
    collections.spaceAlbumList[villaSpaceId] = MutableStateFlow(
      SpaceAlbums(
        albums = listOf(
          // Include root Villa itself in links to prove it is never duplicated as a sub-album.
          spaceAlbum("Villa", "VillaSpace", folder = null, photos = rootPhotos),
          spaceAlbum("Construction", "VillaSpace", folder = null, photos = 5),
          spaceAlbum("Electrical", "VillaSpace", folder = "Renovation", photos = 4),
          spaceAlbum("Pool", "VillaSpace", folder = "Exterior", photos = 2),
        ),
        folders = listOf(
          folder("Renovation", parent = null),
          folder("Exterior", parent = "Renovation"),
          folder("EmptyFolder", parent = null),
        ),
      ),
    )
    collections.showAlbum(details(root, "me" to AlbumRole.Owner))
    collections.showAlbum(details(construction, "me" to AlbumRole.Owner))
    collections.showAlbum(details(electrical, "me" to AlbumRole.Owner))
    collections.showAlbum(details(pool, "me" to AlbumRole.Owner))
    collections.showAlbum(details(alps, "me" to AlbumRole.Owner))
    timelines.states[TimelineScope.Album(root.id)] = MutableStateFlow(TimelineState.Ready(FakeTimelines.snapshot(rootPhotos)))
  }

  private fun showAlbum(
    albumId: RemoteId,
    isAdmin: Boolean = true,
    online: Boolean = true,
    initialFolder: RemoteId? = null,
  ) {
    compose.setContent {
      Window {
        val scope = rememberCoroutineScope()
        val model = remember {
          AlbumModel(scope, collections, mutations, timelines, MutableStateFlow(context(online = online, isAdmin = isAdmin)), albumId)
        }
        AlbumPage(model, collections, PlainGrid, NoPictures, CollectionHooks({ opened += it }), initialFolder = initialFolder) { left++ }
      }
    }
    compose.waitForIdle()
  }

  @Test
  fun `Villa root shows sub-albums and nested folders shelf above photos and navigates cleanly`() {
    seedVillaTree(rootPhotos = 3)
    showAlbum(villaRoot.id)

    compose.onNodeWithTag("villa-subalbums-shelf").assertIsDisplayed()
    compose.onNodeWithTag("villa-folder:${id("Renovation")}").assertIsDisplayed()
    compose.onNodeWithTag("villa-folder:${id("EmptyFolder")}").assertIsDisplayed()
    compose.onNodeWithTag("villa-subalbum:${construction.id}").assertIsDisplayed()
    // Root Villa itself is never listed as a sub-album, and nested sub-albums stay inside their folders.
    compose.onAllNodesWithTag("villa-subalbum:${villaRoot.id}").assertCountEquals(0)
    compose.onAllNodesWithTag("villa-subalbum:${electrical.id}").assertCountEquals(0)

    // Tap root sub-album -> opens Route.Album(construction.id).
    compose.onNodeWithTag("villa-subalbum:${construction.id}").performClick()
    assertEquals(listOf<Route>(Route.Album(construction.id)), opened)

    // Drill into Renovation -> shows Exterior subfolder and Electrical sub-album with breadcrumb.
    compose.onNodeWithTag("villa-folder:${id("Renovation")}").performClick()
    compose.waitForIdle()
    compose.onNodeWithTag("villa-breadcrumb").assertIsDisplayed()
    compose.onNodeWithTag("villa-folder:${id("Exterior")}").assertIsDisplayed()
    compose.onNodeWithTag("villa-subalbum:${electrical.id}").assertIsDisplayed()
    compose.onAllNodesWithTag("villa-subalbum:${construction.id}").assertCountEquals(0)

    // Drill into nested Exterior -> shows Pool.
    compose.onNodeWithTag("villa-folder:${id("Exterior")}").performClick()
    compose.waitForIdle()
    compose.onNodeWithTag("villa-subalbum:${pool.id}").assertIsDisplayed()

    // Tap Back button -> steps up to Renovation without leaving Villa page.
    compose.onNodeWithTag("back").performClick()
    compose.waitForIdle()
    assertEquals(0, left)
    compose.onNodeWithTag("villa-subalbum:${electrical.id}").assertIsDisplayed()

    // Tap Villa root crumb -> jumps back to root.
    compose.onNodeWithTag("villa-crumb:root").performClick()
    compose.waitForIdle()
    compose.onNodeWithTag("villa-subalbum:${construction.id}").assertIsDisplayed()

    // Open empty folder -> displays quiet empty folder message.
    compose.onNodeWithTag("villa-folder:${id("EmptyFolder")}").performClick()
    compose.waitForIdle()
    compose.onNodeWithTag("villa-folder-empty").assertIsDisplayed()
  }

  @Test
  fun `Villa root with zero direct photos renders sub-albums grid instead of empty state`() {
    seedVillaTree(rootPhotos = 0)
    showAlbum(villaRoot.id)

    compose.onNodeWithTag("villa-subalbums-grid").assertIsDisplayed()
    compose.onAllNodesWithTag("album-empty").assertCountEquals(0)
    compose.onNodeWithTag("villa-folder:${id("Renovation")}").assertIsDisplayed()
    compose.onNodeWithTag("villa-subalbum:${construction.id}").assertIsDisplayed()

    // Tapping a sub-album opens it directly.
    compose.onNodeWithTag("villa-subalbum:${construction.id}").performClick()
    assertEquals(listOf<Route>(Route.Album(construction.id)), opened)
  }

  @Test
  fun `opening Villa with initialFolder lands directly inside that folder`() {
    seedVillaTree(rootPhotos = 3)
    showAlbum(villaRoot.id, initialFolder = id("Renovation"))

    compose.onNodeWithTag("villa-breadcrumb").assertIsDisplayed()
    compose.onNodeWithTag("villa-subalbum:${electrical.id}").assertIsDisplayed()
    compose.onAllNodesWithTag("villa-subalbum:${construction.id}").assertCountEquals(0)
  }

  @Test
  fun `Villa sub-album shows parent breadcrumb, supports moving folders, and hides engine space link`() {
    seedVillaTree(rootPhotos = 3)
    collections.links[pool.id] = de.opennoodle.gallery.feature.collections.FakeList(
      listOf(
        AlbumLink(villaSpaceId, "Villa", showsInSpace = true),
        AlbumLink(id("Family"), "Family", showsInSpace = true),
      ),
    )
    showAlbum(pool.id)

    compose.onNodeWithTag("villa-subalbum-breadcrumb").assertIsDisplayed()
    compose.onNodeWithTag("villa-crumb:root").assertIsDisplayed()
    compose.onNodeWithTag("villa-crumb:${id("Renovation")}").assertIsDisplayed()
    compose.onNodeWithTag("villa-crumb:${id("Exterior")}").assertIsDisplayed()

    // Tap Renovation crumb -> opens Villa root positioned at Renovation folder.
    compose.onNodeWithTag("villa-crumb:${id("Renovation")}").performClick()
    assertEquals(listOf<Route>(Route.Album(villaRoot.id, id("Renovation"))), opened)

    // Overflow menu offers Move to folder... and dispatches MoveSpaceAlbum.
    compose.onNodeWithTag("album-menu").performClick()
    compose.onNodeWithTag("menu-villa-move-folder").performClick()
    compose.waitForIdle()
    compose.onNodeWithTag("choice:villa-move:root").performClick()
    compose.waitForIdle()
    assertEquals(listOf<CollectionChange>(CollectionChange.MoveSpaceAlbum(villaSpaceId, pool.id, null)), collections.changes)

    // Link to space sheet hides the internal Villa engine space (and Family is already linked, leaving none).
    compose.onNodeWithTag("album-menu").performClick()
    compose.onNodeWithTag("menu-link-space").performClick()
    compose.waitForIdle()
    compose.onAllNodesWithTag("choose-space:$villaSpaceId").assertCountEquals(0)
    compose.onNodeWithTag("no-spaces").assertIsDisplayed()
  }

  @Test
  fun `AlbumOptions hides the internal Villa engine space while keeping real shared spaces`() {
    seedVillaTree(rootPhotos = 3)
    collections.links[pool.id] = de.opennoodle.gallery.feature.collections.FakeList(
      listOf(
        AlbumLink(villaSpaceId, "Villa", showsInSpace = true),
        AlbumLink(id("Family"), "Family", showsInSpace = true),
      ),
    )
    showAlbum(pool.id)

    compose.onNodeWithTag("album-menu").performClick()
    compose.onNodeWithTag("menu-options").performClick()
    compose.waitForIdle()
    compose.onNodeWithTag("linked:${id("Family")}").assertIsDisplayed()
    compose.onAllNodesWithTag("linked:$villaSpaceId").assertCountEquals(0)
  }

  @Test
  fun `creating sub-album and folder dispatches space mutations and opens new sub-album`() {
    seedVillaTree(rootPhotos = 3)
    collections.answer = { change ->
      when (change) {
        is CollectionChange.CreateSpaceAlbum -> CollectionResult(created = id("NewSub"))
        is CollectionChange.CreateFolder -> CollectionResult(created = id("NewFolder"))
        else -> CollectionResult()
      }
    }
    showAlbum(villaRoot.id, initialFolder = id("Renovation"))

    compose.onNodeWithTag("villa-new-subalbum").performClick()
    compose.onNodeWithTag("name").performTextReplacement("Plumbing")
    compose.onNodeWithTag("confirm").performClick()
    compose.waitForIdle()
    assertEquals(CollectionChange.CreateSpaceAlbum(villaSpaceId, "Plumbing", id("Renovation")), collections.changes[0])
    assertEquals(listOf<Route>(Route.Album(id("NewSub"))), opened)

    compose.onNodeWithTag("villa-new-folder").performClick()
    compose.onNodeWithTag("name").performTextReplacement("Lighting")
    compose.onNodeWithTag("confirm").performClick()
    compose.waitForIdle()
    assertEquals(CollectionChange.CreateFolder(villaSpaceId, "Lighting", id("Renovation")), collections.changes[1])
  }

  @Test
  fun `creating first Villa sub-album lazily creates the backing Villa space`() {
    val root = album("Villa", photos = 2)
    collections.albumList.value = listOf(root)
    collections.spaceList.value = emptyList()
    collections.showAlbum(details(root, "me" to AlbumRole.Owner))
    collections.answer = { change ->
      when (change) {
        is CollectionChange.CreateSpace -> CollectionResult(created = villaSpaceId)
        is CollectionChange.CreateSpaceAlbum -> CollectionResult(created = id("FirstSub"))
        else -> CollectionResult()
      }
    }
    showAlbum(root.id)

    compose.onNodeWithTag("album-menu").performClick()
    compose.onNodeWithTag("menu-villa-new-subalbum").performClick()
    compose.onNodeWithTag("name").performTextReplacement("Floorplan")
    compose.onNodeWithTag("confirm").performClick()
    compose.waitForIdle()
    assertEquals(
      listOf<CollectionChange>(
        CollectionChange.CreateSpace(VILLA_NAME, VILLA_SPACE_DESCRIPTION),
        CollectionChange.CreateSpaceAlbum(villaSpaceId, "Floorplan", null),
      ),
      collections.changes,
    )
    assertEquals(listOf<Route>(Route.Album(id("FirstSub"))), opened)
  }

  @Test
  fun `long-pressing folder and sub-album cards exposes rename, move, and delete actions`() {
    seedVillaTree(rootPhotos = 3)
    showAlbum(villaRoot.id)

    // Rename folder.
    compose.onNodeWithTag("villa-folder:${id("Renovation")}").performTouchInput { longClick() }
    compose.onNodeWithTag("villa-folder-rename").performClick()
    compose.onNodeWithTag("name").performTextReplacement("Remodel")
    compose.onNodeWithTag("confirm").performClick()
    compose.waitForIdle()
    assertEquals(CollectionChange.RenameFolder(villaSpaceId, id("Renovation"), "Remodel"), collections.changes.last())

    // Move sub-album into Renovation.
    compose.onNodeWithTag("villa-subalbum:${construction.id}").performTouchInput { longClick() }
    compose.onNodeWithTag("villa-subalbum-move").performClick()
    compose.onNodeWithTag("choice:villa-move:${id("Renovation")}").performClick()
    compose.waitForIdle()
    assertEquals(CollectionChange.MoveSpaceAlbum(villaSpaceId, construction.id, id("Renovation")), collections.changes.last())

    // Delete sub-album after confirmation.
    compose.onNodeWithTag("villa-subalbum:${construction.id}").performTouchInput { longClick() }
    compose.onNodeWithTag("villa-subalbum-delete").performClick()
    compose.onNodeWithTag("confirm").performClick()
    compose.waitForIdle()
    assertEquals(CollectionChange.DeleteAlbum(construction.id), collections.changes.last())

    // Delete folder after confirmation.
    compose.onNodeWithTag("villa-folder:${id("EmptyFolder")}").performTouchInput { longClick() }
    compose.onNodeWithTag("villa-folder-delete").performClick()
    compose.onNodeWithTag("confirm").performClick()
    compose.waitForIdle()
    assertEquals(CollectionChange.DeleteFolder(villaSpaceId, id("EmptyFolder")), collections.changes.last())
  }

  @Test
  fun `offline Villa still shows synced sub-albums and folders without edit controls`() {
    seedVillaTree(rootPhotos = 3)
    showAlbum(villaRoot.id, online = false)

    compose.onNodeWithTag("villa-subalbums-shelf").assertIsDisplayed()
    compose.onNodeWithTag("villa-subalbum:${construction.id}").assertIsDisplayed()
    compose.onAllNodesWithTag("villa-new-subalbum").assertCountEquals(0)
    compose.onAllNodesWithTag("villa-new-folder").assertCountEquals(0)

    compose.onNodeWithTag("villa-subalbum:${construction.id}").performClick()
    assertEquals(listOf<Route>(Route.Album(construction.id)), opened)
  }

  @Test
  fun `non-admin Villa album is completely unaffected`() {
    seedVillaTree(rootPhotos = 3)
    showAlbum(villaRoot.id, isAdmin = false)
    compose.onAllNodesWithTag("villa-subalbums-shelf").assertCountEquals(0)
  }

  @Test
  fun `non-Villa regular album is completely unaffected`() {
    seedVillaTree(rootPhotos = 3)
    showAlbum(alps.id, isAdmin = true)
    compose.onAllNodesWithTag("villa-subalbums-shelf").assertCountEquals(0)
    compose.onAllNodesWithTag("villa-subalbum-breadcrumb").assertCountEquals(0)
  }

  @Test
  fun `AlbumsModel groups Villa sub-albums under Villa while browsing and surfaces them during search`() = runTest(UnconfinedTestDispatcher()) {
    seedVillaTree(rootPhotos = 3)
    val model = AlbumsModel(backgroundScope, collections, FakeSettings(), MutableStateFlow(context(isAdmin = true)), MutableStateFlow(SyncStatus(completedAt = 1))) {}
    backgroundScope.launch { model.state.collect { } }
    val state = model.state.value

    // Browsing: Villa + Alps only (Construction, Electrical, Pool grouped inside Villa).
    assertEquals(listOf("Alps", "Villa"), state.shown(ListQuery(), AlbumFilter.All).map { it.name }.sorted())
    assertEquals(villaRoot.id, state.villaRootId)
    assertEquals(3, state.villaSubAlbumCount)
    assertEquals(11, state.villaSubAlbumPhotos)
    assertEquals("Villa › Renovation › Exterior", state.villaSubAlbumPaths[pool.id])

    // Searching: Villa sub-albums ARE returned directly.
    assertEquals(listOf("Pool"), state.shown(ListQuery("pool"), AlbumFilter.All).map { it.name })
    assertEquals(listOf("Construction"), state.shown(ListQuery("constr"), AlbumFilter.All).map { it.name })
  }

  @Test
  fun `AlbumsScreen displays Villa sub-album summary and search path`() {
    seedVillaTree(rootPhotos = 3)
    val search = ListSearch()
    val host = TabHost(Tab.Albums, DockFold(1f)).apply {
      room = ShellRoom(96.dp, 120.dp)
      isShown = true
    }
    val state = AlbumsState(
      listOf(villaRoot, construction, pool, alps),
      AlbumListSettings(AlbumSortMode.Title),
      context(isAdmin = true),
      villaRootId = villaRoot.id,
      villaSubAlbumIds = setOf(construction.id, pool.id),
      villaSubAlbumCount = 2,
      villaSubAlbumPhotos = 7,
      villaSubAlbumPaths = mapOf(construction.id to "Villa", pool.id to "Villa › Renovation › Exterior"),
    )
    compose.setContent {
      Window {
        Column {
          Row { host.actions?.invoke(this) }
          AlbumsScreen(
            state, NoPictures, host,
            object : AlbumsActions {
              override fun open(album: RemoteId) { opened += Route.Album(album) }
              override fun sort(mode: AlbumSortMode) = Unit
              override fun toggleView() = Unit
              override suspend fun refresh() = Unit
              override fun delete(album: Album) = Unit
            },
            search = search,
          )
        }
      }
    }
    compose.waitForIdle()
    compose.onNodeWithText("10 photos · 2 albums").assertIsDisplayed()
    compose.onAllNodesWithTag("album:${pool.id}").assertCountEquals(0)

    // Searching reveals Pool with its Villa folder trail.
    compose.runOnIdle {
      search.follow(SearchedList.Albums)
      search.set(ListQuery("pool"))
    }
    compose.waitForIdle()
    compose.onNodeWithTag("album:${pool.id}").assertIsDisplayed()
    compose.onNodeWithText("2 photos · Villa › Renovation › Exterior").assertIsDisplayed()
  }

  @Test
  fun `SpacesModel and AddToChoices hide Villa engine space for admin only when Villa root exists`() = runTest(UnconfinedTestDispatcher()) {
    seedVillaTree(includeRootAlbum = true)
    val spacesModel = SpacesModel(backgroundScope, collections, FakeSettings(), MutableStateFlow(context(isAdmin = true)), MutableStateFlow(SyncStatus(completedAt = 1))) {}
    backgroundScope.launch { spacesModel.state.collect { } }
    assertEquals(listOf("Family"), spacesModel.state.value.spaces!!.map { it.name })

    // AddToChoices hides the Villa engine space while keeping real spaces and all Villa sub-albums.
    val photo = AssetFacts(AssetRef(RowKey(1, 1), RemoteId(2, 1)), id("me"))
    val choices = AddToChoices.of(listOf(photo), collections.albumList.value!!, collections.spaceList.value!!, context(isAdmin = true), SpacePick.AllOrNothing)
    assertEquals(listOf("Family"), choices.spaces!!.map { it.name })
    assertEquals(setOf("Villa", "Construction", "Electrical", "Pool", "Alps"), choices.albums.mapTo(HashSet()) { it.name })

    // Non-admin still sees a space named Villa.
    val nonAdminChoices = AddToChoices.of(listOf(photo), collections.albumList.value!!, collections.spaceList.value!!, context(isAdmin = false), SpacePick.AllOrNothing)
    assertEquals(listOf("Family", "Villa"), nonAdminChoices.spaces!!.map { it.name })
    assertNull(villaEngineSpace(collections.spaceList.value!!, context(isAdmin = false)))

    // Safeguard: if Villa root album is absent, neither AlbumsModel nor SpacesModel hides anything.
    seedVillaTree(includeRootAlbum = false)
    val orphanSpaces = SpacesModel(backgroundScope, collections, FakeSettings(), MutableStateFlow(context(isAdmin = true)), MutableStateFlow(SyncStatus(completedAt = 1))) {}
    backgroundScope.launch { orphanSpaces.state.collect { } }
    assertEquals(listOf("Family", "Villa"), orphanSpaces.state.value.spaces!!.map { it.name }.sorted())

    val orphanAlbums = AlbumsModel(backgroundScope, collections, FakeSettings(), MutableStateFlow(context(isAdmin = true)), MutableStateFlow(SyncStatus(completedAt = 1))) {}
    backgroundScope.launch { orphanAlbums.state.collect { } }
    assertEquals(setOf("Construction", "Electrical", "Pool", "Alps"), orphanAlbums.state.value.shown(ListQuery(), AlbumFilter.All).mapTo(HashSet()) { it.name })
  }
}
