package de.opennoodle.gallery.feature.collections.albums

import androidx.compose.runtime.Immutable
import de.opennoodle.gallery.core.api.Album
import de.opennoodle.gallery.core.api.AlbumDetails
import de.opennoodle.gallery.core.api.AlbumLink
import de.opennoodle.gallery.core.api.AlbumOperation
import de.opennoodle.gallery.core.api.AlbumOrder
import de.opennoodle.gallery.core.api.AssetMutationsPort
import de.opennoodle.gallery.core.api.CollectionAccess
import de.opennoodle.gallery.core.api.CollectionChange
import de.opennoodle.gallery.core.api.CollectionContext
import de.opennoodle.gallery.core.api.CollectionResult
import de.opennoodle.gallery.core.api.CollectionsPort
import de.opennoodle.gallery.core.api.Mutation
import de.opennoodle.gallery.core.api.MutationResult
import de.opennoodle.gallery.core.api.SelectionFiles
import de.opennoodle.gallery.core.api.ServerList
import de.opennoodle.gallery.core.api.ServerListState
import de.opennoodle.gallery.core.api.ServerUser
import de.opennoodle.gallery.core.api.Space
import de.opennoodle.gallery.core.api.TimelinePort
import de.opennoodle.gallery.core.api.TimelineScope
import de.opennoodle.gallery.core.api.albumAccess
import de.opennoodle.gallery.core.api.hasActivity
import de.opennoodle.gallery.core.api.spacesToLinkTo
import de.opennoodle.gallery.core.model.AccountKey
import de.opennoodle.gallery.core.model.AppError
import de.opennoodle.gallery.core.model.Capability
import de.opennoodle.gallery.core.model.RemoteId
import de.opennoodle.gallery.feature.collections.ScopePhotos
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Deferred
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.flatMapLatest
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.onStart
import kotlinx.coroutines.flow.stateIn

@Immutable
class AlbumState(
  /** Null while it is read or on its way here, and when it is gone ([isRead]). */
  val details: AlbumDetails? = null,
  val isRead: Boolean = false,
  val context: CollectionContext = CollectionContext(null),
  /** The spaces it is linked to, which the server tells its owner only. */
  val links: ServerListState<List<AlbumLink>> = ServerListState(),
  /** Those it can still be linked to. */
  val spaces: List<Space> = emptyList(),
  /** Kioku: photos pinned to the top of this album. */
  val pinnedAssets: Set<RemoteId> = emptySet(),
  /** Kioku: Villa's sub-albums and nested folders (when viewing Villa or one of its sub-albums). */
  val villa: VillaTree? = null,
) {
  fun access(operation: AlbumOperation): CollectionAccess = albumAccess(operation, details?.album?.role, context)

  val hasActivity: Boolean get() = details?.album?.let(::hasActivity) == true

  val isOwner: Boolean get() = details?.album?.role == de.opennoodle.gallery.core.model.AlbumRole.Owner

  /** Kioku: whether this page is the owner's root `"Villa"` album. */
  val isVillaRoot: Boolean
    get() = details?.album?.let { a ->
      if (villa?.rootAlbumId != null) a.id == villa.rootAlbumId else isVillaRootAlbum(a, context)
    } == true

  /** Kioku: whether this album is a sub-album living inside Villa. */
  val inVillaSubAlbum: Boolean get() = details?.album?.let { !isVillaRoot && villa?.hasSubAlbum(it.id) == true } == true

  val canManageVilla: Boolean get() = canManageVillaSubAlbums(context)

  val canManageVillaFolders: Boolean get() = canManageVillaFolders(context)
}

/** The page of an album: what was synced of it, its photos, and what its members may change. */
@OptIn(ExperimentalCoroutinesApi::class)
class AlbumModel(
  scope: CoroutineScope,
  private val collections: CollectionsPort,
  private val mutations: AssetMutationsPort,
  timelines: TimelinePort,
  context: Flow<CollectionContext>,
  val album: RemoteId,
  account: () -> AccountKey? = { null },
  files: SelectionFiles? = null,
  /** A whole sync has come since the page was opened: an album that is not here now is gone, and not only on its way. */
  synced: Flow<Boolean> = flowOf(true),
  /** The album as its list had it, for its cover to stand at once while the page's own reads are still to come. */
  val known: Album? = null,
) {
  val photos = ScopePhotos(scope, timelines, TimelineScope.Album(album), account, files)

  private val details = combine(collections.album(album), synced) { details, synced -> details to (details != null || synced) }
    .onStart { emit(null to false) }

  private val links: Flow<ServerListState<List<AlbumLink>>> = combine(details, context) { (details, _), context ->
    details?.album?.role == de.opennoodle.gallery.core.model.AlbumRole.Owner && Capability.SpaceAlbums in context.capabilities
  }.distinctUntilChanged().flatMapLatest { owner -> if (owner) collections.lists.albumLinks(album).state else flowOf(ServerListState()) }

  private val spaces: Flow<List<Space>> = links.map { it.value != null }.distinctUntilChanged()
    .flatMapLatest { if (it) collections.spaces else flowOf(emptyList()) }.onStart { emit(emptyList()) }

  private val villaSpace: Flow<Space?> = context.map { it.isAdmin && it.viewer != null && Capability.SharedSpaces in it.capabilities }
    .distinctUntilChanged()
    .flatMapLatest { eligible ->
      if (!eligible) flowOf(null)
      else combine(collections.spaces, context) { all, ctx -> villaEngineSpace(all, ctx) }
    }
    .distinctUntilChanged { a, b -> a?.id == b?.id }

  private val villaTree: Flow<VillaTree?> = villaSpace.flatMapLatest { space ->
    if (space == null) flowOf(null)
    else combine(collections.spaceAlbums(space.id), collections.albums, details, context) { sa, allAlbums, (det, _), ctx ->
      val rootId = villaRootAlbumId(allAlbums, ctx) ?: det?.album?.takeIf { isVillaRootAlbum(it, ctx) }?.id
      VillaTree(space.id, rootId, sa.albums.filter { it.id != rootId }, sa.folders)
    }
  }.onStart { emit(null) }

  private val baseState = combine(details, context, links, spaces, collections.pinnedInAlbum(album)) { (details, isRead), context, links, spaces, pinned ->
    val linked = links.value.orEmpty().mapTo(HashSet()) { it.space }
    AlbumState(details, isRead, context, links, spacesToLinkTo(spaces, context).filter { it.id !in linked }, pinned)
  }

  val state: StateFlow<AlbumState> = combine(baseState, villaTree) { base, villa ->
    val filteredSpaces = if (villa == null) base.spaces else base.spaces.filter { it.id != villa.spaceId }
    AlbumState(base.details, base.isRead, base.context, base.links, filteredSpaces, base.pinnedAssets, villa)
  }.stateIn(scope, SharingStarted.WhileSubscribed(KEPT_MS), AlbumState())

  val users: ServerList<List<ServerUser>> get() = collections.lists.users

  fun edit(name: String, description: String, createdAt: Long? = null): Deferred<CollectionResult> =
    collections.start(CollectionChange.EditAlbum(album, name = name, description = description, createdAt = createdAt))

  fun order(order: AlbumOrder) = collections.start(CollectionChange.EditAlbum(album, order = order))

  fun activity(on: Boolean) = collections.start(CollectionChange.EditAlbum(album, isActivityEnabled = on))

  /** At the top of the list, or back among the others. */
  fun pin(pinned: Boolean) = collections.start(CollectionChange.EditAlbum(album, isPinned = pinned))

  fun delete() = collections.start(CollectionChange.DeleteAlbum(album))

  fun leave() = collections.start(CollectionChange.LeaveAlbum(album))

  fun addUsers(users: List<RemoteId>) = collections.start(CollectionChange.AddAlbumUsers(album, users))

  fun removeUser(user: RemoteId) = collections.start(CollectionChange.RemoveAlbumUser(album, user))

  fun link(space: RemoteId) = collections.start(CollectionChange.LinkAlbums(space, listOf(album)))

  fun unlink(space: RemoteId) = collections.start(CollectionChange.UnlinkAlbum(space, album))

  fun remove(assets: List<RemoteId>): Deferred<MutationResult> = mutations.start(Mutation.RemoveFromAlbum(album, assets))

  fun cover(asset: RemoteId): Deferred<MutationResult> = mutations.start(Mutation.SetAlbumCover(album, asset))

  /** Kioku: pin or unpin photos at the top of this album. */
  fun pinAssets(assets: List<RemoteId>, pinned: Boolean): Deferred<MutationResult> = mutations.start(Mutation.PinAlbumAssets(album, assets, pinned))

  private suspend fun ensureVillaSpace(): Pair<RemoteId?, CollectionResult?> {
    state.value.villa?.spaceId?.let { return it to null }
    val made = collections.start(CollectionChange.CreateSpace(VILLA_NAME, VILLA_SPACE_DESCRIPTION)).await()
    return made.created to if (made.created == null) made else null
  }

  /** Kioku: creates a new Villa sub-album at [folder] (or Villa root when null). */
  suspend fun createVillaSubAlbum(name: String, folder: RemoteId?): CollectionResult {
    val (spaceId, error) = ensureVillaSpace()
    if (spaceId == null) return error ?: CollectionResult(AppError.Unreachable)
    return collections.start(CollectionChange.CreateSpaceAlbum(spaceId, name.trim(), folder)).await()
  }

  /** Kioku: creates a new nested folder inside Villa at [parent] (or Villa root when null). */
  suspend fun createVillaFolder(name: String, parent: RemoteId?): CollectionResult {
    val (spaceId, error) = ensureVillaSpace()
    if (spaceId == null) return error ?: CollectionResult(AppError.Unreachable)
    return collections.start(CollectionChange.CreateFolder(spaceId, name.trim(), parent)).await()
  }

  fun renameVillaFolder(folder: RemoteId, name: String): Deferred<CollectionResult> =
    state.value.villa?.spaceId?.let { collections.start(CollectionChange.RenameFolder(it, folder, name.trim())) }
      ?: CompletableDeferred(CollectionResult(AppError.Gone))

  fun moveVillaFolder(folder: RemoteId, parent: RemoteId?): Deferred<CollectionResult> =
    state.value.villa?.spaceId?.let { collections.start(CollectionChange.MoveFolder(it, folder, parent)) }
      ?: CompletableDeferred(CollectionResult(AppError.Gone))

  fun deleteVillaFolder(folder: RemoteId): Deferred<CollectionResult> =
    state.value.villa?.spaceId?.let { collections.start(CollectionChange.DeleteFolder(it, folder)) }
      ?: CompletableDeferred(CollectionResult(AppError.Gone))

  fun moveVillaSubAlbum(subAlbum: RemoteId, folder: RemoteId?): Deferred<CollectionResult> =
    state.value.villa?.spaceId?.let { collections.start(CollectionChange.MoveSpaceAlbum(it, subAlbum, folder)) }
      ?: CompletableDeferred(CollectionResult(AppError.Gone))

  fun deleteVillaSubAlbum(subAlbum: RemoteId): Deferred<CollectionResult> =
    collections.start(CollectionChange.DeleteAlbum(subAlbum))

  private companion object {
    const val KEPT_MS = 5_000L
  }
}
