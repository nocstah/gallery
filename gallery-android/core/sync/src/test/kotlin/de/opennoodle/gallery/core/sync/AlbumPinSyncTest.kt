package de.opennoodle.gallery.core.sync

import de.opennoodle.gallery.core.db.albumPinsOfAsset
import de.opennoodle.gallery.core.db.pinnedAssetsInAlbum
import de.opennoodle.gallery.core.model.RemoteId
import de.opennoodle.gallery.testing.conformance.SyncServerModel
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.time.ZoneOffset

/** Kioku: syncing `kioku-album-pins` via AssetMetadataV1 and AssetMetadataDeleteV1. */
class AlbumPinSyncTest {
  @get:Rule val folder = TemporaryFolder()

  private val asset = RemoteId.parse("00000000-0000-4000-8000-000000000001")!!
  private val album1 = RemoteId.parse("00000000-0000-4000-8000-0000000000a1")!!
  private val album2 = RemoteId.parse("00000000-0000-4000-8000-0000000000a2")!!

  @Test
  fun `AssetMetadataV1 and AssetMetadataDeleteV1 sync kioku-album-pins cleanly`() = runBlocking {
    SyncServerModel().start().use { server ->
      Rig(folder.root, server.address, RemoteId.parse(server.userId)!!).use { rig ->
        val viewer = Viewer(rig.session.account.userId, 10_000L, ZoneOffset.UTC)
        val upsertPayload = Payload(
          JsonObject(
            mapOf(
              "assetId" to JsonPrimitive("$asset"),
              "key" to JsonPrimitive(ALBUM_PINS_METADATA),
              "value" to JsonObject(
                mapOf(
                  "albums" to JsonObject(
                    mapOf(
                      "$album1" to JsonPrimitive(1_700_000_000_000L),
                      "$album2" to JsonPrimitive(1_700_000_000_500L),
                      "not-a-uuid" to JsonPrimitive(123L),
                    ),
                  ),
                ),
              ),
            ),
          ),
        )

        rig.db.write { write(listOf(SyncEntity.AssetMetadataV1.read(upsertPayload)), viewer) }
        assertEquals(mapOf(album1 to 1_700_000_000_000L, album2 to 1_700_000_000_500L), rig.db.read { albumPinsOfAsset(asset) })
        assertEquals(setOf(asset), rig.db.read { pinnedAssetsInAlbum(album1) })

        // Subsequent upsert with only album2 removes album1.
        val updatedPayload = Payload(
          JsonObject(
            mapOf(
              "assetId" to JsonPrimitive("$asset"),
              "key" to JsonPrimitive(ALBUM_PINS_METADATA),
              "value" to JsonObject(mapOf("albums" to JsonObject(mapOf("$album2" to JsonPrimitive(1_700_000_000_500L))))),
            ),
          ),
        )
        rig.db.write { write(listOf(SyncEntity.AssetMetadataV1.read(updatedPayload)), viewer) }
        assertEquals(emptySet<RemoteId>(), rig.db.read { pinnedAssetsInAlbum(album1) })
        assertEquals(setOf(asset), rig.db.read { pinnedAssetsInAlbum(album2) })

        // AssetMetadataDeleteV1 clears remaining pins for the asset.
        val deletePayload = Payload(
          JsonObject(mapOf("assetId" to JsonPrimitive("$asset"), "key" to JsonPrimitive(ALBUM_PINS_METADATA))),
        )
        rig.db.write { write(listOf(SyncEntity.AssetMetadataDeleteV1.read(deletePayload)), viewer) }
        assertEquals(emptyMap<RemoteId, Long>(), rig.db.read { albumPinsOfAsset(asset) })
      }
    }
  }
}
