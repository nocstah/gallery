package de.opennoodle.gallery.core.db

import de.opennoodle.gallery.core.api.TileFlags
import de.opennoodle.gallery.core.api.TimelineScope
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** Kioku: pinning photos to the top of albums in SQLite (`remote_album_asset_pin`). */
class AlbumPinTest {
  @Test
  fun `pinned photos appear first newest-pinned first in both desc and asc albums`() = world {
    asset("oldest", at = "2024-01-01T10:00:00Z")
    asset("middle", at = "2024-06-01T10:00:00Z")
    asset("newest", at = "2024-12-01T10:00:00Z")
    remoteAlbum("desc", "oldest", "middle", "newest", order = "desc")
    remoteAlbum("asc", "oldest", "middle", "newest", order = "asc")

    db.write {
      patchAlbumAssetPins(id("desc"), listOf(id("oldest"), id("middle")), mapOf(id("oldest") to 1000L, id("middle") to 2000L))
      patchAlbumAssetPins(id("asc"), listOf(id("newest")), mapOf(id("newest") to 5000L))
    }

    assertEquals(listOf("middle", "oldest", "newest"), shows(TimelineScope.Album(id("desc"))))
    assertEquals(listOf("newest", "oldest", "middle"), shows(TimelineScope.Album(id("asc"))))

    val descIndex = index(TimelineScope.Album(id("desc")))
    assertTrue(descIndex.flags[0] and TileFlags.PINNED != 0)
    assertTrue(descIndex.flags[1] and TileFlags.PINNED != 0)
    assertFalse(descIndex.flags[2] and TileFlags.PINNED != 0)
    // Main timeline must never carry album pin flags.
    val mainIndex = index(TimelineScope.Main())
    for (i in 0 until mainIndex.size) assertFalse(mainIndex.flags[i] and TileFlags.PINNED != 0)
  }

  @Test
  fun `retiling a pinned photo preserves its pinned flag`() = world {
    asset("photo", at = "2024-01-01T10:00:00Z")
    remoteAlbum("album", "photo")
    db.write { patchAlbumAssetPins(id("album"), listOf(id("photo")), mapOf(id("photo") to 1000L)) }

    val scope = TimelineScope.Album(id("album"))
    val before = index(scope)
    assertEquals(TileFlags.ON_SERVER or TileFlags.PINNED, before.flags.single())

    db.write { patchFavorites(listOf(id("photo")), true, 2000L) }
    val after = index(scope)
    assertEquals(TileFlags.ON_SERVER or TileFlags.FAVORITE or TileFlags.PINNED, after.flags.single())
  }

  @Test
  fun `unpinning or deleting an album or asset cleans up pin rows`() = world {
    asset("a", at = "2024-01-01T10:00:00Z")
    asset("b", at = "2024-01-02T10:00:00Z")
    remoteAlbum("album1", "a", "b")
    remoteAlbum("album2", "a")

    db.write {
      replaceAlbumAssetPins(id("a"), mapOf(id("album1") to 100L, id("album2") to 200L))
      replaceAlbumAssetPins(id("b"), mapOf(id("album1") to 300L))
    }

    assertEquals(setOf(id("a"), id("b")), db.read { pinnedAssetsInAlbum(id("album1")) })
    assertEquals(mapOf(id("album1") to 100L, id("album2") to 200L), db.read { albumPinsOfAsset(id("a")) })

    // Unpinning a from album1 keeps its pin in album2.
    db.write { patchAlbumAssetPins(id("album1"), listOf(id("a")), null) }
    assertEquals(setOf(id("b")), db.read { pinnedAssetsInAlbum(id("album1")) })
    assertEquals(setOf(id("a")), db.read { pinnedAssetsInAlbum(id("album2")) })

    // Deleting album1 clears b's pin in album1.
    db.write { deleteAlbum(id("album1")) }
    assertEquals(emptySet<Any>(), db.read { pinnedAssetsInAlbum(id("album1")) })

    // Deleting asset a clears its pin in album2.
    db.write { deleteAssets(listOf(id("a"))) }
    assertEquals(emptySet<Any>(), db.read { pinnedAssetsInAlbum(id("album2")) })
  }
}
