package de.opennoodle.gallery.feature.collections.albums

import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.GridItemSpan
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.RectangleShape
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.CustomAccessibilityAction
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.customActions
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import de.opennoodle.gallery.core.api.Album
import de.opennoodle.gallery.core.api.CollectionContext
import de.opennoodle.gallery.core.api.Space
import de.opennoodle.gallery.core.api.SpaceAlbum
import de.opennoodle.gallery.core.api.SpaceFolder
import de.opennoodle.gallery.core.api.SpaceFolders
import de.opennoodle.gallery.core.model.AlbumRole
import de.opennoodle.gallery.core.model.Capability
import de.opennoodle.gallery.core.model.RemoteId
import de.opennoodle.gallery.feature.collections.BarIcon
import de.opennoodle.gallery.feature.collections.CollectionIcons
import de.opennoodle.gallery.feature.collections.CollectionPictures
import de.opennoodle.gallery.feature.collections.DangerEntry
import de.opennoodle.gallery.feature.collections.MenuEntry
import de.opennoodle.gallery.feature.collections.ResourceIds
import de.opennoodle.gallery.feature.collections.Thumbnail
import de.opennoodle.gallery.feature.collections.spaces.folderText
import de.opennoodle.gallery.ui.design.components.ChoiceSheet
import de.opennoodle.gallery.ui.design.components.Confirm
import de.opennoodle.gallery.ui.design.components.Icons
import de.opennoodle.gallery.ui.design.strings.LocalStrings
import de.opennoodle.gallery.ui.design.strings.S
import de.opennoodle.gallery.ui.design.strings.tr
import de.opennoodle.gallery.ui.design.theme.OnPhoto
import kotlinx.coroutines.launch

/** Kioku: the owner's special album and backing personal Space that hold Villa's sub-albums and nested folders. */
internal const val VILLA_NAME = "Villa"
internal const val VILLA_SPACE_DESCRIPTION = "Sub-albums and folders inside Villa"

/**
 * Kioku: finds the owner's personal `"Villa"` engine space (`VILLA_SPACE` / `isVillaSpace` on web).
 * Returns null for non-admins so a family member's regular shared space named `"Villa"` is never hijacked.
 */
internal fun villaEngineSpace(spaces: List<Space>, context: CollectionContext): Space? {
  val viewer = context.viewer ?: return null
  if (!context.isAdmin) return null
  return spaces
    .filter { it.name == VILLA_NAME && it.createdBy == viewer }
    .minWithOrNull(compareBy<Space> { it.createdAt }.thenBy { it.id.toString() })
}

/** Kioku: finds the owner's root `"Villa"` album ID (oldest if duplicates exist). */
internal fun villaRootAlbumId(albums: List<Album>, context: CollectionContext): RemoteId? {
  if (!context.isAdmin) return null
  return albums
    .filter { it.name == VILLA_NAME && it.role == AlbumRole.Owner }
    .minWithOrNull(compareBy<Album> { it.createdAt }.thenBy { it.id.toString() })
    ?.id
}

/** Whether [album] is the owner's root `"Villa"` album. */
internal fun isVillaRootAlbum(album: Album?, context: CollectionContext): Boolean =
  context.isAdmin && album != null && album.name == VILLA_NAME && album.role == AlbumRole.Owner

/**
 * Kioku: Villa's sub-albums and nested folders, synced offline from the owner's personal `"Villa"` engine space.
 */
@Immutable
class VillaTree(
  val spaceId: RemoteId,
  /** Root Villa album ID, when known (for breadcrumb navigation back to Villa). */
  val rootAlbumId: RemoteId?,
  /** Sub-albums inside Villa (always excluding the root Villa album itself). */
  val subAlbums: List<SpaceAlbum>,
  val folders: List<SpaceFolder>,
) {
  val spaceFolders: SpaceFolders = SpaceFolders(folders, subAlbums)

  fun hasSubAlbum(albumId: RemoteId): Boolean = subAlbums.any { it.id == albumId }

  fun folderOfSubAlbum(albumId: RemoteId): RemoteId? {
    val folderId = subAlbums.firstOrNull { it.id == albumId }?.folder ?: return null
    return folderId.takeIf { spaceFolders[it] != null }
  }

  fun pathForSubAlbum(albumId: RemoteId): List<SpaceFolder> = spaceFolders.path(folderOfSubAlbum(albumId))

  /** Total photos across all Villa sub-albums (excluding the root Villa inbox). */
  val subAlbumPhotos: Int get() = subAlbums.sumOf { it.photos }

  /** First available cover photo among Villa sub-albums, for fallback when root Villa has no direct photos. */
  val fallbackCover: RemoteId?
    get() = subAlbums.sortedWith(BY_ALBUM_NAME).firstNotNullOfOrNull { it.cover?.ref?.remote }

  val isNotEmpty: Boolean get() = subAlbums.isNotEmpty() || folders.isNotEmpty()

  companion object {
    internal val BY_FOLDER_NAME = compareBy<SpaceFolder>({ it.name.lowercase() }, { it.id.toString() })
    internal val BY_ALBUM_NAME = compareBy<SpaceAlbum>({ it.name.lowercase() }, { it.id.toString() })
  }
}

/** Dialog / sheet actions for managing Villa sub-albums and nested folders on Android. */
internal sealed interface VillaAsk {
  data object NewSubAlbum : VillaAsk
  data object NewFolder : VillaAsk
  data class RenameFolder(val folderId: String) : VillaAsk
  data class MoveFolder(val folderId: String) : VillaAsk
  data class DeleteFolder(val folderId: String) : VillaAsk
  data class MoveSubAlbum(val albumId: String) : VillaAsk
  data class DeleteSubAlbum(val albumId: String) : VillaAsk
}

internal fun canManageVillaSubAlbums(context: CollectionContext): Boolean =
  context.isAdmin && context.viewer != null && context.isOnline && !context.policy.readOnly && Capability.SpaceAlbums in context.capabilities

internal fun canManageVillaFolders(context: CollectionContext): Boolean =
  canManageVillaSubAlbums(context) && Capability.SpaceAlbumFolders in context.capabilities

/**
 * Horizontal shelf of Villa's sub-albums and nested folders, rendered directly under Villa's hero cover
 * above its photos (matching [de.opennoodle.gallery.feature.collections.spaces.SpacePage]'s album shelf).
 */
@Composable
internal fun VillaSubAlbumsShelf(
  tree: VillaTree,
  activeFolder: RemoteId?,
  canManage: Boolean,
  canManageFolders: Boolean,
  pictures: CollectionPictures,
  onOpenFolder: (RemoteId?) -> Unit,
  onOpenSubAlbum: (RemoteId) -> Unit,
  onAsk: (VillaAsk) -> Unit,
) {
  val contents = remember(tree, activeFolder) { tree.spaceFolders.contents(activeFolder) }
  val subfolders = remember(contents) { contents.folders.sortedWith(VillaTree.BY_FOLDER_NAME) }
  val subalbums = remember(contents) { contents.albums.sortedWith(VillaTree.BY_ALBUM_NAME) }
  val path = remember(tree, activeFolder) { tree.spaceFolders.path(activeFolder) }
  val totalHere = subfolders.size + subalbums.size

  Column(Modifier.fillMaxWidth().padding(top = 8.dp, bottom = 10.dp).testTag("villa-subalbums-shelf"), Arrangement.spacedBy(6.dp)) {
    VillaSectionBar(activeFolder, path, totalHere, canManage, canManageFolders, onOpenFolder, onAsk)
    if (totalHere == 0) {
      Text(
        tr(S.villa_folder_empty),
        Modifier.padding(horizontal = 18.dp, vertical = 10.dp).testTag("villa-folder-empty"),
        style = MaterialTheme.typography.bodyMedium,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
      )
    } else {
      LazyRow(contentPadding = PaddingValues(horizontal = 18.dp), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        items(subfolders, { "folder:${it.id}" }) { folder ->
          val summary = tree.spaceFolders.summary(folder.id)
          VillaFolderCard(
            folder, summary.albums, summary.previews.mapNotNull { it.cover?.ref?.remote }, pictures, canManageFolders,
            Modifier.width(SHELF_TILE),
            onOpen = { onOpenFolder(folder.id) },
            onAsk = onAsk,
          )
        }
        items(subalbums, { "subalbum:${it.id}" }) { sub ->
          VillaSubAlbumCard(
            sub, pictures, canManage, canManageFolders,
            Modifier.width(SHELF_TILE),
            onOpen = { onOpenSubAlbum(sub.id) },
            onAsk = onAsk,
          )
        }
      }
    }
  }
}

/**
 * Full-height scrollable 2-column grid of Villa's sub-albums and nested folders, shown when the root Villa inbox
 * has no direct photos of its own (every photo is filed into sub-albums).
 */
@Composable
internal fun VillaSubAlbumsGrid(
  tree: VillaTree,
  activeFolder: RemoteId?,
  canManage: Boolean,
  canManageFolders: Boolean,
  pictures: CollectionPictures,
  onOpenFolder: (RemoteId?) -> Unit,
  onOpenSubAlbum: (RemoteId) -> Unit,
  onAsk: (VillaAsk) -> Unit,
) {
  val contents = remember(tree, activeFolder) { tree.spaceFolders.contents(activeFolder) }
  val subfolders = remember(contents) { contents.folders.sortedWith(VillaTree.BY_FOLDER_NAME) }
  val subalbums = remember(contents) { contents.albums.sortedWith(VillaTree.BY_ALBUM_NAME) }
  val path = remember(tree, activeFolder) { tree.spaceFolders.path(activeFolder) }
  val totalHere = subfolders.size + subalbums.size

  LazyVerticalGrid(
    GridCells.Adaptive(156.dp * LocalDensity.current.fontScale.coerceIn(1f, 1.5f)),
    Modifier.fillMaxSize().testTag("villa-subalbums-grid"),
    contentPadding = PaddingValues(start = 14.dp, end = 14.dp, top = 4.dp, bottom = 24.dp),
    horizontalArrangement = Arrangement.spacedBy(12.dp),
    verticalArrangement = Arrangement.spacedBy(14.dp),
  ) {
    item("header", span = { GridItemSpan(maxLineSpan) }) {
      VillaSectionBar(activeFolder, path, totalHere, canManage, canManageFolders, onOpenFolder, onAsk, horizontalPadding = 4.dp)
    }
    if (totalHere == 0) {
      item("empty", span = { GridItemSpan(maxLineSpan) }) {
        Text(
          tr(S.villa_folder_empty),
          Modifier.padding(horizontal = 4.dp, vertical = 16.dp).testTag("villa-folder-empty"),
          style = MaterialTheme.typography.bodyMedium,
          color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
      }
    } else {
      items(subfolders, { "folder:${it.id}" }) { folder ->
        val summary = tree.spaceFolders.summary(folder.id)
        VillaFolderCard(
          folder, summary.albums, summary.previews.mapNotNull { it.cover?.ref?.remote }, pictures, canManageFolders,
          Modifier.fillMaxWidth(),
          onOpen = { onOpenFolder(folder.id) },
          onAsk = onAsk,
        )
      }
      items(subalbums, { "subalbum:${it.id}" }) { sub ->
        VillaSubAlbumCard(
          sub, pictures, canManage, canManageFolders,
          Modifier.fillMaxWidth(),
          onOpen = { onOpenSubAlbum(sub.id) },
          onAsk = onAsk,
        )
      }
    }
  }
}

/**
 * Clickable breadcrumb shown at the top of a Villa sub-album (`Villa › Folder › ...`),
 * letting the user jump directly back to Villa root or any enclosing folder.
 */
@Composable
internal fun VillaSubAlbumBreadcrumb(
  tree: VillaTree,
  subAlbumId: RemoteId,
  onOpenVilla: (RemoteId?) -> Unit,
  modifier: Modifier = Modifier,
) {
  val path = remember(tree, subAlbumId) { tree.pathForSubAlbum(subAlbumId) }
  Row(
    modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(horizontal = 18.dp, vertical = 6.dp).testTag("villa-subalbum-breadcrumb"),
    Arrangement.spacedBy(2.dp),
    Alignment.CenterVertically,
  ) {
    BreadcrumbChip(tr(S.villa), "villa-crumb:root", isRoot = true) { onOpenVilla(null) }
    for (folder in path) {
      Icon(Icons.Forward, null, Modifier.size(16.dp), tint = MaterialTheme.colorScheme.onSurfaceVariant)
      BreadcrumbChip(folder.name, "villa-crumb:${folder.id}", isRoot = false) { onOpenVilla(folder.id) }
    }
  }
}

@Composable
private fun VillaSectionBar(
  activeFolder: RemoteId?,
  path: List<SpaceFolder>,
  totalHere: Int,
  canManage: Boolean,
  canManageFolders: Boolean,
  onOpenFolder: (RemoteId?) -> Unit,
  onAsk: (VillaAsk) -> Unit,
  horizontalPadding: androidx.compose.ui.unit.Dp = 18.dp,
) {
  Row(
    Modifier.fillMaxWidth().padding(start = horizontalPadding, end = (horizontalPadding - 6.dp).coerceAtLeast(0.dp)),
    Arrangement.spacedBy(4.dp),
    Alignment.CenterVertically,
  ) {
    if (activeFolder != null && path.isNotEmpty()) {
      Row(
        Modifier.weight(1f).horizontalScroll(rememberScrollState()).testTag("villa-breadcrumb"),
        Arrangement.spacedBy(2.dp),
        Alignment.CenterVertically,
      ) {
        BreadcrumbChip(tr(S.villa), "villa-crumb:root", isRoot = true) { onOpenFolder(null) }
        path.forEachIndexed { index, folder ->
          Icon(Icons.Forward, null, Modifier.size(16.dp), tint = MaterialTheme.colorScheme.onSurfaceVariant)
          val current = index == path.lastIndex
          if (current) {
            Text(
              folder.name,
              Modifier.padding(horizontal = 4.dp).semantics { heading() },
              style = MaterialTheme.typography.titleSmall,
              fontWeight = FontWeight.SemiBold,
              maxLines = 1,
              overflow = TextOverflow.Ellipsis,
            )
          } else {
            BreadcrumbChip(folder.name, "villa-crumb:${folder.id}", isRoot = false) { onOpenFolder(folder.id) }
          }
        }
      }
    } else {
      Row(Modifier.weight(1f), Arrangement.spacedBy(6.dp), Alignment.CenterVertically) {
        Text(tr(S.villa_subalbums), Modifier.semantics { heading() }, style = MaterialTheme.typography.titleMedium)
        if (totalHere > 0) {
          Text(
            totalHere.toString(),
            style = MaterialTheme.typography.labelMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
          )
        }
      }
    }
    if (canManageFolders) {
      BarIcon(CollectionIcons.Folder, tr(S.space_album_folder_new), "villa-new-folder") { onAsk(VillaAsk.NewFolder) }
    }
    if (canManage) {
      BarIcon(CollectionIcons.Add, tr(S.villa_new_subalbum), "villa-new-subalbum") { onAsk(VillaAsk.NewSubAlbum) }
    }
  }
}

@Composable
private fun BreadcrumbChip(label: String, tag: String, isRoot: Boolean, onClick: () -> Unit) {
  Row(
    Modifier.clip(MaterialTheme.shapes.small).heightIn(min = 36.dp).clickable(role = Role.Button, onClick = onClick)
      .padding(horizontal = 6.dp, vertical = 4.dp).testTag(tag),
    Arrangement.spacedBy(4.dp),
    Alignment.CenterVertically,
  ) {
    if (isRoot) Icon(CollectionIcons.Folder, null, Modifier.size(16.dp), tint = MaterialTheme.colorScheme.primary)
    Text(
      label,
      style = MaterialTheme.typography.labelLarge,
      color = if (isRoot) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurfaceVariant,
      maxLines = 1,
      overflow = TextOverflow.Ellipsis,
    )
  }
}

@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun VillaFolderCard(
  folder: SpaceFolder,
  albumCount: Int,
  previews: List<RemoteId>,
  pictures: CollectionPictures,
  canManageFolders: Boolean,
  modifier: Modifier,
  onOpen: () -> Unit,
  onAsk: (VillaAsk) -> Unit,
) {
  val renameLabel = tr(S.space_album_folder_rename)
  val moveLabel = tr(S.space_album_folder_move)
  val deleteLabel = tr(S.space_album_folder_delete)
  var menu by remember { mutableStateOf(false) }
  Column(
    modifier.clip(MaterialTheme.shapes.medium).testTag("villa-folder:${folder.id}")
      .combinedClickable(role = Role.Button, onClick = onOpen, onLongClick = if (canManageFolders) ({ menu = true }) else null)
      .semantics(mergeDescendants = true) {
        if (canManageFolders) customActions = listOf(
          CustomAccessibilityAction(renameLabel) { onAsk(VillaAsk.RenameFolder(folder.id.toString())); true },
          CustomAccessibilityAction(moveLabel) { onAsk(VillaAsk.MoveFolder(folder.id.toString())); true },
          CustomAccessibilityAction(deleteLabel) { onAsk(VillaAsk.DeleteFolder(folder.id.toString())); true },
        )
      },
  ) {
    Box(Modifier.fillMaxWidth().aspectRatio(1f).clip(MaterialTheme.shapes.medium)) {
      VillaFolderCollage(previews, pictures, Modifier.fillMaxSize())
      Box(
        Modifier.align(Alignment.TopStart).padding(6.dp).clip(CircleShape)
          .background(OnPhoto.scrim.copy(alpha = .55f)).padding(5.dp),
      ) {
        Icon(CollectionIcons.Folder, null, Modifier.size(14.dp), tint = OnPhoto.content)
      }
      DropdownMenu(menu, { menu = false }, ResourceIds) {
        MenuEntry(renameLabel, CollectionIcons.Edit, "villa-folder-rename") { menu = false; onAsk(VillaAsk.RenameFolder(folder.id.toString())) }
        MenuEntry(moveLabel, CollectionIcons.Folder, "villa-folder-move") { menu = false; onAsk(VillaAsk.MoveFolder(folder.id.toString())) }
        HorizontalDivider()
        DangerEntry(deleteLabel, CollectionIcons.Delete, "villa-folder-delete") { menu = false; onAsk(VillaAsk.DeleteFolder(folder.id.toString())) }
      }
    }
    Text(folder.name, Modifier.padding(start = 4.dp, top = 6.dp), style = MaterialTheme.typography.titleSmall, maxLines = 1, overflow = TextOverflow.Ellipsis)
    Text(
      tr(S.space_album_folder_albums_count, "count" to albumCount),
      Modifier.padding(start = 4.dp),
      style = MaterialTheme.typography.bodySmall,
      color = MaterialTheme.colorScheme.onSurfaceVariant,
      maxLines = 1,
      overflow = TextOverflow.Ellipsis,
    )
  }
}

@Composable
private fun VillaFolderCollage(previews: List<RemoteId>, pictures: CollectionPictures, modifier: Modifier = Modifier) {
  val ground = MaterialTheme.colorScheme.surfaceContainerHighest
  when {
    previews.isEmpty() -> Box(modifier.background(ground), Alignment.Center) {
      Icon(CollectionIcons.Folder, null, Modifier.size(32.dp), tint = MaterialTheme.colorScheme.onSurfaceVariant)
    }
    previews.size == 1 -> Thumbnail(previews[0], pictures, RectangleShape, modifier, ground)
    previews.size < 4 -> Row(modifier, Arrangement.spacedBy(2.dp)) {
      Thumbnail(previews[0], pictures, RectangleShape, Modifier.weight(1f).fillMaxSize(), ground)
      Column(Modifier.weight(1f), Arrangement.spacedBy(2.dp)) {
        previews.drop(1).forEach { Thumbnail(it, pictures, RectangleShape, Modifier.weight(1f).fillMaxWidth(), ground) }
      }
    }
    else -> Column(modifier, Arrangement.spacedBy(2.dp)) {
      for (row in previews.take(4).chunked(2)) Row(Modifier.weight(1f), Arrangement.spacedBy(2.dp)) {
        row.forEach { Thumbnail(it, pictures, RectangleShape, Modifier.weight(1f).fillMaxSize(), ground) }
      }
    }
  }
}

@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun VillaSubAlbumCard(
  sub: SpaceAlbum,
  pictures: CollectionPictures,
  canManage: Boolean,
  canManageFolders: Boolean,
  modifier: Modifier,
  onOpen: () -> Unit,
  onAsk: (VillaAsk) -> Unit,
) {
  val moveLabel = tr(S.space_album_folder_move)
  val deleteLabel = tr(S.delete_album)
  var menu by remember { mutableStateOf(false) }
  Column(
    modifier.clip(MaterialTheme.shapes.medium).testTag("villa-subalbum:${sub.id}")
      .combinedClickable(role = Role.Button, onClick = onOpen, onLongClick = if (canManage) ({ menu = true }) else null)
      .semantics(mergeDescendants = true) {
        if (canManage) {
          val actions = ArrayList<CustomAccessibilityAction>()
          if (canManageFolders) actions += CustomAccessibilityAction(moveLabel) { onAsk(VillaAsk.MoveSubAlbum(sub.id.toString())); true }
          actions += CustomAccessibilityAction(deleteLabel) { onAsk(VillaAsk.DeleteSubAlbum(sub.id.toString())); true }
          customActions = actions
        }
      },
  ) {
    Box(Modifier.fillMaxWidth().aspectRatio(1f)) {
      Thumbnail(sub.cover?.ref?.remote, pictures, MaterialTheme.shapes.medium, Modifier.fillMaxSize())
      DropdownMenu(menu, { menu = false }, ResourceIds) {
        if (canManageFolders) {
          MenuEntry(moveLabel, CollectionIcons.Folder, "villa-subalbum-move") { menu = false; onAsk(VillaAsk.MoveSubAlbum(sub.id.toString())) }
          HorizontalDivider()
        }
        DangerEntry(deleteLabel, CollectionIcons.Delete, "villa-subalbum-delete") { menu = false; onAsk(VillaAsk.DeleteSubAlbum(sub.id.toString())) }
      }
    }
    Text(sub.name, Modifier.padding(start = 4.dp, top = 6.dp), style = MaterialTheme.typography.titleSmall, maxLines = 1, overflow = TextOverflow.Ellipsis)
    Text(
      tr(S.items_count, "count" to sub.photos),
      Modifier.padding(start = 4.dp),
      style = MaterialTheme.typography.bodySmall,
      color = MaterialTheme.colorScheme.onSurfaceVariant,
      maxLines = 1,
      overflow = TextOverflow.Ellipsis,
    )
  }
}

/** Dialogs and sheets backing [VillaAsk] actions inside Villa and its sub-albums. */
@Composable
internal fun VillaAskDialogs(
  asked: VillaAsk?,
  tree: VillaTree?,
  activeFolder: RemoteId?,
  model: AlbumModel,
  onDismiss: () -> Unit,
  onOpenSubAlbum: (RemoteId) -> Unit,
  onFolderDeleted: (RemoteId, RemoteId?) -> Unit,
  say: (String) -> Unit,
) {
  val strings = LocalStrings.current
  val scope = androidx.compose.runtime.rememberCoroutineScope()
  when (asked) {
    VillaAsk.NewSubAlbum -> NameDialog(
      tr(S.villa_new_subalbum), tr(S.create),
      onSave = { name, _ ->
        val made = model.createVillaSubAlbum(name, activeFolder)
        when {
          made.isSuccess -> {
            onDismiss()
            made.created?.let(onOpenSubAlbum)
            null
          }
          made.created != null -> strings.get(S.space_album_error_link_after_create)
          else -> strings.get(S.errors_failed_to_create_album)
        }
      },
      onDismiss = onDismiss,
    )
    VillaAsk.NewFolder -> NameDialog(
      tr(S.space_album_folder_new), tr(S.create), nameLabel = tr(S.space_album_folder_name_label),
      onSave = { name, _ ->
        val made = model.createVillaFolder(name, activeFolder)
        if (made.isSuccess) {
          onDismiss()
          null
        } else folderText(made, S.space_album_folder_error_create, strings)
      },
      onDismiss = onDismiss,
    )
    is VillaAsk.RenameFolder -> {
      val folder = RemoteId.parse(asked.folderId)?.let { tree?.spaceFolders?.get(it) }
      if (folder == null) onDismiss()
      else NameDialog(
        tr(S.space_album_folder_rename), tr(S.save), folder.name, nameLabel = tr(S.space_album_folder_name_label),
        onSave = { name, _ ->
          val made = model.renameVillaFolder(folder.id, name).await()
          if (made.isSuccess) {
            onDismiss()
            null
          } else folderText(made, S.space_album_folder_error_rename, strings)
        },
        onDismiss = onDismiss,
      )
    }
    is VillaAsk.DeleteFolder -> {
      val folder = RemoteId.parse(asked.folderId)?.let { tree?.spaceFolders?.get(it) }
      if (folder == null) onDismiss()
      else Confirm(
        tr(S.space_album_folder_delete), tr(S.album_folder_delete_confirm, "name" to folder.name), tr(S.delete),
        {
          onDismiss()
          val parent = folder.parent
          scope.launch {
            val made = model.deleteVillaFolder(folder.id).await()
            if (made.isSuccess) onFolderDeleted(folder.id, parent)
            else say(folderText(made, S.space_album_folder_error_delete, strings))
          }
        },
        onDismiss, danger = true,
      )
    }
    is VillaAsk.MoveFolder -> {
      val folderId = RemoteId.parse(asked.folderId)
      if (tree == null || folderId == null) onDismiss()
      else VillaMoveFolderSheet(tree.spaceFolders, movingFolder = folderId, onDismiss = onDismiss) { target ->
        onDismiss()
        scope.launch {
          val made = model.moveVillaFolder(folderId, target).await()
          if (!made.isSuccess) say(folderText(made, S.space_album_folder_error_move, strings))
        }
      }
    }
    is VillaAsk.MoveSubAlbum -> {
      val albumId = RemoteId.parse(asked.albumId)
      if (tree == null || albumId == null) onDismiss()
      else VillaMoveFolderSheet(tree.spaceFolders, movingFolder = null, onDismiss = onDismiss) { target ->
        onDismiss()
        scope.launch {
          val made = model.moveVillaSubAlbum(albumId, target).await()
          if (!made.isSuccess) say(folderText(made, S.space_album_folder_error_move, strings))
        }
      }
    }
    is VillaAsk.DeleteSubAlbum -> {
      val sub = RemoteId.parse(asked.albumId)?.let { id -> tree?.subAlbums?.firstOrNull { it.id == id } }
      if (sub == null) onDismiss()
      else Confirm(
        tr(S.delete_album), tr(S.album_delete_confirmation, "album" to sub.name) + "\n\n" + tr(S.album_delete_confirmation_description), tr(S.delete_album),
        {
          onDismiss()
          scope.launch {
            val made = model.deleteVillaSubAlbum(sub.id).await()
            say(strings.get(if (made.isSuccess) S.album_deleted else S.album_viewer_appbar_share_err_delete))
          }
        },
        onDismiss, danger = true,
      )
    }
    null -> Unit
  }
}

@Composable
private fun VillaMoveFolderSheet(folders: SpaceFolders, movingFolder: RemoteId?, onDismiss: () -> Unit, onChoose: (RemoteId?) -> Unit) {
  val places = listOf(VillaDestination(null, tr(S.villa))) +
    folders.destinations(movingFolder).sortedWith(VillaTree.BY_FOLDER_NAME)
      .map { one -> VillaDestination(one.id, folders.path(one.id).joinToString(" › ") { it.name }) }
  ChoiceSheet(
    tr(S.space_album_folder_move), places, VillaDestination::name, { onChoose(it.folder) }, onDismiss, Modifier.testTag("villa-move-to"),
    tag = { "villa-move:${it.folder ?: "root"}" }, icon = { CollectionIcons.Folder },
  )
}

private data class VillaDestination(val folder: RemoteId?, val name: String)

private val SHELF_TILE = 120.dp
