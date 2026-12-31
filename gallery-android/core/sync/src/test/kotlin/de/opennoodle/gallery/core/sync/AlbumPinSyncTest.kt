package de.opennoodle.gallery.core.sync

import de.opennoodle.gallery.core.api.Mutation
import de.opennoodle.gallery.core.db.Migrations
import de.opennoodle.gallery.core.db.albumPinsOfAsset
import de.opennoodle.gallery.core.db.isKiokuMigrationPending
import de.opennoodle.gallery.core.db.pinnedAssetsInAlbum
import de.opennoodle.gallery.core.model.AppError
import de.opennoodle.gallery.core.model.AppException
import de.opennoodle.gallery.core.model.Capabilities
import de.opennoodle.gallery.core.model.RemoteId
import de.opennoodle.gallery.testing.conformance.SyncServerModel
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import mockwebserver3.Dispatcher
import mockwebserver3.MockResponse
import mockwebserver3.RecordedRequest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.time.ZoneOffset
import java.util.concurrent.CopyOnWriteArrayList

/** Kioku: album-pin sync, backfill, MutationServer metadata list lookup, and partial-failure mutations. */
class AlbumPinSyncTest {
  @get:Rule val folder = TemporaryFolder()

  private val asset = RemoteId.parse("00000000-0000-4000-8000-000000000001")!!
  private val asset2 = RemoteId.parse("00000000-0000-4000-8000-000000000002")!!
  private val asset3 = RemoteId.parse("00000000-0000-4000-8000-000000000003")!!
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

  @Test
  fun `MutationServer getAssetMetadata uses list endpoint and handles absent keys without HTTP 400`() = runBlocking {
    SyncServerModel().start().use { server ->
      val seenPaths = CopyOnWriteArrayList<String>()
      var responseBody: JsonArray = JsonArray(emptyList())
      var status = 200
      server.other = { req ->
        seenPaths += "${req.method} ${req.url.encodedPath}"
        SyncServerModel.json(responseBody, status)
      }
      Rig(folder.root, server.address, RemoteId.parse(server.userId)!!).use { rig ->
        val api = MutationServer(rig.connection.transport(rig.session)) { true }

        // Empty array (unpinned photo) -> returns null cleanly.
        assertNull(api.getAssetMetadata(asset, ALBUM_PINS_METADATA))
        assertEquals(listOf("GET /api/assets/$asset/metadata"), seenPaths.toList())

        // Other metadata keys present, target key absent -> returns null.
        responseBody = JsonArray(
          listOf(
            JsonObject(mapOf("key" to JsonPrimitive("mobile-app"), "value" to JsonObject(mapOf("iCloudId" to JsonPrimitive("x"))))),
          ),
        )
        assertNull(api.getAssetMetadata(asset, ALBUM_PINS_METADATA))

        // Target key present -> returns its JsonObject value.
        val expected = JsonObject(mapOf("albums" to JsonObject(mapOf("$album1" to JsonPrimitive(1234L)))))
        responseBody = JsonArray(
          listOf(
            JsonObject(mapOf("key" to JsonPrimitive("mobile-app"), "value" to JsonObject(emptyMap()))),
            JsonObject(mapOf("key" to JsonPrimitive(ALBUM_PINS_METADATA), "value" to expected)),
          ),
        )
        assertEquals(expected, api.getAssetMetadata(asset, ALBUM_PINS_METADATA))

        // HTTP 403 propagates as AppException(Forbidden) rather than returning null.
        status = 403
        val err = try {
          api.getAssetMetadata(asset, ALBUM_PINS_METADATA)
          null
        } catch (e: AppException) {
          e.error
        }
        assertEquals(AppError.Forbidden, err)
      }
    }
  }

  @Test
  fun `pending album pins backfill deletes AssetMetadataV1 checkpoint once and replays pre-existing pins`() = runBlocking {
    SyncServerModel().start().use { server ->
      server.syncRequestTypes = SyncRequest.entries.map { it.name }
      val model = server.streams as SyncServerModel.Model
      val deletedAckTypes = CopyOnWriteArrayList<List<String>>()
      server.web.dispatcher = object : Dispatcher() {
        override fun dispatch(request: RecordedRequest): MockResponse {
          if (request.method == "DELETE" && request.url.encodedPath == "/api/sync/ack") {
            val types = Json.parseToJsonElement(request.body!!.utf8()).jsonObject
              .getValue("types").jsonArray.map { it.jsonPrimitive.content }
            deletedAckTypes += types
            types.forEach { model.checkpoints.remove(it) }
            return MockResponse.Builder().code(204).build()
          }
          return server.dispatch(request)
        }
      }

      // Server already had a pre-existing pin before the app upgraded.
      val pinData = JsonObject(
        mapOf(
          "assetId" to JsonPrimitive("$asset"),
          "key" to JsonPrimitive(ALBUM_PINS_METADATA),
          "value" to JsonObject(mapOf("albums" to JsonObject(mapOf("$album1" to JsonPrimitive(777L))))),
        ),
      )
      model.put("AssetMetadataV1", pinData, "assetId", "key")

      Rig(folder.root, server.address, RemoteId.parse(server.userId)!!).use { rig ->
        // Initial sync before simulating pre-upgrade state (checkpoints acked, then wipe local pin table and mark backfill pending).
        assertEquals(SyncResult.Complete(emptySet()), rig.sync())
        rig.db.write {
          execute("DELETE FROM remote_album_asset_pin")
          execute("UPDATE kioku_migration SET state = 'pending', updated_at = 0 WHERE name = ?1", Migrations.KIOKU_ALBUM_PINS_BACKFILL)
        }
        assertEquals(emptySet<RemoteId>(), rig.db.read { pinnedAssetsInAlbum(album1) })
        assertTrue(rig.db.read { isKiokuMigrationPending(Migrations.KIOKU_ALBUM_PINS_BACKFILL) })

        // Next sync calls DELETE /api/sync/ack for AssetMetadataV1, replays the pin, and marks migration done.
        assertEquals(SyncResult.Complete(emptySet()), rig.sync())
        assertEquals(listOf(listOf("AssetMetadataV1")), deletedAckTypes.toList())
        assertEquals(mapOf(album1 to 777L), rig.db.read { albumPinsOfAsset(asset) })
        assertFalse(rig.db.read { isKiokuMigrationPending(Migrations.KIOKU_ALBUM_PINS_BACKFILL) })

        // Subsequent sync does not delete the checkpoint again.
        assertEquals(SyncResult.Complete(emptySet()), rig.sync())
        assertEquals(1, deletedAckTypes.size)
      }
    }
  }

  @Test
  fun `pinAlbumAssets handles partial failure between upsert and delete, chunks batches, and orders undo`() = runBlocking {
    SyncServerModel().start().use { server ->
      val metadataByAsset = LinkedHashMap<String, JsonArray>()
      var failDelete = false
      val upsertBatches = CopyOnWriteArrayList<List<String>>()
      val deleteBatches = CopyOnWriteArrayList<List<String>>()

      server.other = { req ->
        val path = req.url.encodedPath
        when {
          req.method == "GET" && path.endsWith("/metadata") -> {
            val id = path.removePrefix("/api/assets/").removeSuffix("/metadata")
            SyncServerModel.json(metadataByAsset[id] ?: JsonArray(emptyList()))
          }
          req.method == "PUT" && path == "/api/assets/metadata" -> {
            val items = Json.parseToJsonElement(req.body!!.utf8()).jsonObject.getValue("items").jsonArray
            upsertBatches += items.map { it.jsonObject.getValue("assetId").jsonPrimitive.content }
            for (item in items) {
              val obj = item.jsonObject
              val id = obj.getValue("assetId").jsonPrimitive.content
              metadataByAsset[id] = JsonArray(listOf(JsonObject(mapOf("key" to obj.getValue("key"), "value" to obj.getValue("value")))))
            }
            SyncServerModel.json(JsonArray(emptyList()))
          }
          req.method == "DELETE" && path == "/api/assets/metadata" -> {
            val items = Json.parseToJsonElement(req.body!!.utf8()).jsonObject.getValue("items").jsonArray
            deleteBatches += items.map { it.jsonObject.getValue("assetId").jsonPrimitive.content }
            if (failDelete) {
              SyncServerModel.json(JsonObject(mapOf("message" to JsonPrimitive("boom"))), 500)
            } else {
              for (item in items) metadataByAsset.remove(item.jsonObject.getValue("assetId").jsonPrimitive.content)
              MockResponse.Builder().code(204).build()
            }
          }
          else -> MockResponse.Builder().code(404).build()
        }
      }

      Rig(folder.root, server.address, RemoteId.parse(server.userId)!!).use { rig ->
        // Attach the DB to the test session so belongsTo() passes.
        assertEquals(SyncResult.Complete(emptySet()), rig.sync())
        val mutations = AssetMutations(
          rig.scope,
          rig.sessions,
          rig.connection,
          rig.db,
          { Capabilities.Unknown },
          now = { 10_000L },
          step = 2,
        )

        // Pin 3 unpinned photos with step = 2 -> chunks into [2, 1] and succeeds on HTTP 200 [].
        val pinned = mutations.start(Mutation.PinAlbumAssets(album1, listOf(asset, asset2, asset3), pinned = true)).await()
        assertTrue(pinned.isSuccess)
        assertEquals(listOf(asset, asset2, asset3), pinned.done)
        assertEquals(listOf(listOf("$asset", "$asset2"), listOf("$asset3")), upsertBatches.toList())
        assertEquals(setOf(asset, asset2, asset3), rig.db.read { pinnedAssetsInAlbum(album1) })
        assertEquals(Mutation.PinAlbumAssets(album1, listOf(asset, asset2, asset3), pinned = false), pinned.undo)

        // Also pin asset in album2 so unpinning [asset, asset2] from album1 puts asset in PUT and asset2 in DELETE.
        assertTrue(mutations.start(Mutation.PinAlbumAssets(album2, listOf(asset), pinned = true)).await().isSuccess)
        upsertBatches.clear()
        deleteBatches.clear()
        failDelete = true

        val partial = mutations.start(Mutation.PinAlbumAssets(album1, listOf(asset, asset2), pinned = false)).await()
        assertFalse(partial.isSuccess)
        assertEquals(listOf(asset), partial.done)
        assertEquals(mapOf(asset2 to AppError.Unreachable), partial.failed)
        // Confirmed upsert (asset) is locally unpinned from album1 while preserving album2; failed delete (asset2) remains pinned.
        assertEquals(setOf(asset2, asset3), rig.db.read { pinnedAssetsInAlbum(album1) })
        assertEquals(setOf(asset), rig.db.read { pinnedAssetsInAlbum(album2) })

        // Unpinning [asset3 (ts 10000), asset2 (ts 10001)] with delete succeeding -> undo restores descending prior timestamp order [asset2, asset3].
        failDelete = false
        val unpinned = mutations.start(Mutation.PinAlbumAssets(album1, listOf(asset3, asset2), pinned = false)).await()
        assertTrue(unpinned.isSuccess)
        assertEquals(emptySet<RemoteId>(), rig.db.read { pinnedAssetsInAlbum(album1) })
        assertEquals(Mutation.PinAlbumAssets(album1, listOf(asset2, asset3), pinned = true), unpinned.undo)
      }
    }
  }
}
