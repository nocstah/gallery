package de.opennoodle.gallery.core.db

import androidx.sqlite.driver.bundled.BundledSQLiteDriver
import de.opennoodle.gallery.core.api.TileFlags
import de.opennoodle.gallery.core.api.TimelineScope
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.nio.file.Files
import java.nio.file.Path
import kotlin.io.path.deleteIfExists

/** Kioku: pinning photos to the top of albums in SQLite (`remote_album_asset_pin`). */
class AlbumPinTest {
  private fun <T> tempDb(block: suspend (Sql) -> T): T = runBlocking {
    val path: Path = Files.createTempFile("album-pin", ".db")
    val sql = Sql(BundledSQLiteDriver().open(path.toString()))
    try {
      block(sql)
    } finally {
      sql.close()
      for (suffix in listOf("", "-wal", "-shm")) Path.of("$path$suffix").deleteIfExists()
    }
  }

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

  @Test
  fun `patchRemovedFromAlbum clears matching pin rows and patches without touching other albums`() = world {
    asset("a")
    remoteAlbum("album1", "a")
    remoteAlbum("album2", "a")

    db.write {
      patchAlbumAssetPins(id("album1"), listOf(id("a")), mapOf(id("a") to 100L), at = 1L)
      patchAlbumAssetPins(id("album2"), listOf(id("a")), mapOf(id("a") to 200L), at = 1L)
    }
    assertEquals(setOf(id("a")), db.read { pinnedAssetsInAlbum(id("album1")) })
    assertEquals(setOf(id("a")), db.read { pinnedAssetsInAlbum(id("album2")) })

    db.write { patchRemovedFromAlbum(id("album1"), listOf(id("a")), at = 2L) }
    assertEquals(emptySet<Any>(), db.read { pinnedAssetsInAlbum(id("album1")) })
    assertEquals(setOf(id("a")), db.read { pinnedAssetsInAlbum(id("album2")) })
    assertEquals(
      0L,
      db.read { long("SELECT count(*) FROM patch WHERE entity = ?1 AND id = ?2", ALBUM_PIN, id("album1").toBytes() + id("a").toBytes()) },
    )
    assertEquals(
      1L,
      db.read { long("SELECT count(*) FROM patch WHERE entity = ?1 AND id = ?2", ALBUM_PIN, id("album2").toBytes() + id("a").toBytes()) },
    )
  }

  @Test
  fun `in-flight sync streams cannot overwrite confirmed album pin or unpin patches and settle cleanly`() = world {
    asset("a")
    remoteAlbum("album1", "a")
    remoteAlbum("album2", "a")

    // Stream 1 starts, then user pins a in album1 while stream 1 delivers stale metadata with only album2.
    db.write { beginStream() }
    db.write { patchAlbumAssetPins(id("album1"), listOf(id("a")), mapOf(id("a") to 500L), at = 500L) }
    db.write { replaceAlbumAssetPins(id("a"), mapOf(id("album2") to 200L)) }
    assertEquals(mapOf(id("album1") to 500L, id("album2") to 200L), db.read { albumPinsOfAsset(id("a")) })

    // Even a stale AssetMetadataDeleteV1 from stream 1 cannot wipe the confirmed pin.
    db.write { deleteAlbumAssetPins(id("a")) }
    assertEquals(mapOf(id("album1") to 500L), db.read { albumPinsOfAsset(id("a")) })

    // Stream 1 completes; patch stays until a newer stream settles it.
    completeSync()
    assertEquals(1L, db.read { long("SELECT count(*) FROM patch WHERE entity = ?1", ALBUM_PIN) })

    // Stream 2 brings the confirmed state -> patch drops and state matches.
    db.write { beginStream() }
    db.write { replaceAlbumAssetPins(id("a"), mapOf(id("album1") to 500L, id("album2") to 200L)) }
    completeSync()
    assertEquals(mapOf(id("album1") to 500L, id("album2") to 200L), db.read { albumPinsOfAsset(id("a")) })
    assertEquals(0L, db.read { long("SELECT count(*) FROM patch") })

    // Stream 3 starts, user unpins album1, stream 3 delivers old album1+album2 -> album1 stays unpinned.
    db.write { beginStream() }
    db.write { patchAlbumAssetPins(id("album1"), listOf(id("a")), null, at = 600L) }
    db.write { replaceAlbumAssetPins(id("a"), mapOf(id("album1") to 500L, id("album2") to 200L)) }
    assertEquals(mapOf(id("album2") to 200L), db.read { albumPinsOfAsset(id("a")) })
    completeSync()

    // Stream 4 brings nothing more about a -> the held server value (500L) from stream 3 settles cleanly.
    db.write { beginStream() }
    completeSync()
    assertEquals(mapOf(id("album1") to 500L, id("album2") to 200L), db.read { albumPinsOfAsset(id("a")) })
    assertEquals(0L, db.read { long("SELECT count(*) FROM patch") })
  }

  @Test
  fun `sweep removes stale album pins in batches and respects held AssetMetadataV1`() = world {
    for (i in 1..4) asset("a$i")
    remoteAlbum("album", "a1", "a2", "a3", "a4")
    db.write {
      for (i in 1..4) replaceAlbumAssetPins(id("a$i"), mapOf(id("album") to i * 100L))
    }
    completeSync()

    db.write { beginReset() }
    // Keep a1 fresh; a2..a4 remain stale.
    for (i in 1..4) asset("a$i")
    remoteAlbum("album", "a1", "a2", "a3", "a4")
    db.write { replaceAlbumAssetPins(id("a1"), mapOf(id("album") to 100L)) }

    // While RemoteAssetCloudId is held back, sweep must skip remote_album_asset_pin and completeSync must stay resetting.
    assertEquals(0, db.write { sweep(10, setOf(RemoteTable.RemoteAssetCloudId)) })
    assertEquals(4, db.read { pinnedAssetsInAlbum(id("album")).size })
    val held = HeldBack(mapOf("AssetMetadataV1" to false), setOf(RemoteTable.RemoteAssetCloudId))
    db.write { completeSync(session, 10L, held) }
    assertEquals("stale pin alone must keep resetting=1 while AssetMetadataV1 is held", 1L, db.read { long("SELECT resetting FROM sync_state") })
    assertEquals(4, db.read { pinnedAssetsInAlbum(id("album")).size })

    // Once unheld, sweep removes the 3 stale pin rows incrementally in steps of 2.
    assertEquals(2, db.write { sweep(2) })
    assertEquals(1, db.write { sweep(2) })
    assertEquals(0, db.write { sweep(2) })
    assertEquals(setOf(id("a1")), db.read { pinnedAssetsInAlbum(id("album")) })
    completeSync()
    assertEquals(0L, db.read { long("SELECT resetting FROM sync_state") })
  }

  @Test
  fun `kioku_migration schedules AssetMetadataV1 backfill for v10 and existing v11 synced databases without bumping user_version`() {
    // 1. Fresh install -> backfill is already 'done'.
    tempDb { sql ->
      Migrations.Core.run(sql)
      assertEquals(11L, sql.long("PRAGMA user_version"))
      assertFalse(sql.isKiokuMigrationPending(Migrations.KIOKU_ALBUM_PINS_BACKFILL))
    }

    // 2. Upgrade from v10 with existing sync_ack -> stays at user_version 11 and marks backfill 'pending'.
    tempDb { sql ->
      Migrations.Core.run(sql, upTo = 10)
      sql.execute("INSERT INTO sync_ack VALUES ('AssetMetadataV1', 'AssetMetadataV1|1', 1)")
      Migrations.Core.run(sql)
      assertEquals(11L, sql.long("PRAGMA user_version"))
      assertTrue(sql.isKiokuMigrationPending(Migrations.KIOKU_ALBUM_PINS_BACKFILL))
    }

    // 3. Existing kioku-v6.0.1 DB already at PRAGMA user_version = 11 without kioku_migration -> idempotent and marks backfill 'pending'.
    tempDb { sql ->
      Migrations.Core.run(sql, upTo = 10)
      val script11 = checkNotNull(Migrations::class.java.getResource("/de/opennoodle/gallery/core/db/schema/11.sql")).readText()
      Migrations.statements(script11).forEach { sql.execute(it) }
      sql.execute("PRAGMA user_version = 11")
      sql.execute("INSERT INTO sync_ack VALUES ('AssetMetadataV1', 'AssetMetadataV1|5', 1)")
      assertEquals(0L, sql.long("SELECT EXISTS (SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = 'kioku_migration')"))

      Migrations.Core.run(sql)
      assertEquals(11L, sql.long("PRAGMA user_version"))
      assertEquals(1L, sql.long("SELECT EXISTS (SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = 'kioku_migration')"))
      assertTrue(sql.isKiokuMigrationPending(Migrations.KIOKU_ALBUM_PINS_BACKFILL))

      // Re-running migrations after completion leaves state as 'done'.
      sql.execute("UPDATE kioku_migration SET state = 'done', updated_at = 42 WHERE name = ?1", Migrations.KIOKU_ALBUM_PINS_BACKFILL)
      Migrations.Core.run(sql)
      assertFalse(sql.isKiokuMigrationPending(Migrations.KIOKU_ALBUM_PINS_BACKFILL))
    }
  }
}
